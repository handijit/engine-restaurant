import type { Pct2 } from "@handijitcom/decimal";
import { SETTING, TILL_KINDS } from "@handijitcom/engine-restaurant";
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
import { companyVatRate } from "@handijitcom/app-kit";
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
  SettingStore,
} from "@handijitcom/engine-kit/sqlite";

import { createCardFollow } from "./card-follow";
import type { CardFollow } from "./card-follow";
import { RESTAURANT_MIGRATION_CHAIN } from "./chain";
import { createContactFields } from "./contact-fields";
import type { ContactFields } from "./contact-fields";
import { createCardMove, moveReferences, referencesTo } from "./merge";
import { RESTAURANT_TABLES } from "./schema";

/** The engine's own columns that name a contact or an account, by the record's type. */
const REFERENCES = {
  "party.contact": referencesTo(RESTAURANT_TABLES, "party_contact"),
  "party.account": referencesTo(RESTAURANT_TABLES, "party_account"),
} as const;

/** The domain packages' services of one open file. */
type RestaurantServices = {
  readonly party: PartyStore;
  /** What waits for a contact follows their card. */
  readonly cards: CardFollow;
  readonly treasury: TreasuryService;
  readonly documents: CommercialDocumentService;
  readonly invoices: SalesInvoices;
  readonly tasks: TaskService;
  readonly contactFields: ContactFields;
  readonly employee: EmployeeService;
  readonly products: ProductService;
  readonly promotions: ReturnType<typeof createPromotionService>;
  readonly scheduling: ReturnType<typeof createSchedulingService>;
  readonly stock: StockService;
};

/** Makes the domain packages' services over the file, each told what the others need. */
const createServices = (
  { data, events }: EngineContext,
  clock: CompanyClock,
  settings: SettingStore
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
  const contactFields = createContactFields(data);
  const party = createPartyStore(data, {
    cash: treasury.cashBridge,
    onEvent,
    onContactMerge: (from, to) => {
      contactFields.merge(from, to);
      mover("party.contact")(from, to);
    },
    onAccountMerge: mover("party.account"),
    tables: RESTAURANT_MIGRATION_CHAIN.flatMap(({ tables }) => tables),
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
  const alcohol = data.db.prepare(
    `SELECT 1 FROM restaurant_product_profile WHERE product_id = ? AND is_alcohol = 1 AND deleted_at IS NULL`
  );
  const materials = data.db.prepare(
    "SELECT 1 FROM restaurant_material_profile WHERE product_id = ? AND deleted_at IS NULL"
  );
  const products = createProductService(data, {
    companyRate: () => companyVatRate(settings) as Pct2 | null,
    // What is bought and what is poured have rates of their own (Menü, Kurallar).
    classRate: ({ id }) =>
      materials.get(id) !== undefined
        ? (settings.read(SETTING.vatMaterials) as Pct2)
        : alcohol.get(id) !== undefined
          ? (settings.read(SETTING.vatAlcohol) as Pct2)
          : null,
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
  const waiting = `FROM restaurant_reservation r
    JOIN scheduling_appointment p ON p.id = r.appointment_id
    WHERE r.status IN ('booked', 'confirmed') AND r.deleted_at IS NULL`;
  const cards = createCardFollow(data, documents, {
    follow: (contact, renewed) => {
      for (const { id } of data.db
        .prepare(`SELECT p.id AS id ${waiting} AND r.contact_id = ?`)
        .all(contact) as { id: string }[]) {
        const { endsAt, resources, startsAt, title, version } =
          scheduling.appointments.get(id);
        const name = renewed("name", title as string);
        if (name !== title)
          scheduling.appointments.save(
            { id, version, startsAt, endsAt, resources, title: name },
            // The hour is kept already: a name is no reason to weigh it again.
            { override: { reason: "Kart değişti" } }
          );
      }
    },
    waiting: `SELECT r.contact_id AS id ${waiting}`,
  });
  return {
    party,
    cards,
    contactFields,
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
