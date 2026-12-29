import type { TemplateDefinition } from "@handijitcom/doc-template";
import {
  COUNT_STATUSES,
  OUTPUT,
  OUTPUT_NAMES,
  qtyText,
  restaurantError,
  smallText,
} from "@handijitcom/engine-restaurant";

import { whatToBuy } from "./modules/inventory";
import { createDishes } from "./modules/recipes";
import { dayOf, fileOf } from "./file-name";
import type { RestaurantWorld } from "./world";

/** Sayım: an open one is written on by hand, a finished one says what it found. */
const COUNT_SOURCE = `{{> letterhead}}
<h1 class="hd-title">Sayım</h1>
<p class="hd-muted">{{startedAt | datetime}} · {{status}} · {{count}} malzeme</p>
<table class="hd-table">
{{#if isOpen}}<thead><tr><th>Malzeme</th><th>Birim</th><th class="num">Sayılan</th></tr></thead>
<tbody>
{{#each lines as line}}<tr><td>{{line.name}}</td><td>{{line.unit}}</td><td class="num">{{#if line.counted}}{{line.counted}}{{else}}................{{/if}}</td></tr>
{{/each}}</tbody>{{else}}<thead><tr><th>Malzeme</th><th class="num">Kayıtlı</th><th class="num">Sayılan</th><th class="num">Fark</th><th class="num">Farkın değeri</th></tr></thead>
<tbody>
{{#each lines as line}}<tr><td>{{line.name}}</td><td class="num">{{line.expected}}</td><td class="num">{{line.counted}}</td><td class="num">{{line.difference}}</td><td class="num">{{line.value | amount}}</td></tr>
{{/each}}</tbody>{{/if}}
</table>
{{#if isOpen}}{{else}}<table class="hd-totals">
<tr><td>Eksik çıkan</td><td>{{short | money}}</td></tr>
<tr><td>Fazla çıkan</td><td>{{over | money}}</td></tr>
</table>{{/if}}`;

/** Reçete: what the kitchen weighs, without what it costs. */
const RECIPE_SOURCE = `{{> letterhead}}
<h1 class="hd-title">{{name}}</h1>
{{#each recipes as recipe}}<p class="hd-muted">{{recipe.title}}</p>
<table class="hd-table">
<thead><tr><th>Malzeme</th><th class="num">Miktar</th>{{#if recipe.hasWaste}}<th class="num">Fire</th>{{/if}}</tr></thead>
<tbody>
{{#each recipe.lines as line}}<tr><td>{{line.name}}</td><td class="num">{{line.qty}}</td>{{#if recipe.hasWaste}}<td class="num">{{line.waste}}</td>{{/if}}</tr>
{{/each}}</tbody>
</table>
{{/each}}`;

const BUY_SOURCE = `{{> letterhead}}
<h1 class="hd-title">Alınacaklar</h1>
<p class="hd-muted">{{date | day}} · {{count}} malzeme</p>
<p>{{how}}</p>
<table class="hd-table">
<thead><tr><th>Malzeme</th><th>Son alınan yer</th><th class="num">Stok</th><th class="num">Kritik seviye</th><th class="num">Son 7 günde kullanılan</th>{{#if hasOrdered}}<th class="num">Siparişte</th>{{/if}}<th class="num">Alınacak</th></tr></thead>
<tbody>
{{#each rows as row}}<tr><td>{{row.name}}</td><td>{{row.supplier}}</td><td class="num">{{row.stock}}</td><td class="num">{{row.critical}}</td><td class="num">{{row.weekly}}</td>{{#if hasOrdered}}<td class="num">{{row.ordered}}</td>{{/if}}<td class="num"><strong>{{row.suggested}}</strong></td></tr>
{{/each}}</tbody>
</table>`;

/** Tedarikçi siparişi: what is asked for, and for how much. */
const ORDER_SOURCE = `{{> letterhead}}
{{#if cancelled}}<p class="hd-note"><strong>{{cancelled}}</strong></p>{{/if}}
<h1 class="hd-title">Sipariş {{number}}</h1>
<p class="hd-muted">{{date | day}}{{#if deliveryDate}} · Teslim tarihi {{deliveryDate | day}}{{/if}}</p>
<div class="hd-field hd-field--key"><span class="hd-field__label">Tedarikçi</span><span class="hd-field__value">{{supplier}}</span></div>
<table class="hd-table">
<thead><tr><th>Malzeme</th><th class="num">Miktar</th>{{#if isUnpriced}}{{else}}<th class="num">Birim fiyat</th><th class="num">KDV</th><th class="num">Tutar</th>{{/if}}</tr></thead>
<tbody>
{{#each lines as line}}<tr><td>{{line.name}}</td><td class="num">{{line.qty}}</td>{{#if isUnpriced}}{{else}}<td class="num">{{line.price | amount}}</td><td class="num">{{line.vat}}</td><td class="num">{{line.amount | amount}}</td>{{/if}}</tr>
{{/each}}</tbody>
</table>
{{#if isUnpriced}}{{else}}<table class="hd-totals">
<tr><td>Ara toplam</td><td>{{subtotal | money}}</td></tr>
<tr><td>KDV</td><td>{{vat | money}}</td></tr>
<tr><td><strong>Toplam (KDV dahil)</strong></td><td><strong>{{total | money}}</strong></td></tr>
</table>{{/if}}
{{#if note}}<p>{{note}}</p>{{/if}}
{{> footer}}`;

const onA4 = (
  output: string,
  source: string
): Readonly<Record<string, TemplateDefinition>> => ({
  A4: {
    key: `restaurant.${output}-a4`,
    name: OUTPUT_NAMES[output] as string,
    kind: "document",
    paper: "A4",
    source,
  },
});

/** The papers of the store room: a count, what is to be bought, and the kitchen's recipes. */
const registerStockPapers = (world: RestaurantWorld): void => {
  const { clock, counts, outputs, purchases } = world;
  const { dish } = createDishes(world);
  outputs.register({
    code: OUTPUT.countSheet,
    layouts: onA4(OUTPUT.countSheet, COUNT_SOURCE),
    fileName: (_id, _params, { startedAt }) =>
      fileOf(OUTPUT.countSheet, null, dayOf(startedAt as string)),
    data: (id, company) => {
      const { lines, ...count } = counts.detail(id);
      return {
        company,
        ...count,
        isOpen: count.status === "open",
        status: COUNT_STATUSES.find(({ value }) => value === count.status)
          ?.label,
        count: lines.length,
        short: Math.abs(count.short),
        lines: lines.map((line) => ({
          ...line,
          expected: qtyText(line.expected, line.unit),
          counted:
            line.counted === null ? null : qtyText(line.counted, line.unit),
          difference: qtyText(line.difference, line.unit),
        })),
      };
    },
  });
  outputs.register({
    code: OUTPUT.recipeCard,
    layouts: onA4(OUTPUT.recipeCard, RECIPE_SOURCE),
    title: (product) => `Reçete · ${dish(product).name}`,
    fileName: (product) => fileOf(OUTPUT.recipeCard, dish(product).name, null),
    data: (product, company) => {
      const { name, portions, recipes, unit } = dish(product);
      return {
        company,
        name,
        recipes: recipes.map(({ lines, portionId, ...recipe }) => ({
          title: [
            portions.find(({ id }) => id === portionId)?.name,
            `Çıkan miktar: ${qtyText(recipe.yield, unit ?? "porsiyon")}`,
          ]
            .filter(Boolean)
            .join(" · "),
          hasWaste: lines.some(({ waste }) => waste !== 0),
          lines: lines.map((line) => ({
            name: line.name,
            qty: smallText(line.qty, line.unit),
            waste: line.waste === 0 ? "" : `%${String(line.waste / 100)}`,
          })),
        })),
      };
    },
  });
  outputs.register({
    code: OUTPUT.purchaseOrder,
    layouts: onA4(OUTPUT.purchaseOrder, ORDER_SOURCE),
    title: (id) => `Sipariş ${purchases.detail(id).number as string}`,
    fileName: (_id, _params, { number, supplier }) =>
      fileOf(OUTPUT.purchaseOrder, supplier, number),
    data: (id, company) => {
      const { lines, number, status, ...order } = purchases.detail(id);
      if (status === "draft")
        throw restaurantError(
          "WRONG_STATUS",
          "Taslak yazdırılmaz; önce “Sipariş ver” deyin."
        );
      return {
        company,
        ...order,
        number,
        vat: order.total - order.subtotal,
        // No price was agreed on: the supplier is told what is wanted, not that it is for nothing.
        isUnpriced: order.total === 0,
        lines: lines.map(({ amount, name, qty, unit, unitPrice, vatRate }) => ({
          name,
          qty: qtyText(qty, unit),
          price: Math.round(unitPrice / 100),
          vat: `%${String(vatRate / 100).replace(".", ",")}`,
          amount,
        })),
      };
    },
    // Given, it never changes; only its cancellation is stamped on it.
    frozen: () => true,
    live: (id) => {
      const { cancelReason, status } = purchases.detail(id);
      return status === "cancelled"
        ? { cancelled: `İPTAL EDİLDİ: ${cancelReason as string}` }
        : {};
    },
  });
  outputs.register({
    code: OUTPUT.toBuy,
    layouts: onA4(OUTPUT.toBuy, BUY_SOURCE),
    fileName: () => fileOf(OUTPUT.toBuy, null, clock.today()),
    data: (_day, company) => {
      const rows = whatToBuy(world);
      const hasOrdered = rows.some(({ ordered }) => ordered !== 0);
      return {
        company,
        date: clock.today(),
        count: rows.length,
        // The sum behind the last column, so that the paper explains itself.
        how: `Alınacak miktar, stoğu kritik seviyeye tamamlar ve bir haftalık kullanımı ekler${hasOrdered ? "; siparişte olan düşülür" : ""}.`,
        hasOrdered,
        rows: rows.map((row) => ({
          name: row.name,
          supplier: row.supplier ?? "",
          stock: qtyText(row.stock, row.unit),
          critical: qtyText(row.critical, row.unit),
          weekly: qtyText(row.weekly, row.unit),
          ordered: row.ordered === 0 ? "–" : qtyText(row.ordered, row.unit),
          suggested:
            row.suggested === 0 ? "–" : qtyText(row.suggested, row.unit),
        })),
      };
    },
  });
};

export { registerStockPapers };
