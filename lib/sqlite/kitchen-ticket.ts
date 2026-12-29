import type { TemplateDefinition } from "@handijitcom/doc-template";
import {
  courseName,
  ONE,
  ORDER_KINDS,
  OUTPUT,
  OUTPUT_NAMES,
  restaurantError,
  ROLL_PAPERS,
  TICKET_KINDS,
} from "@handijitcom/engine-restaurant";
import type { TicketKind } from "@handijitcom/engine-restaurant";

import { orderFile } from "./file-name";
import type { KitchenLine, TicketHead } from "./tickets";
import type { RestaurantWorld } from "./world";

type TicketRow = {
  readonly kind: TicketKind;
  readonly station: string;
  readonly head: Omit<TicketHead, "orderId">;
  readonly lines: readonly KitchenLine[];
  readonly at: string;
  readonly isAgain: boolean;
};

/** What the law wants on a slip that is no receipt (YASAL.md). */
const NO_RECEIPT = "MALİ DEĞERİ YOKTUR - FİŞ YERİNE GEÇMEZ";

/** How many stands at the paper's left edge, as wide as it is; the name and its details after it. */
const ITEMS_CSS = `.items td:first-child:not(:last-child){width:1%;white-space:nowrap;vertical-align:top}`;

/** The kitchen's slip: whose, what and how; never a price. */
const SOURCE = `<div class="hd-section">{{station}} · {{what}}</div>
<div class="hd-field hd-field--key"><span class="hd-field__label">{{kind}}</span><span class="hd-field__value">{{name}}</span></div>
{{#if from}}<p><strong>{{from}} masasından taşındı</strong></p>{{/if}}
<p class="hd-muted">No {{no}} · {{at | datetime}}{{#if waiter}} · {{waiter}}{{/if}}{{#if guests}} · {{guests}} kişi{{/if}}{{#if again}} · yeniden basıldı{{/if}}</p>
{{#if note}}<p><strong>Not: {{note}}</strong></p>{{/if}}
{{#if lines}}<table class="hd-table items"><tbody>
{{#each lines as line}}{{#if line.course}}<tr><td colspan="2"><strong>{{line.course}}</strong></td></tr>{{/if}}<tr><td><strong>{{line.qty}}</strong></td><td><strong>{{line.name}}</strong>{{#each line.options as option}}<br>{{#if option.isRemoved}}<strong>{{option.label}}</strong>{{else}}{{option.label}}{{/if}}{{/each}}{{#if line.note}}<br>Not: {{line.note}}{{/if}}</td></tr>
{{/each}}</tbody></table>{{/if}}
<p class="hd-note hd-center">${NO_RECEIPT}</p>`;

const layoutOf = (paper: string): TemplateDefinition => ({
  key: `restaurant.${OUTPUT.kitchenTicket}-${paper}`,
  name: OUTPUT_NAMES[OUTPUT.kitchenTicket] as string,
  kind: "receipt",
  paper: paper as TemplateDefinition["paper"],
  source: SOURCE,
  css: ITEMS_CSS,
});

/** Registers the kitchen's slip; it is printed from what the ticket kept, never from the order. */
const registerKitchenTicket = ({ db, outputs }: RestaurantWorld): void => {
  const ticketOf = (id: string): TicketRow => {
    const row = db
      .prepare(
        `SELECT t.kind AS kind, s.name AS station, t.header_json AS head, t.lines_json AS lines,
            t.at AS at, t.printed_at IS NOT NULL AS isAgain
          FROM restaurant_kitchen_ticket t JOIN restaurant_station s ON s.id = t.station_id
          WHERE t.id = ?`
      )
      .get(id) as
      | (Omit<TicketRow, "head" | "isAgain" | "lines"> & {
          head: string;
          lines: string;
          isAgain: number;
        })
      | undefined;
    if (row === undefined)
      throw restaurantError("NOT_FOUND", "Mutfak fişi bulunamadı.");
    return {
      ...row,
      isAgain: row.isAgain === 1,
      head: JSON.parse(row.head) as TicketRow["head"],
      lines: JSON.parse(row.lines) as TicketRow["lines"],
    };
  };
  outputs.register({
    code: OUTPUT.kitchenTicket,
    layouts: Object.fromEntries(
      ROLL_PAPERS.map(({ value }) => [value, layoutOf(value)])
    ),
    title: (id) => {
      const { head, station } = ticketOf(id);
      return `${station} fişi · ${head.name}`;
    },
    fileName: (id) => {
      const { at, head } = ticketOf(id);
      return orderFile(OUTPUT.kitchenTicket, { ...head, at });
    },
    data: (id) => {
      const { at, head, isAgain, kind, lines, station } = ticketOf(id);
      return {
        station,
        what: TICKET_KINDS.find(({ value }) => value === kind)?.label,
        kind: ORDER_KINDS.find(({ value }) => value === head.kind)?.label,
        name: head.name,
        from: head.from,
        no: String(head.no),
        at,
        waiter: head.waiter,
        guests: head.guests,
        note: head.note,
        again: isAgain,
        lines: lines.map((line, index) => ({
          qty: `${(line.qty / ONE).toLocaleString("tr-TR", { maximumFractionDigits: 2 })} x`,
          name: [line.name, line.portion].filter(Boolean).join(" · "),
          options: line.options,
          note: line.note,
          // A course is said over its first dish.
          course:
            line.course > 0 && lines[index - 1]?.course !== line.course
              ? courseName(line.course)
              : "",
        })),
      };
    },
  });
};

export { ITEMS_CSS, NO_RECEIPT, registerKitchenTicket };
