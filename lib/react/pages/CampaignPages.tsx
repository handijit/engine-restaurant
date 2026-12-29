import {
  ProgramRecordDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  ListPage,
  RecordPage,
  useNavigation,
  WriteButton,
  useShellNavigate,
} from "@handijitcom/app-kit/react";
import {
  CAMPAIGN_DAYS,
  CAMPAIGN_KINDS,
  CAMPAIGN_STATUSES,
  qtyText,
} from "@handijitcom/engine-restaurant";
import type {
  CampaignResult,
  CampaignStatus,
} from "@handijitcom/engine-restaurant";
import {
  Alert,
  ConfirmDialog,
  DataTable,
  formatDate,
  FormGrid,
  formatPhone,
  StatusBadge,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { FC, ReactElement } from "react";
import { useState } from "react";

import { Fact, labelIn, moneyText, useRun } from "../kit";
import { SmallList } from "../parts/small-list";
import type { CampaignTab, Route } from "../routes";
import { useListed } from "../use-listed";
import type { Frame } from "../use-listed";
import { readOnly, useRecordColumns } from "../parts/cells";

type Campaign = {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly kind: string;
  readonly summary: string;
  readonly days: string;
  readonly time_from: string | null;
  readonly time_to: string | null;
  readonly valid_from: string | null;
  readonly valid_to: string | null;
  readonly products: readonly string[];
  readonly menus: readonly string[];
  readonly groups: readonly string[];
  readonly active: boolean;
  readonly status: CampaignStatus;
};

/** The campaign's parts, each edited in a dialog of its own. */
const SECTIONS = {
  offer: {
    title: "İndirim",
    fields: ["name", "kind", "percent", "price", "buy", "pay"],
  },
  scope: {
    title: "Hangi ürünlerde",
    fields: ["groups", "products", "menus"],
  },
  when: {
    title: "Ne zaman",
    fields: ["days", "time_from", "time_to", "valid_from", "valid_to"],
  },
} as const;
type Section = keyof typeof SECTIONS;

const toneOf = (status: CampaignStatus) =>
  CAMPAIGN_STATUSES.find(({ value }) => value === status)?.tone ?? "neutral";

const datesText = ({ valid_from, valid_to }: Campaign): string =>
  valid_from === null && valid_to === null
    ? "Süresiz"
    : valid_to === null
      ? `${formatDate(valid_from as string)} tarihinden sonra`
      : valid_from === null
        ? `${formatDate(valid_to)} tarihine kadar`
        : `${formatDate(valid_from)} – ${formatDate(valid_to)}`;
const hoursText = ({ time_from, time_to }: Campaign): string =>
  time_from === null ? "Bütün gün" : `${time_from} – ${time_to ?? ""}`;
const whenText = (campaign: Campaign): string =>
  `${labelIn(CAMPAIGN_DAYS, campaign.days)}, ${hoursText(campaign).toLocaleLowerCase("tr")}`;

const Campaigns = ({ frame }: { readonly frame: Frame }): ReactElement => {
  const navigation = useNavigation<Route>();
  const [isAdding, setAdding] = useState(false);
  const list = useListed<Campaign>("pricing.promotion:list", {
    placeholder: "Kampanya adı ara",
  });
  const columns = useRecordColumns<Campaign>({
    record: "campaign",
    onOpen: ({ id }) => navigation.navigate({ view: "campaign", id }),
    onChanged: list.reload,
    columns: [
      {
        key: "name",
        label: "Kampanya",
        isAlwaysVisible: true,
        render: ({ name }) => name,
      },
      {
        key: "summary",
        readOnly: "page",
        label: "İndirim",
        isAlwaysVisible: true,
        render: ({ summary }) => summary,
      },
      {
        key: "when",
        readOnly: "page",
        label: "Ne zaman",
        render: whenText,
      },
      {
        key: "dates",
        readOnly: "page",
        label: "Tarihler",
        render: datesText,
      },
      {
        key: "status",
        readOnly: "computed",
        label: "Durum",
        isAlwaysVisible: true,
        render: ({ status }) => (
          <StatusBadge tone={toneOf(status)}>
            {labelIn(CAMPAIGN_STATUSES, status)}
          </StatusBadge>
        ),
      },
    ],
  });
  const add = {
    label: "Yeni kampanya",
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
          title: "Henüz kampanya yok.",
          description:
            "Öğle indirimi, mutlu saatler ya da “2 al 1 öde” ekleyin; siparişte kendiliğinden uygulanır. Alkollü içecek kampanyaya girmez.",
          action: add,
        }}
      >
        <DataTable<Campaign>
          label="Kampanyalar"
          rows={[...list.rows]}
          getRowKey={({ id }) => id}
          onRowActivate={({ id }) =>
            navigation.navigate({ view: "campaign", id })
          }
          columns={columns}
        />
      </ListPage>
      {isAdding && (
        <ProgramRecordDialog
          record="campaign"
          title="Yeni kampanya"
          // It starts closed: its days and hours are written on its page before it runs.
          initial={{ active: false }}
          fields={[...SECTIONS.offer.fields, ...SECTIONS.scope.fields]}
          onClose={() => setAdding(false)}
          onSaved={({ id }) => {
            // Closed first: the list stays open in its tab.
            setAdding(false);
            navigation.navigate({ view: "campaign", id });
          }}
        />
      )}
    </>
  );
};

const StampRules = (): ReactElement => (
  <SmallList<{
    readonly id: string;
    readonly version: number;
    readonly name: string;
    readonly stamps: number;
    readonly reward_name: string;
    readonly active: boolean;
  }>
    record="stamp_rule"
    channel="loyalty.rule"
    nameOf={({ name }) => name}
    label="Damga kartları"
    addLabel="Yeni damga kartı"
    emptyMessage="Henüz damga tanımı yok. Önce Menü bölümünde ürünlerinizi ekleyin. Sonra “Yeni damga kartı” deyip damga kazandıran grupları, kaç damgada ödül verileceğini ve ödül ürünü seçin."
    fields={["name", "groups", "stamps", "reward", "active"]}
    columns={[
      {
        key: "name",
        label: "Ad",
        isAlwaysVisible: true,
        render: ({ name }) => name,
      },
      {
        key: "stamps",
        label: "Ödül için damga",
        isNumeric: true,
        render: ({ stamps }) => String(stamps),
      },
      {
        key: "reward",
        label: "Ödül",
        isAlwaysVisible: true,
        render: ({ reward_name }) => reward_name,
      },
      {
        key: "active",
        label: "Açık",
        render: ({ active }) => (
          <StatusBadge tone={active ? "success" : "neutral"}>
            {active ? "Açık" : "Kapalı"}
          </StatusBadge>
        ),
      },
    ]}
  />
);

type Holder = {
  readonly contact: string;
  readonly rule: string;
  readonly name: string;
  readonly phone: string | null;
  readonly card: string;
  readonly stamps: number;
  readonly needed: number;
  /** The business day of the last stamp. */
  readonly last: string;
};

const Holders = ({ frame }: { readonly frame: Frame }): ReactElement => {
  const navigation = useNavigation<Route>();
  const list = useListed<Holder>("loyalty.holders", {
    placeholder: "Müşteri adı ya da telefon ara",
  });
  return (
    <ListPage
      {...frame}
      {...list.page}
      empty={{
        title: "Henüz damgası olan müşteri yok.",
        description:
          "Siparişe müşteri seçilince ödemeyle birlikte damgası yazılır.",
      }}
    >
      <DataTable<Holder>
        label="Damgası olan müşteriler"
        rows={[...list.rows]}
        getRowKey={({ contact, rule }) => `${contact}|${rule}`}
        onRowActivate={({ contact }) =>
          navigation.navigate({ view: "person", id: contact, tab: "stamps" })
        }
        columns={readOnly("computed", [
          {
            key: "name",
            label: "Müşteri",
            isAlwaysVisible: true,
            render: ({ name }) => name,
          },
          {
            key: "phone",
            label: "Telefon",
            render: ({ phone }) => (phone === null ? "–" : formatPhone(phone)),
          },
          { key: "card", label: "Kart", render: ({ card }) => card },
          {
            key: "stamps",
            label: "Damga",
            isAlwaysVisible: true,
            render: ({ needed, stamps }) => (
              <StatusBadge tone={stamps >= needed ? "success" : "neutral"}>
                {`${String(stamps)} / ${String(needed)}${stamps >= needed ? ", ödül hazır" : ""}`}
              </StatusBadge>
            ),
          },
          {
            key: "last",
            label: "Son damga",
            render: ({ last }) => formatDate(last),
          },
        ])}
      />
    </ListPage>
  );
};

/** Kampanyalar: what is taken off by itself, and the cards that fill with stamps. */
const CampaignsPage: FC<{ readonly tab?: CampaignTab }> = ({
  tab = "campaigns",
}) => {
  const { has } = useEngine();
  const navigation = useNavigation<Route>();
  const frame: Frame = {
    title: "Kampanyalar",
    testId: "campaigns",
    // A restaurant stamps nothing: its campaigns are the whole page.
    ...(has("loyalty")
      ? {
          tabs: {
            activeId: tab,
            onChange: (id) =>
              navigation.replace({ view: "campaigns", tab: id as CampaignTab }),
            items: [
              { id: "campaigns", label: "Kampanyalar" },
              { id: "stamps", label: "Damga kartları" },
              { id: "holders", label: "Damgası olanlar" },
            ],
          },
        }
      : {}),
  };
  switch (tab) {
    case "campaigns":
      return <Campaigns frame={frame} />;
    case "stamps":
      return <ListPage {...frame} panel={<StampRules />} />;
    case "holders":
      return <Holders frame={frame} />;
  }
};

/** Bir kampanya: what it gives, where and when, and what it sold. */
const CampaignPage: FC<{ readonly id: string }> = ({ id }) => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const openAgain = useShellNavigate<Route>();
  const { isBusy, run } = useRun();
  const [dialog, setDialog] = useState<Section | "remove" | null>(null);
  const load = useLoad(async () => {
    const campaign = await call<Campaign>("pricing.promotion:get", id);
    const named = (
      channel: string,
      ids: readonly string[]
    ): Promise<readonly string[]> =>
      Promise.all(
        ids.map(
          async (each) =>
            (await call<{ name: string }>(`${channel}:get`, each)).name
        )
      );
    const [result, products, menus, groups] = await Promise.all([
      call<CampaignResult>("pricing.result", { campaign: id }),
      named("catalog.product", campaign.products),
      named("catalog.menu", campaign.menus),
      named("catalog.group", campaign.groups),
    ]);
    return { campaign, result, scope: [...groups, ...products, ...menus] };
  }, [id]);
  const back = {
    label: "Kampanyalar",
    onClick: () => navigation.navigate({ view: "campaigns" }),
  };
  if (load.data === null)
    return (
      <RecordPage
        testId="campaign"
        title="Kampanya"
        back={back}
        isLoading={load.isLoading}
        error={load.error}
        onRetry={load.reload}
        tabs={[]}
      />
    );
  const { campaign, result, scope } = load.data;
  const { active, version } = campaign;
  const close = (): void => setDialog(null);
  const edit = (section: Section): ReactElement => (
    <WriteButton
      type="button"
      size={UISize.SMALL}
      variant={UIVariant.GHOST}
      aria-label={`Düzenle: ${SECTIONS[section].title}`}
      onClick={() => setDialog(section)}
    >
      Düzenle
    </WriteButton>
  );
  const toggle = async (): Promise<void> => {
    await run(
      "pricing.promotion:save",
      { id, version, active: !active },
      {
        done: active ? "Kampanya kapatıldı." : "Kampanya açıldı.",
        onUndone: load.reload,
      }
    );
    load.reload();
  };
  return (
    <>
      <RecordPage
        testId="campaign"
        title={campaign.name}
        status={{
          label: labelIn(CAMPAIGN_STATUSES, campaign.status),
          tone: toneOf(campaign.status),
        }}
        meta={campaign.summary}
        back={back}
        nextStep={{
          label: active ? "Kampanyayı kapat" : "Kampanyayı aç",
          isWrite: true,
          isLoading: isBusy,
          onClick: toggle,
        }}
        secondaryActions={[
          {
            id: "remove",
            label: "Sil",
            isWrite: true,
            isDanger: true,
            onSelect: () => setDialog("remove"),
          },
        ]}
        tabs={[
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content: (
              <>
                {!active && (
                  <Alert tone="info" title="Kampanya kapalı">
                    Hangi gün ve saatlerde geçerli olacağını yazıp kampanyayı
                    açın.
                  </Alert>
                )}
                <ContentCard title="Sonuç">
                  <FormGrid>
                    <Fact
                      label="Sipariş sayısı"
                      value={String(result.orders)}
                    />
                    <Fact label="Satılan adet" value={qtyText(result.qty)} />
                    <Fact label="Ciro" value={moneyText(result.turnover)} />
                    <Fact
                      label="Verilen indirim"
                      value={moneyText(result.discount)}
                    />
                  </FormGrid>
                </ContentCard>
                <ContentCard
                  title={SECTIONS.offer.title}
                  actions={edit("offer")}
                >
                  <FormGrid>
                    <Fact
                      label="Tür"
                      value={labelIn(CAMPAIGN_KINDS, campaign.kind)}
                    />
                    <Fact label="İndirim" value={campaign.summary} />
                  </FormGrid>
                </ContentCard>
                <ContentCard
                  title={SECTIONS.scope.title}
                  actions={edit("scope")}
                >
                  <FormGrid>
                    <Fact
                      span={12}
                      label="Ürünler ve gruplar"
                      value={
                        scope.length === 0
                          ? "Alkollü içecek dışında hepsi"
                          : scope.join(", ")
                      }
                    />
                  </FormGrid>
                </ContentCard>
                <ContentCard title={SECTIONS.when.title} actions={edit("when")}>
                  <FormGrid>
                    <Fact
                      label="Günler"
                      value={labelIn(CAMPAIGN_DAYS, campaign.days)}
                    />
                    <Fact label="Saatler" value={hoursText(campaign)} />
                    <Fact label="Tarihler" value={datesText(campaign)} />
                  </FormGrid>
                </ContentCard>
              </>
            ),
          },
        ]}
      />
      {dialog !== null && dialog !== "remove" && (
        <ProgramRecordDialog
          record="campaign"
          title={SECTIONS[dialog].title}
          row={campaign}
          fields={SECTIONS[dialog].fields}
          onClose={close}
          onSaved={() => {
            close();
            load.reload();
          }}
        />
      )}
      <ConfirmDialog
        isOpen={dialog === "remove"}
        variant="destructive"
        title={`${campaign.name} silinsin mi?`}
        description="Yapılan satışlardaki indirimler değişmez."
        confirmLabel="Kampanyayı sil"
        onClose={close}
        onConfirm={async () => {
          const gone = await run(
            "pricing.promotion:remove",
            { id, version },
            {
              done: "Kampanya silindi.",
              onUndone: () => openAgain({ view: "campaign", id }),
            }
          );
          close();
          if (gone !== undefined) navigation.replace({ view: "campaigns" });
        }}
      />
    </>
  );
};

export { CampaignPage, CampaignsPage };
