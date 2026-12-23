import { readCompany } from "@handijitcom/data/sqlite";
import { SALES_INVOICE_TYPES } from "@handijitcom/domain-commercial-document";
import {
  createCommercialDocumentService,
  createSalesInvoices,
} from "@handijitcom/domain-commercial-document/sqlite";
import type {
  CommercialDocumentService,
  SalesInvoices,
} from "@handijitcom/domain-commercial-document/sqlite";
import { createEmployeeService } from "@handijitcom/domain-employee/sqlite";
import type { EmployeeService } from "@handijitcom/domain-employee/sqlite";
import type { Account, AccountId, Contact } from "@handijitcom/domain-party";
import { createPartyStore } from "@handijitcom/domain-party/sqlite";
import type { PartyStore } from "@handijitcom/domain-party/sqlite";
import { createProductService } from "@handijitcom/domain-product/sqlite";
import type { ProductService } from "@handijitcom/domain-product/sqlite";
import { createPromotionService } from "@handijitcom/domain-promotion/sqlite";
import {
  createFollowupService,
  createSqliteReminderStore,
  createTaskService,
} from "@handijitcom/domain-reminder/sqlite";
import type { TaskService } from "@handijitcom/domain-reminder/sqlite";
import { createSchedulingService } from "@handijitcom/domain-scheduling/sqlite";
import { createStockService } from "@handijitcom/domain-stock/sqlite";
import type { StockService } from "@handijitcom/domain-stock/sqlite";
import { createTreasuryService } from "@handijitcom/domain-treasury/sqlite";
import type { TreasuryService } from "@handijitcom/domain-treasury/sqlite";
import type {
  CompanyClock,
  EngineContext,
} from "@handijitcom/engine-kit/sqlite";

import { createCardMove, moveReferences, referencesTo } from "./merge";
import { RESTAURANT_TABLES } from "./schema";

/** The engine's own columns that name a contact or an account, by the record's type. */
const REFERENCES = {
  "party.contact": referencesTo(RESTAURANT_TABLES, "party_contact"),
  "party.account": referencesTo(RESTAURANT_TABLES, "party_account"),
} as const;

/** What a till does here beside what every till does. */
const TILL_KINDS = (
  [
    ["sale", "Satış", "in", true],
    ["sale_return", "Satış iadesi", "out", true],
    // A tip is the staff's money in the till: no sale, no income.
    ["tip", "Bahşiş", "in", false],
    ["tip_return", "Bahşiş ödemesi", "out", false],
    ["cash_in", "Kasaya para koyma", "in", false],
    ["cash_out", "Kasadan para alma", "out", false],
    // What a courier takes from the till and hands over to it: two sides of one move.
    ["courier_float", "Kuryeye para üstü", "out", false],
    ["courier_float_in", "Kasadan alınan para üstü", "in", false],
    ["courier_handover", "Kasaya teslim", "out", false],
    ["courier_handover_in", "Kuryeden teslim alınan", "in", false],
    ["courier_short", "Kurye hesabı eksiği", "out", true],
    ["courier_over", "Kurye hesabı fazlası", "in", true],
  ] as const
).map(([id, label, sign, pnl]) => ({
  id,
  label,
  sign,
  manual: true,
  internal: false,
  pnl,
}));

/** The domain packages' services of one open file. */
type RestaurantServices = {
  readonly party: PartyStore;
  readonly treasury: TreasuryService;
  readonly documents: CommercialDocumentService;
  readonly invoices: SalesInvoices;
  readonly tasks: TaskService;
  readonly employee: EmployeeService;
  readonly products: ProductService;
  readonly promotions: ReturnType<typeof createPromotionService>;
  readonly scheduling: ReturnType<typeof createSchedulingService>;
  readonly stock: StockService;
};

/** Makes the domain packages' services over the file, each told what the others need. */
const createServices = (
  { data, events }: EngineContext,
  clock: CompanyClock
): RestaurantServices => {
  const onEvent = events.emit;
  // Whose moments are business facts (a till's day): they read the company's moment, which a
  // sample moves to its past; every other row keeps the file's own stamp.
  const facts = { ...data, now: clock.now };

  /**
   * A merge of two cards moves every row that names the one that goes (ORTAK section 17): each
   * package in the chain stands here, by its `moveSubject` and, if it keeps money by account, its
   * `movePartyAccount`. `__tests__/sqlite/merge.test.ts` fails until it does.
   */
  const moveCard = createCardMove(() => ({
    subjects: [employee, followups, products, promotions, scheduling, stock],
    accounts: [treasury, documents],
  }));
  const mover =
    (type: keyof typeof REFERENCES) =>
    (from: string, to: string): void => {
      moveCard(type, from, to);
      moveReferences(data, REFERENCES[type], from, to);
    };

  /** Whom an account is of: an account has its contact as long as it lives. */
  const contactOf = (accountId: string): Contact =>
    party.contacts.get(
      (party.accounts.get(accountId as AccountId) as Account).contactId
    ) as Contact;

  const treasury = createTreasuryService(facts, {
    ledger: () => party.ledger,
    onEvent,
    requireReversalReason: true,
    extraMovementKinds: TILL_KINDS,
    texts: {
      errors: {
        // No account of a restaurant is let below zero by a setting; what is missing is written.
        INSUFFICIENT_BALANCE:
          "“{name}” hesabında yazılı para {balance}. Kasada daha çok varsa önce Kasa hareketleri’nden “Kasaya para koyma” olarak yazın.",
      },
    },
  });
  const party = createPartyStore(data, {
    cash: treasury.cashBridge,
    onEvent,
    onContactMerge: mover("party.contact"),
    onAccountMerge: mover("party.account"),
  });
  const documents = createCommercialDocumentService(facts, {
    ledger: () => party.ledger,
    partyOf: (accountId) => {
      const contact = contactOf(accountId);
      return { ...contact, phone: contact.phoneE164 };
    },
    // An order's credit payment writes the debt; the invoice cut from it never does.
    unpostedTypes: [...SALES_INVOICE_TYPES, "proforma"],
    onEvent,
  });
  const employee = createEmployeeService(data, {
    contacts: party.contacts,
    onEvent,
  });
  const products = createProductService(data, {
    onEvent: (event) => {
      stock.onProductEvent(event);
      onEvent(event);
    },
  });
  const stock = createStockService(data, {
    onEvent,
    // A dish is made whatever the records say; a count puts them right.
    negativeStock: () => "allow",
  });
  const promotions = createPromotionService(data, { stacking: "onePerLine" });
  const scheduling = createSchedulingService(data, { onEvent });
  const followups = createFollowupService({ context: data, triggers: [] });
  return {
    party,
    treasury,
    documents,
    invoices: createSalesInvoices(documents, {
      contactOf,
      company: () => readCompany(data),
      eInvoice: true,
      customer: { name: "Müşteri", of: "müşterinin" },
    }),
    tasks: createTaskService({
      store: createSqliteReminderStore({ context: facts }),
      now: clock.now,
    }),
    employee,
    products,
    promotions,
    scheduling,
    stock,
  };
};

export type { RestaurantServices };
export { createServices, TILL_KINDS };
