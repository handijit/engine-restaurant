import { debtParts } from "@handijitcom/app-kit";
import {
  ListCount,
  ProgramRecordDialog,
  useEngine,
  useLoad,
  useMoreList,
} from "@handijitcom/app-kit/program-react";
import {
  AccountState,
  ContentCard,
  formatBalance,
  ListPage,
  RecordPage,
  TableCard,
  useNavigation,
  useSection,
  WriteButton,
  useShellNavigate,
} from "@handijitcom/app-kit/react";
import { today } from "@handijitcom/date";
import { formatCustomValue } from "@handijitcom/domain-custom-field";
import type {
  CustomFieldDefinition,
  CustomFieldValues,
} from "@handijitcom/domain-custom-field";
import { CONTACT_KINDS } from "@handijitcom/engine-restaurant";
import type {
  ContactKindId,
  OrderRowView,
} from "@handijitcom/engine-restaurant";
import {
  ConfirmDialog,
  DataTable,
  FormGrid,
  formatDate,
  formatPhone,
  StatusBadge,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { FC, ReactElement } from "react";
import { useState } from "react";

import { AccountTab } from "../account-tab";
import type { Account } from "../account-tab";
import { HandDebtDialog } from "../charge";
import { OrderTable } from "../cash/order-table";
import { Fact, labelIn, moneyText, useRun } from "../kit";
import { MergeDialog, useUnmerge } from "../merge-dialog";
import { CollectFor } from "../parts/collect";
import { ContactAnswers, ContactFieldEditor } from "../parts/contact-fields";
import { SmallList } from "../parts/small-list";
import { ADDRESS_FIELDS } from "../delivery/destination";
import { PersonStamps } from "../stamps";
import type { PeopleTab, PersonTab, Route } from "../routes";
import { useListed } from "../use-listed";
import type { Frame } from "../use-listed";
import { useRecordColumns } from "../parts/cells";
import { BookDialog } from "../parts/reservation-dialogs";

type Person = {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly kind: ContactKindId;
  /** The business day of the last order; null without one. */
  readonly last_order: string | null;
  /** Their paid orders and what those came to; of the list alone. */
  readonly orders?: number;
  readonly spent?: number;
  readonly custom: CustomFieldValues;
  readonly phone: string | null;
  readonly email: string | null;
  readonly district: string | null;
  readonly city: string | null;
  readonly address: string | null;
  readonly tax_number: string | null;
  readonly tax_office: string | null;
  readonly e_invoice: boolean;
  readonly credit_limit: number | null;
  readonly due_days: number | null;
  readonly notes: string | null;
  readonly balance: number;
};
type Debtor = {
  readonly id: string;
  readonly name: string;
  readonly phone: string | null;
  readonly balance: number;
  readonly dueDate: string | null;
  readonly overdueAmount: number;
  readonly overdueDays: number;
};

/** What a new card asks; the rest is written on its page. */
const NEW_FIELDS = [
  "name",
  "phone",
  "tax_number",
  "tax_office",
  "address",
  "credit_limit",
] as const;
/** Where a new customer's orders are brought to; another address is added on the page. */
const DELIVERY_FIELDS = [
  "delivery_neighborhood",
  "delivery_address",
  "delivery_note",
  "district",
  "city",
] as const;
/** The two cards of a person's page, each with the dialog that changes it. */
const CARDS = {
  who: {
    title: "Bilgiler",
    fields: ["name", "phone", "email", "address", "district", "city", "notes"],
  },
  account: {
    title: "Fatura ve veresiye",
    fields: [
      "tax_number",
      "tax_office",
      "e_invoice",
      "credit_limit",
      "due_days",
    ],
  },
} as const;
type Card = keyof typeof CARDS;
/** What stood on the account before the program, by the side it stands on. */
const OPENING: Readonly<Record<ContactKindId, string>> = {
  customer: "opening_balance",
  supplier: "opening_payable",
};

const phoneText = (phone: string | null): string =>
  phone === null ? "–" : formatPhone(phone);

const CardList = ({
  frame,
  kind,
}: {
  readonly frame: Frame;
  readonly kind: ContactKindId;
}): ReactElement => {
  const { call, has } = useEngine();
  const navigation = useNavigation<Route>();
  const [isAdding, setAdding] = useState(false);
  const { data: own } = useLoad(
    () =>
      call<{ fields: readonly CustomFieldDefinition[] }>("party.fields.list"),
    []
  );
  const word = labelIn(CONTACT_KINDS, kind).toLocaleLowerCase("tr");
  const list = useListed<Person>("party.contact:list", {
    input: { filters: { kind: [kind] } },
    placeholder: "Ad, telefon ya da vergi no ara",
  });
  const columns = useRecordColumns<Person>({
    record: "contact",
    onOpen: ({ id }) => navigation.navigate({ view: "person", id }),
    onChanged: list.reload,
    columns: [
      {
        key: "name",
        isWrapped: true,
        label: "Ad",
        isAlwaysVisible: true,
        render: ({ name }) => name,
      },
      {
        key: "balance",
        readOnly: "computed",
        label: kind === "customer" ? "Borcu" : "Hesap",
        isNumeric: true,
        isAlwaysVisible: true,
        render: ({ balance }) => formatBalance(balance),
      },
      {
        key: "phone",
        label: "Telefon",
        render: ({ phone }) => phoneText(phone),
      },
      {
        key: "district",
        isWrapped: true,
        label: "İlçe",
        render: ({ district }) => district ?? "–",
      },
      ...(kind === "customer"
        ? [
            {
              key: "last",
              readOnly: "computed" as const,
              label: "Son sipariş",
              render: ({ last_order }: Person) =>
                last_order === null ? "–" : formatDate(last_order),
            },
            {
              key: "orders",
              readOnly: "computed" as const,
              label: "Sipariş sayısı",
              isNumeric: true,
              render: ({ orders = 0 }: Person) =>
                orders === 0 ? "–" : String(orders),
            },
            {
              key: "spent",
              readOnly: "computed" as const,
              label: "Bugüne kadarki tutar",
              isMoney: true,
              render: ({ spent = 0 }: Person) =>
                spent === 0 ? "–" : moneyText(spent),
            },
          ]
        : []),
      ...(own?.fields ?? [])
        .filter(({ showInList }) => showInList)
        .map((field) => ({
          key: `custom-${field.key}`,
          readOnly: "page" as const,
          label: field.label,
          render: ({ custom }: Person) =>
            formatCustomValue(field, custom[field.key]) || "–",
        })),
    ],
  });
  const add = {
    label: `Yeni ${word}`,
    isWrite: true,
    onClick: () => setAdding(true),
  };
  return (
    <>
      <ListPage
        {...frame}
        {...list.page}
        primaryAction={add}
        empty={{
          title: `Henüz ${word} yok.`,
          description:
            kind === "customer"
              ? "Veresiye verdiğiniz ya da fatura kestiğiniz kişi ve firmaları ekleyin."
              : "Mal aldığınız firmaları ekleyin; ödemeleri Kasa’dan yazılır.",
          action: add,
        }}
      >
        <DataTable<Person>
          label={labelIn(CONTACT_KINDS, kind)}
          rows={[...list.rows]}
          getRowKey={({ id }) => id}
          onRowActivate={({ id }) =>
            navigation.navigate({ view: "person", id })
          }
          columns={columns}
        />
      </ListPage>
      {isAdding && (
        <ProgramRecordDialog
          record="contact"
          title={add.label}
          size="standard"
          fields={[
            ...NEW_FIELDS,
            ...(kind === "customer" && has("delivery") ? DELIVERY_FIELDS : []),
            OPENING[kind],
          ]}
          initial={{ kind }}
          onClose={() => setAdding(false)}
          onSaved={({ id }) => {
            // Closed first: the list stays open in its tab.
            setAdding(false);
            navigation.navigate({ view: "person", id });
          }}
        />
      )}
    </>
  );
};

/** What is owed in words; what of it is late stands apart in the problem colour, with its days. */
const Owed = ({ debt }: { readonly debt: Debtor }): ReactElement => {
  const { late, lateness, owed } = debtParts(debt);
  return (
    <>
      {lateness === "whole" ? (
        <StatusBadge tone="danger">{owed}</StatusBadge>
      ) : (
        owed
      )}
      {late !== null && (
        <>
          {" "}
          <StatusBadge tone="danger">{late}</StatusBadge>
        </>
      )}
    </>
  );
};

const DebtorList = ({ frame }: { readonly frame: Frame }): ReactElement => {
  const navigation = useNavigation<Route>();
  const list = useListed<Debtor>("party.debtors", {
    placeholder: "Ad ya da telefon ara",
  });
  const columns = useRecordColumns<Debtor>({
    record: "contact",
    onOpen: ({ id }) =>
      navigation.navigate({ view: "person", id, tab: "account" }),
    onChanged: list.reload,
    columns: [
      {
        key: "name",
        isWrapped: true,
        label: "Ad",
        isAlwaysVisible: true,
        render: ({ name }) => name,
      },
      {
        key: "phone",
        label: "Telefon",
        render: ({ phone }) => phoneText(phone),
      },
      {
        key: "due",
        readOnly: "page",
        label: "Ödeme tarihi",
        render: ({ dueDate }) => (dueDate === null ? "–" : formatDate(dueDate)),
      },
      {
        key: "balance",
        readOnly: "computed",
        label: "Borcu",
        // Words, not a bare amount: numeric for its place, not money.
        isNumeric: true,
        isAlwaysVisible: true,
        render: (debtor) => <Owed debt={debtor} />,
      },
    ],
  });
  return (
    <ListPage
      {...frame}
      {...list.page}
      empty={{ title: "Borcu olan kimse yok." }}
    >
      <DataTable<Debtor>
        label="Borçlular"
        rows={[...list.rows]}
        getRowKey={({ id }) => id}
        onRowActivate={({ id }) =>
          navigation.navigate({ view: "person", id, tab: "account" })
        }
        columns={columns}
      />
    </ListPage>
  );
};

/** Müşteriler: who owes the place and who orders, those with a debt, and whom it buys from. */
const PeoplePage: FC<{ readonly tab?: PeopleTab }> = ({
  tab = "customers",
}) => {
  const { term } = useEngine();
  const navigation = useNavigation<Route>();
  const frame: Frame = {
    title: term("contact.plural"),
    testId: "people",
    tabs: {
      activeId: tab,
      onChange: (id) =>
        navigation.replace({ view: "people", tab: id as PeopleTab }),
      items: [
        { id: "customers", label: term("contact.plural") },
        { id: "debtors", label: "Borçlular" },
        { id: "suppliers", label: "Tedarikçiler" },
        { id: "fields", label: "Ek alanlar" },
      ],
    },
  };
  switch (tab) {
    case "customers":
      return <CardList key={tab} frame={frame} kind="customer" />;
    case "debtors":
      return <DebtorList frame={frame} />;
    case "suppliers":
      return <CardList key={tab} frame={frame} kind="supplier" />;
    case "fields":
      return <ListPage {...frame} panel={<ContactFieldEditor />} />;
  }
};

const PersonOrders = ({
  contact,
}: {
  readonly contact: string;
}): ReactElement => {
  const { term } = useEngine();
  const navigation = useNavigation<Route>();
  const load = useMoreList<OrderRowView>("party.orders", { contact });
  return (
    <TableCard title={term("order.plural")} footer={<ListCount list={load} />}>
      <OrderTable
        rows={load.data?.rows ?? []}
        hasDate
        onChanged={load.reload}
        onOpen={(id) => navigation.navigate({ view: "order", id })}
      />
    </TableCard>
  );
};

type Address = {
  readonly id: string;
  readonly version: number;
  readonly label: string;
  readonly neighborhood: string | null;
  readonly address: string;
  readonly district: string | null;
  readonly access_note: string | null;
};

/** Where the customer's orders are brought to. */
const PersonAddresses = ({
  contact,
}: {
  readonly contact: string;
}): ReactElement => (
  <SmallList<Address>
    record="address"
    channel="party.address"
    nameOf={({ label }) => label}
    label="Adresler"
    addLabel="Yeni adres"
    emptyMessage="Henüz adres yok. Paket sipariş alırken de eklenebilir."
    filters={{ contact: [contact] }}
    initial={{ contact }}
    fields={[...ADDRESS_FIELDS]}
    columns={[
      {
        key: "label",
        label: "Ad",
        isAlwaysVisible: true,
        render: ({ label }) => label,
      },
      {
        key: "neighborhood",
        label: "Mahalle",
        render: ({ neighborhood }) => neighborhood ?? "–",
      },
      {
        key: "address",
        label: "Adres",
        isAlwaysVisible: true,
        render: ({ address }) => address,
      },
      {
        key: "district",
        isWrapped: true,
        label: "İlçe",
        render: ({ district }) => district ?? "–",
      },
      {
        key: "access_note",
        label: "Tarif",
        render: ({ access_note }) => access_note ?? "–",
      },
    ]}
  />
);

/** Bir müşteri ya da tedarikçi: who they are, what is owed, what they ordered. */
const PersonPage: FC<{ readonly id: string; readonly tab?: PersonTab }> = ({
  id,
  tab = "summary",
}) => {
  const { call, has, term } = useEngine();
  const navigation = useNavigation<Route>();
  const openAgain = useShellNavigate<Route>();
  const { run } = useRun();
  const [current, setCurrent] = useSection<string>(tab);
  const [dialog, setDialog] = useState<
    Card | "book" | "charge" | "collect" | "merge" | "remove" | "unmerge" | null
  >(null);
  const load = useLoad(async () => {
    const [person, account, merged] = await Promise.all([
      call<Person>("party.contact:get", id),
      call<Account>("party.account.state", { contact: id }),
      call<{ readonly id: string; readonly name: string } | null>(
        "party.duplicates.merged",
        { contact: id }
      ),
    ]);
    return { person, account, merged };
  }, [id]);
  const unmerge = useUnmerge(load.reload);
  const isSupplier = load.data?.person.kind === "supplier";
  const list: Route = {
    view: "people",
    ...(isSupplier ? { tab: "suppliers" } : {}),
  };
  const back = {
    label: term("contact.plural"),
    onClick: () => navigation.navigate(list),
  };
  if (load.data === null)
    return (
      <RecordPage
        testId="person"
        title={term("contact")}
        back={back}
        isLoading={load.isLoading}
        error={load.error}
        onRetry={load.reload}
        tabs={[]}
      />
    );
  const { account, merged, person } = load.data;
  const close = (): void => setDialog(null);
  const changed = (): void => {
    close();
    load.reload();
  };
  const card = (name: Card, facts: ReactElement): ReactElement => (
    <ContentCard
      title={CARDS[name].title}
      actions={
        <WriteButton
          type="button"
          size={UISize.SMALL}
          variant={UIVariant.GHOST}
          aria-label={`Düzenle: ${CARDS[name].title}`}
          onClick={() => setDialog(name)}
        >
          Düzenle
        </WriteButton>
      }
    >
      <FormGrid>{facts}</FormGrid>
    </ContentCard>
  );
  return (
    <>
      <RecordPage
        testId="person"
        title={person.name}
        meta={[
          labelIn(CONTACT_KINDS, person.kind),
          person.phone === null ? null : formatPhone(person.phone),
        ]
          .filter(Boolean)
          .join(" · ")}
        back={back}
        {...(isSupplier
          ? {}
          : {
              nextStep: {
                label: "Tahsil et",
                isWrite: true,
                onClick: () => setDialog("collect"),
              },
            })}
        actions={[
          ...(isSupplier
            ? []
            : [
                // What is begun here is begun for them: nobody is looked for again.
                ...(has("delivery")
                  ? [
                      {
                        id: "packet",
                        label: "Paket sipariş al",
                        isWrite: true,
                        onSelect: () =>
                          navigation.navigate({
                            view: "delivery-new",
                            contact: id,
                            round: Date.now(),
                          }),
                      },
                    ]
                  : []),
                ...(has("reservations")
                  ? [
                      {
                        id: "book",
                        label: "Rezervasyon al",
                        isWrite: true,
                        onSelect: () => setDialog("book"),
                      },
                    ]
                  : []),
                {
                  id: "charge",
                  label: "Borç yaz",
                  isWrite: true,
                  onSelect: () => setDialog("charge"),
                },
              ]),
          {
            id: "merge",
            label: "Birleştir",
            isWrite: true,
            onSelect: () => setDialog("merge"),
          },
          ...(merged === null
            ? []
            : [
                {
                  id: "unmerge",
                  label: "Birleştirmeyi geri al",
                  isWrite: true,
                  onSelect: () => setDialog("unmerge"),
                },
              ]),
          {
            id: "remove",
            label: "Sil",
            isWrite: true,
            isDanger: true,
            onSelect: () => setDialog("remove"),
          },
        ]}
        activeTabId={current}
        onTabChange={setCurrent}
        tabs={[
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content: (
              <>
                <ContentCard title="Hesap durumu">
                  <AccountState
                    balance={{
                      balance: account.balance,
                      dueDate: account.dueDate,
                      overdueAmount: account.overdueAmount,
                      today: today(),
                    }}
                  />
                </ContentCard>
                {card(
                  "who",
                  <>
                    <Fact label="Telefon" value={phoneText(person.phone)} />
                    <Fact label="E-posta" value={person.email} />
                    <Fact label="İlçe" value={person.district} />
                    <Fact label="İl" value={person.city} />
                    <Fact label="Adres" value={person.address} span={12} />
                    <Fact label="Not" value={person.notes} span={12} />
                  </>
                )}
                {card(
                  "account",
                  <>
                    <Fact label="Vergi no" value={person.tax_number} />
                    <Fact label="Vergi dairesi" value={person.tax_office} />
                    <Fact
                      label="e-Fatura mükellefi"
                      value={person.e_invoice ? "Evet" : "Hayır"}
                    />
                    <Fact
                      label="Veresiye limiti"
                      value={
                        person.credit_limit === null
                          ? "Sınırsız"
                          : moneyText(person.credit_limit)
                      }
                    />
                    <Fact
                      label="Ödeme vadesi"
                      value={
                        person.due_days === null
                          ? null
                          : `${String(person.due_days)} gün`
                      }
                    />
                  </>
                )}
                <ContactAnswers contact={id} />
              </>
            ),
          },
          {
            id: "account",
            label: "Hesap dökümü",
            frame: "cards",
            content: (
              <AccountTab
                contact={id}
                name={person.name}
                isSupplier={isSupplier}
                account={account}
                onChanged={changed}
              />
            ),
          },
          ...(isSupplier
            ? []
            : [
                ...(has("delivery")
                  ? [
                      {
                        id: "addresses",
                        label: "Adresler",
                        frame: "cards" as const,
                        content: <PersonAddresses contact={id} />,
                      },
                    ]
                  : []),
                ...(has("loyalty")
                  ? [
                      {
                        id: "stamps",
                        label: "Damga kartı",
                        frame: "cards" as const,
                        content: <PersonStamps contact={id} />,
                      },
                    ]
                  : []),
                {
                  id: "orders",
                  label: "Siparişler",
                  frame: "cards" as const,
                  content: <PersonOrders contact={id} />,
                },
              ]),
        ]}
      />
      {dialog === "book" && (
        <BookDialog contact={id} day={today()} onClose={close} onDone={close} />
      )}
      {dialog === "charge" && (
        <HandDebtDialog contact={person} onClose={close} onDone={changed} />
      )}
      {dialog === "collect" && (
        <CollectFor
          contact={person}
          suggested={Math.max(0, account.balance)}
          onClose={close}
          onCollected={changed}
        />
      )}
      {(dialog === "who" || dialog === "account") && (
        <ProgramRecordDialog
          record="contact"
          title={CARDS[dialog].title}
          fields={[
            ...CARDS[dialog].fields,
            ...(dialog === "account" ? [OPENING[person.kind]] : []),
          ]}
          row={person}
          onClose={close}
          onSaved={changed}
        />
      )}
      {dialog === "merge" && (
        <MergeDialog person={person} onClose={close} onMerged={load.reload} />
      )}
      {merged !== null && (
        <ConfirmDialog
          isOpen={dialog === "unmerge"}
          title="Birleştirme geri alınsın mı?"
          description={`${merged.name} yeniden açılır; kendi siparişleri, hesabı ve belgeleri ona döner.`}
          confirmLabel="Birleştirmeyi geri al"
          onClose={close}
          onConfirm={async () => {
            await unmerge(merged.id);
            close();
          }}
        />
      )}
      <ConfirmDialog
        isOpen={dialog === "remove"}
        variant="destructive"
        title={`${person.name} silinsin mi?`}
        description="Hesabında hareket, faturası ya da siparişi olan kayıt silinmez."
        confirmLabel="Kaydı sil"
        onClose={close}
        onConfirm={async () => {
          const gone = await run(
            "party.contact:remove",
            { id, version: person.version },
            {
              done: "Kayıt silindi.",
              onUndone: () => openAgain({ view: "person", id }),
            }
          );
          close();
          if (gone !== undefined) navigation.replace(list);
        }}
      />
    </>
  );
};

export { PeoplePage, PersonPage };
