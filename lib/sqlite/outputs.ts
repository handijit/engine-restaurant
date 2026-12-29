import { discountName } from "@handijitcom/app-kit";
import type { Discount } from "@handijitcom/app-kit";
import type { TemplateDefinition } from "@handijitcom/doc-template";
import {
  commercialDocumentLiveData,
  commercialDocumentPrintData,
  commercialDocumentTemplates,
} from "@handijitcom/domain-commercial-document";
import type { CommercialDocument } from "@handijitcom/domain-commercial-document";
import {
  accountStatementData,
  accountStatementFile,
  accountStatementTemplate,
} from "@handijitcom/domain-party";
import {
  receiptLiveData,
  receiptPrintData,
  treasuryTemplates,
} from "@handijitcom/domain-treasury";
import {
  ONE,
  OUTPUT,
  OUTPUT_NAMES,
  restaurantError,
  ROLL_PAPERS,
} from "@handijitcom/engine-restaurant";
import type { OrderView } from "@handijitcom/engine-restaurant";
import { formatPhone } from "@handijitcom/tr";

import type { Accounts } from "./account";
import { fileOf, orderFile } from "./file-name";
import type { RestaurantWorld } from "./world";

/** What the law wants on a bill (YASAL.md). */
const NO_BILL = "Mali değeri yoktur, adisyon belgesi yerine geçmez.";
const NO_RECEIPT = "Mali değeri yoktur, fiş yerine geçmez.";

const LINES = `<table class="hd-table">
<thead><tr><th>Ürün</th><th class="num">Tutar</th></tr></thead>
<tbody>
{{#each lines as line}}<tr><td>{{line.qty}} x {{line.name}}{{#if line.detail}}<br>{{line.detail}}{{/if}}{{#if line.price}}<br>{{line.price}}{{/if}}</td><td class="num">{{line.amount | amount}}</td></tr>
{{/each}}</tbody>
</table>
<table class="hd-totals">
{{#if hasOff}}<tr><td>Ara toplam</td><td>{{gross | money}}</td></tr>{{/if}}
{{#if discount}}<tr><td>İndirim</td><td>-{{discount | money}}</td></tr>{{/if}}
{{#if comp}}<tr><td>İkram</td><td>-{{comp | money}}</td></tr>{{/if}}
{{#if off}}<tr><td>{{offName}}</td><td>-{{off | money}}</td></tr>{{/if}}
<tr><td><strong>Toplam (KDV dahil)</strong></td><td><strong>{{total | money}}</strong></td></tr>
`;

/** Hesap dökümü: what the guest is asked for. */
const BILL_SOURCE = `{{> letterhead}}
<div class="hd-field hd-field--key"><span class="hd-field__label">{{word}} {{no}}</span><span class="hd-field__value">{{name}}</span></div>
<p class="hd-muted">{{at | datetime}}{{#if waiter}} · {{waiter}}{{/if}}{{#if guests}} · {{guests}} kişi{{/if}}{{#if copy}} · <strong>{{copy}}. döküm</strong>{{/if}}</p>
${LINES}{{#if isPart}}<tr><td><strong>Kalan</strong></td><td><strong>{{due | money}}</strong></td></tr>{{/if}}
</table>
<p class="hd-note hd-center">${NO_BILL}</p>
{{> footer}}`;

/**
 * Ödeme dökümü and İade dökümü: the number to call out, and how it was paid. The theme draws the last
 * row of the totals as the paper's sum, so what was paid stands in a table of its own.
 */
const SLIP_SOURCE = `{{> letterhead}}
{{#if corrected}}<p class="hd-note"><strong>{{corrected}}</strong></p>{{/if}}
<div class="hd-field hd-field--key"><span class="hd-field__label">{{label}}</span><span class="hd-field__value">{{name}}</span></div>
<p class="hd-muted">{{at | datetime}}{{#if waiter}} · {{waiter}}{{/if}}{{#if customer}} · {{customer}}{{/if}}</p>
{{#if original}}<p>{{original}}</p>{{/if}}
${LINES}</table>
{{#if payments}}<table class="hd-table"><tbody>
{{#each payments as row}}<tr><td>{{row.label}}</td><td class="num">{{row.amount | money}}</td></tr>{{/each}}
{{#if tips}}<tr><td>Bahşiş</td><td class="num">{{tips | money}}</td></tr>{{/if}}
{{#if change}}<tr><td>Alınan para</td><td class="num">{{handed | money}}</td></tr>
<tr><td>Para üstü</td><td class="num">{{change | money}}</td></tr>{{/if}}
</tbody></table>{{/if}}
<p class="hd-note hd-center">${NO_RECEIPT}</p>
{{> footer}}`;

/** What of an invoice was paid as it was issued, and what is left of it. */
const INVOICE_REST = `{{#if rest}}<table class="hd-totals">
{{#if rest.paid}}<tr><td>Ödenen</td><td>{{rest.paid | money}}</td></tr>{{/if}}
<tr><td><strong>Kalan</strong></td><td><strong>{{rest.left | money}}</strong></td></tr>
</table>{{/if}}`;

const onRolls = (
  output: string,
  source: string
): Readonly<Record<string, TemplateDefinition>> =>
  Object.fromEntries(
    ROLL_PAPERS.map(({ value }) => [
      value,
      {
        key: `restaurant.${output}-${value}`,
        name: OUTPUT_NAMES[output] as string,
        kind: "receipt",
        paper: value,
        source,
      },
    ])
  );

const qtyText = (qty: number): string =>
  (Math.abs(qty) / ONE).toLocaleString("tr-TR", { maximumFractionDigits: 2 });
const priceText = (kurus: number): string =>
  (kurus / 100).toLocaleString("tr-TR", { minimumFractionDigits: 2 });

/** An order's lines and totals as a paper says them; what is given back is said without a minus. */
const linesData = (order: OrderView): Readonly<Record<string, unknown>> => {
  const sign = order.refundOf === null ? 1 : -1;
  return {
    lines: order.lines
      .filter(({ qty }) => qty !== 0)
      .map((line) => ({
        qty: qtyText(line.qty),
        name: [line.name, line.portion].filter(Boolean).join(" · "),
        detail: [
          ...line.options.map(({ name }) => name),
          ...line.parts.map(({ name }) => name),
          ...(line.campaign === "" ? [] : [line.campaign]),
          ...(line.isComp ? ["İkram"] : []),
        ].join(", "),
        // One of something needs no sum under it.
        price:
          line.qty === ONE
            ? ""
            : `${qtyText(line.qty)} x ${priceText(line.unitPrice)}`,
        amount: sign * line.amount,
      })),
    gross: sign * order.gross,
    discount: sign * order.discount,
    comp: sign * order.comp,
    off: sign * order.offAmount,
    offName: discountName(order.off as Discount | null),
    hasOff: order.discount !== 0 || order.comp !== 0 || order.offAmount !== 0,
    total: sign * order.total,
  };
};

/** The papers of money: the bill, the payment slip, the receipt, the invoice and the account. */
const registerOutputs = (world: RestaurantWorld, accounts: Accounts): void => {
  const { clock, orders, outputs, papers, payments, program, services } = world;
  const { documents, party, treasury } = services;

  outputs.register({
    code: OUTPUT.bill,
    layouts: onRolls(OUTPUT.bill, BILL_SOURCE),
    title: (id) => `Hesap dökümü · ${papers.read(id).said["name"] as string}`,
    fileName: (_id, _params, { at, name, no }) =>
      orderFile(OUTPUT.bill, { at, name, no } as Parameters<
        typeof orderFile
      >[1]),
    data: (id, company) => {
      const { said, seq } = papers.read(id);
      return {
        company,
        ...said,
        word: program.term("order"),
        copy: seq > 1 ? seq : null,
      };
    },
    frozen: () => true,
  });

  outputs.register({
    code: OUTPUT.paymentSlip,
    layouts: onRolls(OUTPUT.paymentSlip, SLIP_SOURCE),
    title: (id) => {
      const { name, refundOf } = orders.view(id);
      return `${refundOf === null ? "Ödeme dökümü" : "İade dökümü"} · ${name}`;
    },
    fileName: (id) => {
      const { closedAt, name, no, openedAt, refundOf } = orders.view(id);
      return {
        ...orderFile(OUTPUT.paymentSlip, {
          at: closedAt ?? openedAt,
          name,
          no,
        }),
        ...(refundOf === null ? {} : { document: "İade dökümü" }),
      };
    },
    data: (id, company) => {
      const order = orders.view(id);
      const isRefund = order.refundOf !== null;
      const rows = payments
        .of(id)
        .filter(({ isReversal, isReversed }) => !isReversal && !isReversed);
      const original =
        order.refundOf === null ? null : orders.view(order.refundOf);
      return {
        company,
        label: isRefund ? "İade dökümü" : program.term("order"),
        // The number is what is called out at the counter.
        name: order.name,
        at: order.closedAt,
        waiter: order.waiterName,
        customer: order.contactName,
        original:
          original === null
            ? ""
            : `${original.date.split("-").reverse().join(".")} günkü ${program.term("order").toLocaleLowerCase("tr")} ${String(original.no)} için`,
        ...linesData(order),
        payments: rows
          .filter(({ amount }) => amount !== 0)
          .map(({ amount, tender }) => ({
            label: tender,
            amount: Math.abs(amount),
          })),
        tips: order.tips,
        handed: rows.reduce((sum, { given }) => sum + given, 0),
        change: rows.reduce(
          (sum, { amount, given, tip }) =>
            sum + Math.max(0, given - amount - tip),
          0
        ),
      };
    },
    frozen: (id) => orders.view(id).closedAt !== null,
    live: (id) => ({
      corrected: payments.of(id).some(({ isReversal }) => isReversal)
        ? "Ödeme türü sonradan düzeltildi."
        : "",
    }),
  });

  const templates = treasuryTemplates();
  const receiptOf = (movement: string) =>
    treasury.receiptData(movement as never);
  outputs.register({
    code: OUTPUT.receipt,
    layouts: {
      "receipt-80": templates.receiptRoll,
      "A5-landscape": templates.receipt,
    },
    // Money taken and money paid are two papers of one output.
    title: (movement) => {
      const { kind, number } = receiptOf(movement);
      return `${kind === "payment" ? "Tediye makbuzu" : (OUTPUT_NAMES[OUTPUT.receipt] as string)} ${number}`;
    },
    fileName: (movement) => {
      const { kind, number, partyName } = receiptOf(movement);
      return {
        ...fileOf(OUTPUT.receipt, partyName, number),
        ...(kind === "payment" ? { document: "Tediye makbuzu" } : {}),
      };
    },
    data: (movement, company) => {
      // Only money taken from or paid to somebody has a receipt.
      const { partyAccountId } = treasury.getMovement(movement as never);
      const contact = party.accounts.get(partyAccountId as never)?.contactId;
      const phone = party.contacts.get(contact as never)?.phoneE164;
      return receiptPrintData(receiptOf(movement), {
        company,
        partyPhone: phone ? formatPhone(phone) : null,
      });
    },
    frozen: () => true,
    live: (movement) => receiptLiveData(receiptOf(movement)),
  });

  const documentOf = (id: string): CommercialDocument =>
    documents.get(id) as CommercialDocument;
  outputs.register({
    code: OUTPUT.invoice,
    layouts: {
      A4: commercialDocumentTemplates(undefined, {
        beforeFooter: INVOICE_REST,
      }).invoice,
    },
    title: (id) => {
      const { number, type } = documentOf(id);
      return [type === "sales_invoice" ? "Fatura" : "İade faturası", number]
        .filter(Boolean)
        .join(" ");
    },
    fileName: (id) => {
      const { number, party: buyer, type } = documentOf(id);
      return {
        ...fileOf(OUTPUT.invoice, buyer?.name, number ?? "taslak"),
        ...(type === "sales_invoice" ? {} : { document: "İade faturası" }),
      };
    },
    data: (id, company) => {
      const document = documentOf(id);
      const { payable } = document.totals;
      // Written to somebody else than the order's customer, it says nothing of a payment.
      const { contactId, date, name } = orders.view(
        document.origin?.id as string
      );
      const isOfCustomer =
        contactId !== null &&
        payments.accountOf(contactId) === document.accountId;
      const left = Math.min(
        payments.owed(document.origin?.id as string),
        payable
      );
      return {
        ...commercialDocumentPrintData(document, {
          company,
          purpose: `${name} · ${date.split("-").reverse().join(".")}`,
        }),
        // Of this sale alone: what the customer owes besides stands only in their statement.
        rest:
          document.type === "sales_invoice" && isOfCustomer && left > 0
            ? { paid: payable - left, left }
            : null,
      };
    },
    frozen: (id) => documentOf(id).finalizedAt !== null,
    live: (id) => commercialDocumentLiveData(documentOf(id)),
  });

  const statementOf = (
    contact: string,
    { from, to }: Readonly<Record<string, unknown>>
  ) => {
    const card = party.contacts.get(contact as never);
    if (card === null)
      throw restaurantError("NOT_FOUND", "Müşteri bulunamadı.");
    return {
      statement: accounts.statement(payments.accountOf(contact), {
        ...(typeof from === "string" ? { from } : {}),
        ...(typeof to === "string" ? { to } : {}),
      }),
      customer: {
        name: card.name,
        phone: card.phoneE164,
        taxNumber: card.taxNumber,
        address: [card.address, card.district, card.city]
          .filter(Boolean)
          .join(", "),
      },
      today: clock.today(),
      isSupplier: card.kind === "supplier",
    };
  };
  outputs.register({
    code: OUTPUT.accountStatement,
    layouts: { A4: accountStatementTemplate() },
    fileName: (contact, { from, to }) =>
      fileOf(
        OUTPUT.accountStatement,
        party.contacts.get(contact as never)?.name,
        [from, to ?? clock.today()]
          .filter((day) => typeof day === "string")
          .join(" ")
      ),
    data: (contact, company, params) => ({
      company,
      document: { title: OUTPUT_NAMES[OUTPUT.accountStatement] },
      ...accountStatementData(statementOf(contact, params)),
    }),
    // Without the name the package gives: the file is called what the PDF is.
    excel: (contact, params) => ({
      tables: accountStatementFile(statementOf(contact, params)).tables,
    }),
  });
};

export { linesData, registerOutputs };
