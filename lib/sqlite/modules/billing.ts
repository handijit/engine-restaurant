import { lineAmount } from "@handijitcom/decimal";
import type { Kurus, Pct2, Price4, Qty4 } from "@handijitcom/decimal";
import { SALES_INVOICE_TYPES } from "@handijitcom/domain-commercial-document";
import type {
  CommercialDocument,
  LineInput,
} from "@handijitcom/domain-commercial-document";
import {
  documentRecordService,
  seriesRecordService,
} from "@handijitcom/domain-commercial-document/sqlite";
import type { ProductId } from "@handijitcom/domain-product";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  hasDishes,
  INVOICE,
  NUMBER_SERIES,
  NUMBERED_DOCUMENTS,
  omit,
  ONE,
  OUTPUT,
  restaurantError,
  shareOf,
} from "@handijitcom/engine-restaurant";
import type {
  OrderDetail,
  OrderLine,
  OrderView,
} from "@handijitcom/engine-restaurant";
import { z } from "zod";

import {
  accept,
  chosen,
  day,
  debtTerms,
  id,
  kurus,
  paymentLines,
  written,
} from "../input";
import { linesData } from "../outputs";
import { ORDER_SOURCE } from "../payments";
import type { RestaurantWorld } from "../world";

const [SALES_INVOICE, SALES_RETURN] = SALES_INVOICE_TYPES;
/** What an invoice's line was made from. */
const LINE_SOURCE = "restaurant.order_line";

const parts = z
  .array(
    z.object({
      line: id,
      qty: z.number().int().min(1).max(100_000_000).optional(),
    })
  )
  .min(1, "İade edilecek ürünü seçin.")
  .max(500);
/** `billing`: the bill, the payments and what is given back of them, the debts and the invoices. */
/** Which orders are asked for: the same question for their list and for what they come to. */
const ordersAsked = {
  search: z.string().max(200).optional(),
  /** Only those of the business day it is: past midnight still the evening's. */
  today: z.boolean().default(false),
  from: day.optional(),
  to: day.optional(),
  status: z.enum(["open", "paid", "refund", "sold", "cancelled"]).optional(),
};

const billingModule = (world: RestaurantWorld): OperationTable => {
  const {
    bridge,
    clock,
    data,
    days,
    operations,
    orderList,
    orderTotals,
    orders,
    outputs,
    papers,
    payments,
    services: {
      answered,
      cards,
      documents,
      invoices,
      party,
      products,
      treasury,
    },
    till,
  } = world;
  const { db } = data;

  // --- The bill ---------------------------------------------------------------------------------
  const billOf = (order: OrderView): { bill: string; seq: number } => {
    const { id: bill, seq } = papers.keep("bill", order.id, {
      no: String(order.no),
      name: order.name,
      waiter: order.waiterName,
      guests: order.guests,
      ...linesData(order),
      due: order.due,
      isPart: order.paid !== 0,
      payments: payments
        .of(order.id)
        .filter(({ isReversal, isReversed }) => !isReversal && !isReversed)
        .map(({ amount, tender }) => ({ label: tender, amount })),
    });
    return { bill, seq };
  };

  // --- The invoices -----------------------------------------------------------------------------
  const invoiceOf = (
    order: string,
    type: string
  ): CommercialDocument | null => {
    const found = documents
      .list({
        types: [type],
        origin: { type: ORDER_SOURCE, id: order },
        limit: 50,
      })
      .rows.find(({ cancelledAt }) => cancelledAt === null);
    return found === undefined ? null : documents.get(found.id);
  };
  const isStanding = ({
    cancelledAt,
    finalizedAt,
  }: Pick<CommercialDocument, "cancelledAt" | "finalizedAt">): boolean =>
    finalizedAt !== null && cancelledAt === null;
  const needInvoice = (invoice: string): CommercialDocument => {
    const document = documents.get(invoice);
    if (
      document === null ||
      !(SALES_INVOICE_TYPES as readonly string[]).includes(document.type)
    )
      throw restaurantError("NOT_FOUND", "Fatura bulunamadı.");
    return document;
  };
  const invoiceRecord = omit(
    documentRecordService(documents, {
      types: [...SALES_INVOICE_TYPES],
      row: (document) => ({
        contact: party.accounts.get(document.accountId as never)?.contactId,
        order: document.origin?.id,
        open_amount:
          document.type === SALES_INVOICE && isStanding(document)
            ? Math.min(
                payments.owed(document.origin?.id as string),
                document.totals.payable
              )
            : null,
        lacks_e_document:
          isStanding(document) && document.eDocumentNumber === null,
      }),
      filters: {
        // Asked of the documents themselves: a row is made for the page alone.
        "no-e-document": {
          query: (value) => ({ lacksEDocument: value === true }),
        },
      },
    }),
    // A removed draft is prepared again from its order, which may have another invoice by then.
    "restore"
  );
  /** What is left of an order's lines, each at what was paid for it. */
  const invoiceLines = (order: OrderView): readonly LineInput[] => {
    const left = orders.returnable(order.id);
    return order.lines.flatMap((line) => {
      const quantity = left[line.id] ?? 0;
      if (quantity === 0 || line.total + line.orderOff === 0) return [];
      const unitPrice = (line.unitPrice * 100) as Price4;
      // What is off the whole order is the invoice's own discount, not the line's.
      const paid = Math.round(
        ((line.total + line.orderOff) * quantity) / line.qty
      );
      return [
        {
          item: { type: LINE_SOURCE, id: line.id },
          description: [line.name, line.portion].filter(Boolean).join(" · "),
          quantity: quantity as Qty4,
          unitCode: "C62",
          unitPrice,
          discountAmount: (lineAmount(quantity as Qty4, unitPrice) -
            paid) as Kurus,
          vatRate: line.taxRate as Pct2,
          // Its card's reason; asked as the invoice is issued when the card says none.
          exemptionCode:
            line.taxRate === 0 && line.productId !== null
              ? (products.vat.of(line.productId as ProductId, "sale")
                  ?.exemptionCode ?? null)
              : null,
        },
      ];
    });
  };
  /**
   * The order's own discount on its invoice: as the share it was given as, or as what is left of
   * it when the share does not come to the same kuruş or a part was given back.
   */
  const invoiceOff = (
    { lines, off }: OrderView,
    invoiced: readonly LineInput[]
  ): { readonly amount: Kurus } | { readonly rate: Pct2 } | null => {
    const amount = invoiced.reduce((sum, { item, quantity }) => {
      const line = lines.find((each) => each.id === item?.id) as OrderLine;
      return sum + Math.round((line.orderOff * quantity) / line.qty);
    }, 0);
    if (amount === 0) return null;
    const whole = invoiced.reduce(
      (sum, { discountAmount, quantity, unitPrice }) =>
        sum +
        lineAmount(quantity, unitPrice as Price4) -
        (discountAmount as Kurus),
      0
    );
    return off !== null &&
      "rate" in off &&
      shareOf(whole, off.rate, ONE) === amount
      ? { rate: off.rate as Pct2 }
      : { amount: amount as Kurus };
  };
  const drafted = ({ id: invoice, version }: CommercialDocument) => ({
    id: invoice,
    version,
  });

  /** The refunds that stand. */
  const refundsOf = (order: string): readonly string[] =>
    (
      db
        .prepare(
          `SELECT id FROM restaurant_order WHERE refund_of_id = ? AND status = 'paid' AND deleted_at IS NULL
            ORDER BY opened_at, id`
        )
        .all(order) as { id: string }[]
    ).map((row) => row.id);
  const detail = (order: string): OrderDetail => {
    const view = orders.view(order);
    const { open } = days.state();
    const { businessDay } = db
      .prepare(
        "SELECT business_day_id AS businessDay FROM restaurant_order WHERE id = ?"
      )
      .get(order) as { businessDay: string };
    const invoice = invoiceOf(
      order,
      view.refundOf === null ? SALES_INVOICE : SALES_RETURN
    );
    /** Whether an invoice stands that what came back is still written on. */
    const isOnInvoice = (sale: string): boolean => {
      const cut = invoiceOf(sale, SALES_INVOICE);
      return (
        cut !== null &&
        cut.finalizedAt !== null &&
        (view.closedAt as string) >= cut.createdAt
      );
    };
    const briefOf = (each: string) => {
      const { date, id: of, name, total } = orders.view(each);
      return { id: of, name, date, total };
    };
    return {
      order: view,
      payments: payments.of(order),
      isOfToday: open?.id === businessDay,
      owed: payments.owed(order),
      canTakeBack:
        orders.cancelledAt(order) !== null ||
        (view.refundOf !== null &&
          view.status === "paid" &&
          open?.id === businessDay),
      hasTaken: orders.hasTaken(order),
      returnable: orders.returnable(order),
      refunds: refundsOf(order).map(briefOf),
      original:
        view.refundOf === null
          ? null
          : {
              ...briefOf(view.refundOf),
              hasInvoice: isOnInvoice(view.refundOf),
            },
      invoice:
        invoice === null
          ? null
          : {
              id: invoice.id,
              number: invoice.number,
              isDraft: invoice.finalizedAt === null,
            },
    };
  };

  const dayOf = (isToday: boolean): { readonly day?: string } =>
    isToday ? { day: days.state().date } : {};

  return {
    ...bridge(INVOICE, invoiceRecord as never),
    ...bridge(
      NUMBER_SERIES,
      seriesRecordService(documents, {
        types: NUMBERED_DOCUMENTS.map(({ value }) => value),
      }) as never
    ),
    ...operationTable(operations, "billing", {
      "orders.list": operation({
        input: z.object({
          ...ordersAsked,
          offset: z.number().int().min(0).optional(),
          limit: z.number().int().min(1).max(500).optional(),
        }),
        run: ({ today, ...query }) => orderList({ ...query, ...dayOf(today) }),
      }),
      // What the orders of the same question come to.
      "orders.totals": operation({
        input: z.object(ordersAsked),
        run: ({ today, ...query }) =>
          orderTotals({ ...query, ...dayOf(today) }),
      }),
      "orders.detail": operation({
        input: z.object({ order: id }),
        run: ({ order }) => detail(order),
      }),
      "billing.bill": operation({
        input: z.object({ order: id }),
        write: true,
        run: ({ order }) => {
          const view = orders.view(order);
          if (!hasDishes(view))
            throw restaurantError("CONFLICT", "Önce ürün ekleyin.");
          const { bill, seq } = billOf(view);
          if (view.status === "open")
            orders.update(order, { status: "bill_requested" });
          return { order: orders.view(order), tickets: [], bill, seq };
        },
      }),
      "billing.pay": operation({
        input: z.object({
          order: id,
          payments: paymentLines,
          ...debtTerms,
        }),
        write: true,
        run: ({ order, ...paying }) => {
          const tickets = payments.pay(order, paying);
          const view = orders.view(order);
          // What the guest is given is kept as it is now.
          if (view.status === "paid")
            outputs.render({ output: OUTPUT.paymentSlip, record: order });
          return { order: view, tickets };
        },
      }),
      "billing.payment.reverse": operation({
        input: z.object({
          payment: id,
          reason: written.default("Ödeme geri alındı"),
        }),
        write: true,
        run: ({ payment, reason }) => ({
          order: orders.view(payments.reverse(payment, reason)),
          tickets: [],
        }),
      }),
      "billing.payment.correct": operation({
        input: z.object({
          payment: id,
          tender: id,
          reason: written,
          ...debtTerms,
        }),
        write: true,
        run: ({ payment, tender, ...to }) => ({
          order: payments.correct(payment, tender, to),
        }),
      }),
      "billing.refund": operation({
        input: z.object({
          order: id,
          lines: parts,
          tender: id,
          reason: chosen,
          accept,
        }),
        write: true,
        run: ({ accept: yes, lines, order, reason, tender }) => {
          const back = answered(yes, () =>
            payments.refund(order, lines, tender, reason)
          );
          outputs.render({ output: OUTPUT.paymentSlip, record: back });
          return { id: back };
        },
      }),
      "billing.refund.reverse": operation({
        input: z.object({ refund: id }),
        write: true,
        run: ({ refund }) => {
          const { closedAt, refundOf } = orders.view(refund);
          if (refundOf === null)
            throw restaurantError("NOT_FOUND", "İade bulunamadı.");
          if (invoiceOf(refund, SALES_RETURN) !== null)
            throw restaurantError(
              "WRONG_STATUS",
              "Bu iadenin faturası var. Önce faturayı iptal edin ya da taslağını silin."
            );
          const invoice = invoiceOf(refundOf, SALES_INVOICE);
          // One written after it holds only what was left.
          if (invoice !== null && invoice.createdAt >= (closedAt as string))
            throw restaurantError(
              "WRONG_STATUS",
              "Siparişin faturası bu iadeden sonra hazırlanmış. Önce faturayı iptal edin ya da taslağını silin."
            );
          payments.unrefund(refund);
          return { id: refundOf };
        },
      }),
      "billing.collect": operation({
        input: z.object({ contact: id, amount: kurus, tender: id, accept }),
        write: true,
        run: ({ accept: yes, amount, contact, tender: tenderId }) => {
          const tender = till.tender(tenderId);
          if (tender.kind === "credit")
            throw restaurantError(
              "INVALID",
              "Borç veresiyeyle kapanmaz; ödeme türünü seçin.",
              "tender"
            );
          const { cash } = answered(yes, () =>
            party.ledger.collect({
              accountId: payments.accountOf(contact),
              date: days.need().date,
              amount: amount as Kurus,
              cashAccountId: till.accountOf(tender).id,
              method:
                tender.kind === "cash"
                  ? "cash"
                  : tender.kind === "transfer"
                    ? "wire_transfer"
                    : "card",
              allocate: "oldest",
            })
          );
          outputs.render({ output: OUTPUT.receipt, record: cash.sourceId });
          return { id: cash.sourceId };
        },
      }),
      "billing.collect.reverse": operation({
        input: z.object({
          movement: id,
          reason: written.default("Tahsilat geri alındı"),
        }),
        write: true,
        run: ({ movement, reason }) => {
          const row = treasury.getMovement(movement as never);
          if (row.partyAccountId === null)
            throw restaurantError(
              "WRONG_STATUS",
              "Bu hareket bir tahsilat değil."
            );
          const back = treasury.takeBack(row.id, {
            date: days.need().date,
            reason,
          });
          // A payment of a closed day goes back with a receipt of its own.
          for (const { id: receipt, number } of back)
            if (number !== null)
              outputs.render({ output: OUTPUT.receipt, record: receipt });
          return { movements: back.map((each) => each.id) };
        },
      }),

      "billing.invoice.draft": operation({
        // `contact`: whom it is written to, when not the order's customer.
        input: z.object({ order: id, contact: id.optional() }),
        undo: "Fatura taslağı hazırlandı",
        run: ({ contact, order }) => {
          const view = orders.view(order);
          if (view.status !== "paid" || view.refundOf !== null)
            throw restaurantError(
              "WRONG_STATUS",
              "Fatura, ödemesi alınmış hesaptan kesilir."
            );
          const recipient = contact ?? view.contactId;
          if (recipient === null)
            throw restaurantError(
              "WRONG_STATUS",
              "Fatura müşteri kartına kesilir; önce müşteriyi seçin.",
              "contact"
            );
          if (invoiceOf(order, SALES_INVOICE) !== null)
            throw restaurantError(
              "CONFLICT",
              "Bu siparişin faturası zaten var."
            );
          const lines = invoiceLines(view);
          if (lines.length === 0 || view.total === 0)
            throw restaurantError(
              "WRONG_STATUS",
              "Faturaya yazılacak ürün kalmamış."
            );
          const draft = documents.createDraft({
            type: SALES_INVOICE,
            date: clock.today(),
            accountId: payments.accountOf(recipient),
            origin: { type: ORDER_SOURCE, id: order },
            pricesIncludeVat: true,
            lines,
            documentDiscount: invoiceOff(view, lines),
          });
          // Of an order nobody was named on; a named one keeps its customer, the debt and the payments.
          orders.nameCustomer(order, recipient, draft.id);
          return drafted(draft);
        },
      }),
      "billing.invoice.return": operation({
        input: z.object({ order: id }),
        undo: "İade faturası taslağı hazırlandı",
        run: ({ order }) => {
          const { closedAt, refundOf } = orders.view(order);
          if (refundOf === null)
            throw restaurantError(
              "WRONG_STATUS",
              "Önce iade yapın; iade faturası iadeden kesilir."
            );
          if (invoiceOf(order, SALES_RETURN) !== null)
            throw restaurantError("CONFLICT", "Bu iadenin faturası zaten var.");
          const invoice = invoiceOf(refundOf, SALES_INVOICE);
          if (invoice === null || invoice.finalizedAt === null)
            throw restaurantError(
              "WRONG_STATUS",
              "İade edilen siparişin kesilmiş faturası yok."
            );
          if ((closedAt as string) < invoice.createdAt)
            throw restaurantError(
              "WRONG_STATUS",
              "Bu iade faturadan önce yapılmış; fatura zaten iadesiz kesildi."
            );
          const invoiced = new Map(
            invoice.lines.map((line) => [line.item?.id, line.id])
          );
          const back = db
            .prepare(
              `SELECT void_of_id AS line, -qty AS quantity FROM restaurant_order_line
                WHERE order_id = ? AND menu_line_id IS NULL AND deleted_at IS NULL ORDER BY sort, id`
            )
            .all(order) as { line: string; quantity: Qty4 }[];
          const draft = invoices.returnDraft(invoice.id, {
            date: clock.today(),
            lines: back.map(({ line, quantity }) => ({
              line: invoiced.get(line) as string,
              quantity,
            })),
          });
          return drafted(
            cards.renew(
              documents.updateDraft(draft.id, draft.version, {
                origin: { type: ORDER_SOURCE, id: order },
              })
            )
          );
        },
      }),
      "billing.invoice.issue": operation({
        input: z.object({
          invoice: id,
          version: z.number().int().min(1),
          /** Why the lines without VAT that do not say it have none. */
          exemption: id.nullable().default(null),
        }),
        write: true,
        run: ({ exemption, invoice, version }) => {
          const draft = needInvoice(invoice);
          const changed =
            draft.type === SALES_INVOICE &&
            db
              .prepare(
                `SELECT 1 FROM restaurant_order WHERE refund_of_id = ? AND opened_at > ?
                  AND status = 'paid' AND deleted_at IS NULL`
              )
              .get(draft.origin?.id as string, draft.createdAt) !== undefined;
          if (changed)
            throw restaurantError(
              "WRONG_STATUS",
              "Taslaktan sonra iade yapılmış; taslağı silip yeniden hazırlayın."
            );
          const issued = invoices.issue(invoice, version, { exemption });
          outputs.render({ output: OUTPUT.invoice, record: issued.id });
          return { id: issued.id, number: issued.number };
        },
      }),
      // Why lines of a draft have no VAT, written before it is issued.
      "billing.invoice.exemption": operation({
        input: z.object({
          invoice: id,
          version: z.number().int().min(1),
          exemption: id,
          lines: z.array(id).max(500).optional(),
        }),
        write: true,
        run: ({ exemption, invoice, lines, version }) => {
          needInvoice(invoice);
          return drafted(invoices.exempt(invoice, version, exemption, lines));
        },
      }),
      // Cut to the wrong customer or by mistake: the payments and the stock stay as they are, the order
      // is as it was before the invoice.
      "billing.invoice.cancel": operation({
        input: z.object({ invoice: id }),
        write: true,
        run: ({ invoice }) => {
          const document = needInvoice(invoice);
          if (document.finalizedAt === null)
            throw restaurantError(
              "WRONG_STATUS",
              "Bu fatura henüz kesilmedi; taslağı silin."
            );
          if (document.cancelledAt !== null)
            throw restaurantError("CONFLICT", "Bu fatura zaten iptal edilmiş.");
          const hasReturn =
            document.type === SALES_INVOICE &&
            refundsOf(document.origin?.id as string).some(
              (refund) => invoiceOf(refund, SALES_RETURN) !== null
            );
          if (hasReturn)
            throw restaurantError(
              "WRONG_STATUS",
              "Bu faturanın iade faturası var; önce onu iptal edin ya da taslağını silin."
            );
          const { id: cancelled, number } = documents.cancel(invoice, {
            reason: "Fatura iptal edildi",
            date: clock.today(),
          });
          orders.unnameCustomer(document.origin?.id as string, cancelled);
          return { id: cancelled, number };
        },
      }),
      "billing.invoice.detail": operation({
        input: z.object({ invoice: id }),
        run: ({ invoice }) => {
          const { origin } = needInvoice(invoice);
          const {
            contactId,
            contactName,
            id: order,
            name,
            no,
          } = orders.view(origin?.id as string);
          return {
            // The debt is of the order's customer, whoever the invoice is written to.
            order: { id: order, no, name, contactId, contactName },
            related: invoices.related(invoice),
          };
        },
      }),
      "billing.invoice.eInvoice.check": operation({
        input: z.object({ invoice: id }),
        run: ({ invoice }) => invoices.check(invoice),
      }),
      "billing.invoice.eInvoice": operation({
        input: z.object({ invoice: id }),
        run: ({ invoice }) => invoices.file(invoice),
      }),
      "billing.invoice.eArchive.portal": operation({
        input: z.object({ invoice: id }),
        run: ({ invoice }) => invoices.portal(invoice),
      }),
      "billing.invoice.eDocument": operation({
        input: z.object({
          invoice: id,
          number: z.string().trim().max(40),
          uuid: z.string().trim().max(40),
        }),
        write: true,
        run: ({ invoice, number, uuid }) => {
          invoices.recordEDocument(invoice, {
            number: number === "" ? null : number,
            uuid: uuid === "" ? null : uuid,
          } as never);
          return {};
        },
      }),
    }),
  };
};

export { billingModule };
