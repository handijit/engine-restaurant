import type { JsonValue } from "@handijitcom/data";
import type { TemplateDefinition } from "@handijitcom/doc-template";
import {
  ONE,
  OUTPUT,
  OUTPUT_NAMES,
  restaurantError,
  SETTING,
} from "@handijitcom/engine-restaurant";
import type { OrderView } from "@handijitcom/engine-restaurant";

import { fileOf, orderFile } from "./file-name";
import type { RestaurantWorld } from "./world";

/** What the law wants of a price list: everything sold, its price with VAT and the day it began. */
const PRICES_SOURCE = `{{> letterhead}}
<h1 class="hd-title">Fiyat listesi</h1>
<p class="hd-muted">{{date | day}} · Fiyatlara KDV dahildir.</p>
{{#each groups as group}}<table class="hd-table prices">
<thead><tr><th>{{group.name}}</th><th class="num">Geçerli olduğu gün</th><th class="num">Fiyat</th></tr></thead>
<tbody>
{{#each group.rows as row}}<tr><td>{{row.name}}</td><td class="num">{{row.from | day}}</td><td class="num">{{row.price | money}}</td></tr>
{{/each}}</tbody>
</table>
{{/each}}
{{#if extras}}<table class="hd-table prices">
<thead><tr><th colspan="2">Seçenekler</th><th class="num">Fiyat farkı</th></tr></thead>
<tbody>
{{#each extras as row}}<tr><td colspan="2">{{row.name}}</td><td class="num">{{row.price | money}}</td></tr>
{{/each}}</tbody>
</table>{{/if}}
{{#if fees}}<table class="hd-table prices">
<thead><tr><th colspan="2">Adrese teslimat</th><th class="num">Teslimat ücreti</th></tr></thead>
<tbody>
{{#each fees as row}}<tr><td colspan="2">{{row.name}}</td><td class="num">{{row.price | money}}</td></tr>
{{/each}}</tbody>
</table>{{/if}}
{{> footer}}`;

/** Every group in the same columns, so that all the prices stand under each other. */
const PRICES_CSS = `.prices{table-layout:fixed}
.prices th:last-child{width:34mm}
.prices th:nth-child(2):not(:last-child){width:38mm}`;

/** A cup's own label: whose it is, what it is and what was asked of it. */
const CUP_SOURCE = `{{#each labels as label}}<div class="cup">
<div class="cup__no">{{label.order}}{{#if label.of}}<span>{{label.of}}</span>{{/if}}</div>
<div class="cup__name">{{label.name}}</div>
<div class="cup__detail">{{label.detail}}</div>
</div>{{/each}}`;
const CUP_CSS = `.cup{break-after:page;overflow:hidden;max-height:28mm}
.cup:last-child{break-after:auto}
.cup__no{display:flex;justify-content:space-between;font-size:8pt}
.cup__name{font-size:11pt;font-weight:700;line-height:1.15}
.cup__detail{font-size:8pt;line-height:1.2;margin-top:1mm}`;

/** A table's own code: the menu opens on the guest's phone. */
const QR_SOURCE = `<div class="codes">{{#each tables as table}}<div class="code">
<img alt="" src="{{link | qr}}">
<div><strong>{{table.name}}</strong><span>Menü için okutun</span></div>
</div>{{/each}}</div>`;
const QR_LABEL_CSS = `.code{display:flex;align-items:center;gap:2mm;break-after:page}
.code:last-child{break-after:auto}
.code img{width:32mm;height:32mm;flex:none}
.code strong{display:block;font-size:12pt;line-height:1.15;overflow-wrap:anywhere}
.code span{font-size:7.5pt}`;
const QR_SHEET_CSS = `.codes{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6mm}
.code{border:.3mm dashed currentColor;border-radius:2mm;padding:4mm;text-align:center;break-inside:avoid}
.code img{width:42mm;height:42mm}
.code strong{display:block;font-size:14pt}
.code span{font-size:9pt}`;

const layoutOf = (
  output: string,
  paper: "A4" | "label-40x30" | "label-60x40",
  source: string,
  css: string
): TemplateDefinition => ({
  key: `restaurant.${output}-${paper.toLowerCase()}`,
  name: OUTPUT_NAMES[output] as string,
  kind: paper === "A4" ? "document" : "label",
  paper,
  source,
  css,
});

type Priced = { readonly name: string; readonly price: number };

/** The papers of the menu: the price list, the cups' labels and the tables' codes. */
const registerMenuPapers = ({
  clock,
  db,
  orders,
  outputs,
  program,
  settings,
}: RestaurantWorld): void => {
  outputs.register({
    code: OUTPUT.priceList,
    layouts: {
      A4: layoutOf(OUTPUT.priceList, "A4", PRICES_SOURCE, PRICES_CSS),
    },
    fileName: () => fileOf(OUTPUT.priceList, null, clock.today()),
    data: (_day, company) => {
      const rows = db.raw
        .prepare(
          `SELECT COALESCE(g.name, 'Diğer') AS "group", p.name AS name, r.name AS portion, r.price AS price,
              r.price_from AS "from"
            FROM restaurant_product_profile f JOIN product_product p ON p.id = f.product_id
            JOIN restaurant_portion r ON r.product_id = p.id AND r.deleted_at IS NULL
            LEFT JOIN product_group g ON g.id = p.group_id
            LEFT JOIN restaurant_group_profile o ON o.product_group_id = g.id AND o.deleted_at IS NULL
            WHERE f.deleted_at IS NULL AND p.deleted_at IS NULL AND p.status = 'active'
            ORDER BY g.id IS NULL, o.sort, g.name_sort, g.id, f.sort, p.name_sort, p.id, r.sort`
        )
        .all() as (Priced & {
        group: string;
        portion: string;
        from: string;
      })[];
      if (rows.length === 0)
        throw restaurantError("CONFLICT", "Menüde henüz ürün yok.");
      const groups = [...new Set(rows.map(({ group }) => group))];
      return {
        company,
        date: clock.today(),
        groups: groups.map((name) => ({
          name,
          rows: rows
            .filter(({ group }) => group === name)
            .map(({ from, name: product, portion, price }) => ({
              name: [product, portion].filter(Boolean).join(" · "),
              price,
              from,
            })),
        })),
        // What is asked beside a price is said here too, or it cannot be asked.
        extras: db.raw
          .prepare(
            `SELECT g.name || ' · ' || o.name AS name, o.price_delta AS price
              FROM restaurant_option o JOIN restaurant_option_group g ON g.id = o.group_id AND g.deleted_at IS NULL
              WHERE o.price_delta <> 0 AND o.deleted_at IS NULL ORDER BY g.sort, g.name_key, o.sort, o.id`
          )
          .all() as Priced[] as unknown as JsonValue,
        fees: (program.isModuleOn("delivery")
          ? (db.raw
              .prepare(
                `SELECT name, fee AS price FROM restaurant_delivery_zone
                  WHERE fee > 0 AND deleted_at IS NULL ORDER BY name_key`
              )
              .all() as Priced[])
          : []) as unknown as JsonValue,
      };
    },
  });

  /** The order a paper is asked of, by itself or by one of its lines. */
  const cupsOf = (
    asked: string
  ): { readonly order: OrderView; readonly line: string | null } => {
    const line = db.raw
      .prepare(
        "SELECT order_id AS id FROM restaurant_order_line WHERE id = ? AND deleted_at IS NULL"
      )
      .get(asked) as { id: string } | undefined;
    return {
      order: orders.view(line?.id ?? asked),
      line: line === undefined ? null : asked,
    };
  };
  outputs.register({
    code: OUTPUT.cupLabel,
    layouts: {
      "label-40x30": layoutOf(
        OUTPUT.cupLabel,
        "label-40x30",
        CUP_SOURCE,
        CUP_CSS
      ),
    },
    title: (asked) => `Etiket · ${cupsOf(asked).order.name}`,
    fileName: (asked) => {
      const { name, no, openedAt: at } = cupsOf(asked).order;
      return orderFile(OUTPUT.cupLabel, { at, name, no });
    },
    data: (asked, company) => {
      const { line, order } = cupsOf(asked);
      const pieces = order.lines
        .filter(({ id, isFee }) => !isFee && (line === null || id === line))
        .flatMap(({ name, note, options, portion, qty }) =>
          Array.from({ length: Math.ceil(qty / ONE) }, () => ({
            order: order.name,
            name: [name, portion].filter(Boolean).join(" · "),
            detail: [...options.map(({ kitchenLabel }) => kitchenLabel), note]
              .filter(Boolean)
              .join(", "),
          }))
        );
      if (pieces.length === 0)
        throw restaurantError("CONFLICT", "Etiketi basılacak ürün yok.");
      return {
        company,
        labels: pieces.map((piece, index) => ({
          ...piece,
          of:
            pieces.length === 1
              ? ""
              : `${String(index + 1)}/${String(pieces.length)}`,
        })),
      };
    },
  });
  outputs.register({
    code: OUTPUT.tableCode,
    layouts: {
      A4: layoutOf(OUTPUT.tableCode, "A4", QR_SOURCE, QR_SHEET_CSS),
      "label-60x40": layoutOf(
        OUTPUT.tableCode,
        "label-60x40",
        QR_SOURCE,
        QR_LABEL_CSS
      ),
    },
    fileName: (hall) => {
      const row = db.raw
        .prepare("SELECT name FROM restaurant_hall WHERE id = ?")
        .get(hall) as { name: string } | undefined;
      return fileOf(OUTPUT.tableCode, row?.name, clock.today());
    },
    data: (hall, company) => {
      const link = settings.read(SETTING.menuLink) as string;
      if (link === "")
        throw restaurantError("CONFLICT", "Önce menünüzün bağlantısını yazın.");
      return {
        company,
        link,
        tables: db.raw
          .prepare(
            `SELECT name FROM restaurant_table WHERE hall_id = ? AND active = 1 AND deleted_at IS NULL
              ORDER BY name_sort, id`
          )
          .all(hall) as { name: string }[],
      };
    },
  });
};

export { registerMenuPapers };
