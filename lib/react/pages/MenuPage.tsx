import {
  ProgramRecordDialog,
  useEngine,
  useLoad,
  useNumberSettings,
} from "@handijitcom/app-kit/program-react";
import {
  RulesPanel,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { today } from "@handijitcom/date";
import { OUTPUT, SETTING } from "@handijitcom/engine-restaurant";
import {
  Alert,
  formatPercent,
  StatusBadge,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { FC, ReactElement } from "react";
import { useState } from "react";

import { moneyText, useRun } from "../kit";
import { TabbedList } from "../parts/list";
import { SmallList } from "../parts/small-list";
import { OptionRecipesDialog } from "../stock/option-recipes";
import { RecipesPanel } from "../stock/recipes-panel";
import type { MenuTab, Route } from "../routes";

type Row = { readonly id: string; readonly version: number };
type Card = Row & {
  readonly name: string;
  readonly group_name: string;
  readonly price: number;
  readonly vat_rate: number;
  readonly station_name: string | null;
  readonly active: boolean;
  readonly sold_out: boolean;
};

const CARD_COLUMNS: readonly DataTableColumn<Card>[] = [
  {
    key: "name",
    label: "Ad",
    isAlwaysVisible: true,
    render: ({ name }) => name,
  },
  { key: "group", label: "Grup", render: ({ group_name }) => group_name },
  {
    key: "station",
    label: "Hazırlandığı yer",
    render: ({ station_name }) => station_name ?? "–",
  },
  {
    key: "vat",
    label: "KDV",
    isNumeric: true,
    render: ({ vat_rate }) => formatPercent(vat_rate / 100),
  },
  {
    key: "price",
    label: "Fiyat",
    isMoney: true,
    isAlwaysVisible: true,
    render: ({ price }) => moneyText(price),
  },
  {
    key: "status",
    label: "Durum",
    render: ({ active, sold_out }) => (
      <StatusBadge tone={!active ? "neutral" : sold_out ? "danger" : "success"}>
        {!active ? "Satışa kapalı" : sold_out ? "Tükendi" : "Satışta"}
      </StatusBadge>
    ),
  },
];

type OptionGroup = Row & {
  readonly name: string;
  readonly min_select: number;
  readonly max_select: number;
  readonly product_count: number;
};

const Options = (): ReactElement => {
  const [asked, setAsked] = useState<OptionGroup | null>(null);
  return (
    <>
      <SmallList<OptionGroup>
        record="option_group"
        channel="catalog.option-group"
        nameOf={({ name }) => name}
        label="Seçenekler"
        addLabel="Yeni seçenek grubu"
        emptyMessage="Henüz seçenek grubu yok. Boy, pişme derecesi, çıkarılacak ve eklenecek malzeme gibi soruları burada yazın."
        fields={["name", "sort", "min_select", "max_select", "options"]}
        columns={[
          {
            key: "name",
            label: "Ad",
            isAlwaysVisible: true,
            render: ({ name }) => name,
          },
          {
            key: "select",
            label: "Seçim",
            render: ({ max_select, min_select }) =>
              `${min_select === 0 ? "İsteğe bağlı" : `En az ${String(min_select)}`}, en çok ${String(max_select)}`,
          },
          {
            key: "products",
            label: "Ürün",
            isNumeric: true,
            render: ({ product_count }) => String(product_count),
          },
          {
            key: "materials",
            srLabel: "Malzemeleri",
            align: "end",
            isPrintHidden: true,
            render: (group) => (
              <WriteButton
                type="button"
                size={UISize.SMALL}
                variant={UIVariant.GHOST}
                aria-label={`Malzemeleri: ${group.name}`}
                onClick={(event) => {
                  // The row under it opens on a click.
                  event.stopPropagation();
                  setAsked(group);
                }}
              >
                Malzemeleri
              </WriteButton>
            ),
          },
        ]}
      />
      {asked !== null && (
        <OptionRecipesDialog group={asked} onClose={() => setAsked(null)} />
      )}
    </>
  );
};

const Groups = (): ReactElement => (
  <SmallList<
    Row & {
      readonly name: string;
      readonly visible: boolean;
      readonly product_count: number;
    }
  >
    record="product_group"
    channel="catalog.group"
    nameOf={({ name }) => name}
    label="Ürün grupları"
    addLabel="Yeni grup"
    emptyMessage="Henüz grup yok. Gruplar satış ekranının sekmeleridir: Çorbalar, Kebaplar, İçecekler."
    fields={["name", "station", "course", "sort", "visible"]}
    columns={[
      {
        key: "name",
        label: "Ad",
        isAlwaysVisible: true,
        render: ({ name }) => name,
      },
      {
        key: "products",
        label: "Ürün",
        isNumeric: true,
        render: ({ product_count }) => String(product_count),
      },
      {
        key: "visible",
        label: "Satış ekranında",
        render: ({ visible }) => (visible ? "Görünür" : "Gizli"),
      },
    ]}
  />
);

const Stations = (): ReactElement => (
  <SmallList<
    Row & { readonly name: string; readonly target_min: number | null }
  >
    record="station"
    channel="kitchen.station"
    nameOf={({ name }) => name}
    label="Hazırlık noktaları"
    addLabel="Yeni hazırlık noktası"
    emptyMessage="Henüz hazırlık noktası yok. Mutfak, Bar, Izgara gibi yerleri ekleyin; sipariş fişi oraya gider."
    fields={["name", "target_min"]}
    columns={[
      {
        key: "name",
        label: "Ad",
        isAlwaysVisible: true,
        render: ({ name }) => name,
      },
      {
        key: "target",
        label: "Hedef süre",
        render: ({ target_min }) =>
          target_min === null ? "–" : `${String(target_min)} dk`,
      },
    ]}
  />
);

const Notes = (): ReactElement => (
  <SmallList<
    Row & { readonly text: string; readonly group_name: string | null }
  >
    record="note_preset"
    channel="catalog.note"
    nameOf={({ text }) => text}
    label="Hazır notlar"
    addLabel="Yeni not"
    emptyMessage="Henüz hazır not yok. Az pişmiş, acısız, paket olsun gibi sık söylenenleri ekleyin."
    fields={["text", "group", "sort"]}
    columns={[
      {
        key: "text",
        label: "Not",
        isAlwaysVisible: true,
        render: ({ text }) => text,
      },
      {
        key: "group",
        label: "Hangi grupta",
        render: ({ group_name }) => group_name ?? "Bütün ürünler",
      },
    ]}
  />
);

const VAT_LIMITS = {
  kind: "percent",
  min: 0,
  max: 10_000,
  refusal: "0 ile 100 arasında yazın.",
} as const;

type Stored = { readonly value: boolean; readonly version: number | null };

const Rules = (): ReactElement => {
  const vat = useNumberSettings([
    {
      ...VAT_LIMITS,
      key: SETTING.vatFood,
      label: "Yiyecek ve içecek",
      hint: "KDV oranı boş bırakılan yeni ürüne yazılır.",
    },
    {
      ...VAT_LIMITS,
      key: SETTING.vatAlcohol,
      label: "Alkollü içecek",
      hint: "“Alkollü içecek” işaretli yeni ürüne yazılır.",
    },
  ]);
  const { call } = useEngine();
  const run = useRun();
  const checked = useLoad(
    () =>
      call<Readonly<Record<string, Stored>>>("core.settings.get", {
        keys: [SETTING.vatChecked],
      }),
    []
  );
  const state = checked.data?.[SETTING.vatChecked];
  return (
    <>
      {state?.value === false && (
        <Alert tone="warning" title="KDV oranlarını kontrol edin">
          <p>
            Aşağıdakiler öneridir: yeme içme hizmetinin ve alkollü içeceğin
            yürürlükteki oranları. Bar ve birahanede bütün satış alkollü
            içeceğin oranındadır. Emin değilseniz mali müşavirinize sorun. Oranı
            değiştirirseniz önce kaydedin; önceden eklenen ürünün oranı kendi
            kartından değişir.
          </p>
          <WriteButton
            type="button"
            size={UISize.SMALL}
            variant={UIVariant.SECONDARY}
            disabled={vat.isDirty}
            onClick={() => {
              void run(
                "core.settings.save",
                {
                  key: SETTING.vatChecked,
                  value: true,
                  ...(state.version === null ? {} : { version: state.version }),
                },
                { done: "KDV oranları onaylandı." }
              ).then(checked.reload);
            }}
          >
            Oranlar doğru
          </WriteButton>
        </Alert>
      )}
      <RulesPanel sections={[{ id: "vat", label: "KDV oranları", ...vat }]} />
    </>
  );
};

const PANELS = [
  {
    id: "recipes",
    label: "Reçeteler",
    content: <RecipesPanel key="recipes" />,
  },
  { id: "options", label: "Seçenekler", content: <Options key="options" /> },
  { id: "groups", label: "Gruplar", content: <Groups key="groups" /> },
  {
    id: "stations",
    label: "Hazırlık noktaları",
    content: <Stations key="stations" />,
  },
  { id: "notes", label: "Hazır notlar", content: <Notes key="notes" /> },
  { id: "rules", label: "Kurallar", content: <Rules key="rules" /> },
];

/** Menü: what is sold, how it is wanted and where it is made. */
const MenuPage: FC<{ readonly tab?: MenuTab }> = ({ tab = "products" }) => {
  const navigation = useNavigation<Route>();
  const { print } = useEngine();
  const [dialog, setDialog] = useState<"product" | "menu" | null>(null);
  const isMenus = tab === "menus";
  const open = (id: string, isMenu: boolean): void =>
    navigation.navigate({ view: "product", id, isMenu });
  const addProduct = {
    label: "Yeni ürün",
    onClick: () => setDialog("product"),
  };
  const addMenu = { label: "Yeni menü", onClick: () => setDialog("menu") };
  return (
    <>
      <TabbedList<Card>
        testId="menu"
        title="Menü"
        channel="catalog.product"
        noun="ürün"
        placeholder="Ürün adı ara"
        tab={tab}
        onTab={(id) => navigation.replace({ view: "menu", tab: id as MenuTab })}
        tabs={[
          {
            id: "products",
            label: "Ürünler",
            empty: {
              title: "Henüz ürün yok.",
              description:
                "Yemek ve içeceklerinizi ekleyin; satış ekranında gruplarıyla görünürler. Hazır listeniz varsa Ayarlar'dan içe aktarın.",
              action: addProduct,
            },
          },
          {
            id: "menus",
            label: "Menüler",
            channel: "catalog.menu",
            noun: "menü",
            placeholder: "Menü adı ara",
            empty: {
              title: "Henüz menü yok.",
              description:
                "Menü birkaç ürünün tek fiyatıdır: ana ürün, yan ürün, içecek.",
              action: addMenu,
            },
          },
        ]}
        panels={PANELS}
        moreActions={[
          {
            id: "prices",
            label: "Fiyat listesini yazdır",
            onSelect: () =>
              void print({ output: OUTPUT.priceList, record: today() }),
          },
        ]}
        primaryAction={isMenus ? addMenu : addProduct}
        columns={CARD_COLUMNS}
        onOpen={({ id }) => open(id, isMenus)}
      />
      {dialog === "product" && (
        <ProgramRecordDialog
          record="product"
          title="Yeni ürün"
          fields={[
            "name",
            "group",
            "has_portions",
            "price",
            "portions",
            "vat_rate",
            "station",
          ]}
          onClose={() => setDialog(null)}
          onSaved={({ id }) => open(id, false)}
        />
      )}
      {dialog === "menu" && (
        <ProgramRecordDialog
          record="menu"
          title="Yeni menü"
          fields={["name", "group", "price", "vat_rate", "choices"]}
          onClose={() => setDialog(null)}
          onSaved={({ id }) => open(id, true)}
        />
      )}
    </>
  );
};

export { MenuPage };
