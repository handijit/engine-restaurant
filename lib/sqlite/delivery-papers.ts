import { addDays } from "@handijitcom/date";
import type { TemplateDefinition } from "@handijitcom/doc-template";
import {
  labelOfReservation,
  ONE,
  OUTPUT,
  OUTPUT_NAMES,
  ROLL_PAPERS,
} from "@handijitcom/engine-restaurant";
import type {
  OrderLine,
  ReservationStatus,
} from "@handijitcom/engine-restaurant";

import { ITEMS_CSS } from "./kitchen-ticket";
import { dayOf, fileOf } from "./file-name";
import type { RestaurantWorld } from "./world";

/** Adres fişi: what the courier takes along. */
const ADDRESS_SOURCE = `{{> letterhead}}
<div class="hd-field hd-field--key"><span class="hd-field__label">{{kind}}</span><span class="hd-field__value">Sipariş {{no}}</span></div>
<p class="hd-muted">{{openedAt | datetime}}{{#if channel}} · {{channel}}{{/if}}{{#if copy}} · <strong>{{copy}}. döküm</strong>{{/if}}</p>
{{#if dueAt}}<p><strong>Söz verilen: {{dueAt | datetime}}</strong></p>{{/if}}
<p><strong>{{customer}}</strong>{{#if phone}}<br>{{phone | phone}}{{/if}}</p>
{{#if address}}<p><strong>{{address}}</strong>{{#if addressNote}}<br>{{addressNote}}{{/if}}{{#if zone}}<br>Bölge: {{zone}}{{/if}}</p>{{/if}}
{{#if note}}<p><strong>Not: {{note}}</strong></p>{{/if}}
<table class="hd-table items"><tbody>
{{#each lines as line}}<tr><td>{{line.qty}} x</td><td>{{line.name}}</td></tr>
{{/each}}</tbody></table>
<table class="hd-totals">
<tr><td>Toplam (KDV dahil)</td><td>{{total | money}}</td></tr>
<tr><td><strong>{{#if due}}Kapıda alınacak{{else}}Ödendi{{/if}}</strong></td><td><strong>{{due | money}}</strong></td></tr>
</table>
<p class="hd-note hd-center">Mali değeri yoktur, fiş yerine geçmez.</p>
{{> footer}}`;

/** Kurye teslim dökümü: what was brought and what was handed over. */
const COURIER_SOURCE = `{{> letterhead}}
<div class="hd-field hd-field--key"><span class="hd-field__label">Kurye teslim dökümü</span><span class="hd-field__value">{{courier}}</span></div>
<p class="hd-muted">{{at | datetime}}</p>
{{#if orders}}<table class="hd-table">
<thead><tr><th>Sipariş</th><th class="num">Tutar</th><th class="num">Nakit</th></tr></thead>
<tbody>
{{#each orders as row}}<tr><td>{{row.no}} · {{row.customer}}</td><td class="num">{{row.total | amount}}</td><td class="num">{{row.cash | amount}}</td></tr>
{{/each}}</tbody></table>{{/if}}
<table class="hd-totals">
{{#if float}}<tr><td>Yanındaki para üstü</td><td>{{float | money}}</td></tr>{{/if}}
<tr><td>Teslim edilmesi gereken</td><td>{{expected | money}}</td></tr>
<tr><td><strong>Teslim edilen</strong></td><td><strong>{{counted | money}}</strong></td></tr>
{{#if difference}}<tr><td><strong>{{differenceLabel}}</strong></td><td><strong>{{difference | money}}</strong></td></tr>{{/if}}
</table>
<p class="hd-note hd-center">Mali değeri yoktur, fiş yerine geçmez.</p>`;

const RESERVATION_SOURCE = `{{> letterhead}}
<h1 class="hd-title">Rezervasyon listesi</h1>
<p class="hd-muted">{{date | day}} · {{count}} rezervasyon · {{guests}} kişi</p>
<table class="hd-table">
<thead><tr><th>Saat</th><th>Ad</th><th>Telefon</th><th class="num">Kişi</th><th>Masa</th><th>Durum</th><th>Not</th></tr></thead>
<tbody>
{{#each rows as row}}<tr><td>{{row.hour}}</td><td>{{row.name}}</td><td>{{row.phone | phone}}</td><td class="num">{{row.guests}}</td><td>{{row.tables}}</td><td>{{row.status}}</td><td>{{row.note}}</td></tr>
{{/each}}</tbody></table>`;

const layoutOf = (
  output: string,
  paper: string,
  source: string,
  css?: string
): TemplateDefinition => ({
  key: `restaurant.${output}-${paper.toLowerCase()}`,
  name: OUTPUT_NAMES[output] as string,
  kind: paper === "A4" ? "document" : "receipt",
  paper: paper as TemplateDefinition["paper"],
  source,
  ...(css === undefined ? {} : { css }),
});
const layoutsOf = (
  output: string,
  papers: readonly string[],
  source: string,
  css?: string
) =>
  Object.fromEntries(
    papers.map((paper) => [paper, layoutOf(output, paper, source, css)])
  );
const ROLLS = ROLL_PAPERS.map(({ value }) => value);

type AddressSaid = {
  readonly no: number;
  readonly isPickup: boolean;
  readonly lines: readonly Pick<OrderLine, "name" | "qty">[];
};

/** The papers of what leaves the place, of the couriers and of the day's reservations. */
const registerDeliveryPapers = ({
  couriers,
  db,
  outputs,
  papers,
}: RestaurantWorld): void => {
  outputs.register({
    code: OUTPUT.addressSlip,
    layouts: layoutsOf(OUTPUT.addressSlip, ROLLS, ADDRESS_SOURCE, ITEMS_CSS),
    title: (id) => `Adres fişi · Sipariş ${String(papers.read(id).said["no"])}`,
    fileName: (_id, _params, { at, customer, no }) =>
      fileOf(
        OUTPUT.addressSlip,
        customer,
        `${no as string} ${dayOf(at as string)}`
      ),
    data: (id, company) => {
      const { said, seq } = papers.read(id);
      const { isPickup, lines, no } = said as AddressSaid;
      return {
        company,
        ...said,
        no: String(no),
        kind: isPickup ? "Gel al" : "Paket servis",
        copy: seq > 1 ? seq : null,
        lines: lines.map(({ name, qty }) => ({
          name,
          qty: (qty / ONE).toLocaleString("tr-TR", {
            maximumFractionDigits: 2,
          }),
        })),
      };
    },
    frozen: () => true,
  });
  outputs.register({
    code: OUTPUT.courierStatement,
    layouts: layoutsOf(
      OUTPUT.courierStatement,
      [...ROLLS, "A4"],
      COURIER_SOURCE
    ),
    title: (id) => `Kurye teslim dökümü · ${couriers.paper(id).courier}`,
    fileName: (_id, _params, { at, courier }) =>
      fileOf(OUTPUT.courierStatement, courier, dayOf(at as string)),
    data: (id, company) => {
      const { difference, orders, ...paper } = couriers.paper(id);
      return {
        company,
        ...paper,
        orders: orders.map((row) => ({ ...row, no: String(row.no) })),
        difference: Math.abs(difference),
        differenceLabel: difference < 0 ? "Eksik" : "Fazla",
      };
    },
    frozen: () => true,
  });
  outputs.register({
    code: OUTPUT.reservationList,
    layouts: layoutsOf(OUTPUT.reservationList, ["A4"], RESERVATION_SOURCE),
    title: (date) =>
      `Rezervasyon listesi ${date.split("-").reverse().join(".")}`,
    fileName: (date) => fileOf(OUTPUT.reservationList, null, date),
    data: (date, company) => {
      const rows = db
        .prepare(
          `SELECT substr(r.starts_at, 12) AS hour, c.name AS name, NULLIF(c.phone_e164, '') AS phone,
              r.guests AS guests, r.status AS status, r.note AS note,
              COALESCE((SELECT group_concat(name, ', ') FROM (SELECT t.name AS name
                FROM restaurant_reservation_table m JOIN restaurant_table t ON t.id = m.table_id
                WHERE m.reservation_id = r.id AND m.deleted_at IS NULL ORDER BY m.sort)), '') AS tables
            FROM restaurant_reservation r JOIN party_contact c ON c.id = r.contact_id
            WHERE r.starts_at >= ? AND r.starts_at < ? AND r.status <> 'cancelled' AND r.deleted_at IS NULL
            ORDER BY r.starts_at, c.name_sort, r.id`
        )
        .all(date, addDays(date, 1)) as {
        hour: string;
        name: string;
        phone: string | null;
        guests: number;
        status: ReservationStatus;
        note: string;
        tables: string;
      }[];
      return {
        company,
        date,
        count: rows.length,
        guests: rows.reduce((sum, row) => sum + row.guests, 0),
        rows: rows.map((row) => ({
          ...row,
          status: labelOfReservation(row.status),
        })),
      };
    },
  });
};

export { registerDeliveryPapers };
