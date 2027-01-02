import {
  ProgramRecordDialog,
  useEngine,
  useNumberSettings,
} from "@handijitcom/app-kit/program-react";
import {
  RulesPanel,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { today } from "@handijitcom/date";
import { OUTPUT, SETTING } from "@handijitcom/engine-restaurant";
import { StatusBadge, UISize, UIVariant } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { FC, ReactElement } from "react";
import { useState } from "react";

import { moneyText } from "../kit";
import { TabbedList } from "../parts/list";
import { RemovedDialog } from "../parts/removed-dialog";
import { SmallList } from "../parts/small-list";
import { OptionRecipesDialog } from "../stock/option-recipes";
import { RecipesPanel } from "../stock/recipes-panel";
import type { MenuTab, Route } from "../routes";

type Row = { readonly id: string; readonly version: number };
type Card = Row & {
  readonly name: string;
  readonly group_name: string;
  readonly price: number;
  readonly station_name: string | null;
  readonly active: boolean;
  readonly sold_out: boolean;
};

const CARD_COLUMNS: readonly DataTableColumn<Card>[] = [
  {
    key: "name",
    isWrapped: true,
    label: "Ad",
    isAlwaysVisible: true,
    render: ({ name }) => name,
  },
  {
    key: "group",
    isWrapped: true,
    label: "Grup",
    render: ({ group_name }) => group_name,
  },
  {
    key: "station",
    isWrapped: true,
    label: "Hazırlandığı yer",
    render: ({ station_name }) => station_name ?? "–",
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
    readOnly: "computed",
    label: "Durum",
    render: ({ active, price, sold_out }) => {
      const isFree = active && !sold_out && price === 0;
      return (
        <StatusBadge
          tone={
            !active
              ? "neutral"
              : sold_out
                ? "danger"
                : isFree
                  ? "warning"
                  : "success"
          }
        >
          {!active
            ? "Satışa kapalı"
            : sold_out
              ? "Tükendi"
              : isFree
                ? "Fiyatı 0 TL"
                : "Satışta"}
        </StatusBadge>
      );
    },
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
            isWrapped: true,
            label: "Ad",
            isAlwaysVisible: true,
            render: ({ name }) => name,
          },
          {
            key: "min_select",
            label: "En az",
            isNumeric: true,
            render: ({ min_select }) =>
              min_select === 0 ? "İsteğe bağlı" : String(min_select),
          },
          {
            key: "max_select",
            label: "En çok",
            isNumeric: true,
            render: ({ max_select }) => String(max_select),
          },
          {
            key: "products",
            readOnly: "computed",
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
    emptyMessage="Henüz grup yok. Gruplar satış ekranının sekmeleridir: Yiyecekler, Tatlılar, İçecekler."
    fields={["name", "station", "course", "sort", "visible"]}
    columns={[
      {
        key: "name",
        isWrapped: true,
        label: "Ad",
        isAlwaysVisible: true,
        render: ({ name }) => name,
      },
      {
        key: "products",
        readOnly: "computed",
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
        isWrapped: true,
        label: "Ad",
        isAlwaysVisible: true,
        render: ({ name }) => name,
      },
      {
        key: "target_min",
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

const Rules = (): ReactElement => {
  const vat = useNumberSettings([
    {
      ...VAT_LIMITS,
      key: SETTING.vatAlcohol,
      label: "Alkollü içecek",
      hint: "“Alkollü içecek” işaretli ürünlerin oranı.",
    },
    {
      ...VAT_LIMITS,
      key: SETTING.vatMaterials,
      label: "Malzeme alışı",
      hint: "Mal kabul ve tedarikçi siparişinde malzemelerin oranı.",
    },
  ]);
  return (
    <RulesPanel sections={[{ id: "vat", label: "KDV oranları", ...vat }]} />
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
  const [dialog, setDialog] = useState<"product" | "menu" | "removed" | null>(
    null
  );
  /** Counted up when a deleted card is back: the list is read again. */
  const [round, setRound] = useState(0);
  const isMenus = tab === "menus";
  const open = (id: string, isMenu: boolean): void => {
    // A dialog that saved is closed first: the list stays open in its tab.
    setDialog(null);
    navigation.navigate({ view: "product", id, isMenu });
  };
  const addProduct = {
    label: "Yeni ürün",
    onClick: () => setDialog("product"),
  };
  const addMenu = { label: "Yeni menü", onClick: () => setDialog("menu") };
  return (
    <>
      <TabbedList<Card>
        key={round}
        record="product"
        testId="menu"
        title="Menü"
        channel="catalog.product"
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
            record: "menu",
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
            id: "removed",
            label: "Silinen ürünler",
            onSelect: () => setDialog("removed"),
          },
          {
            id: "prices",
            label: "Fiyat listesini yazdır",
            onSelect: () =>
              print({ output: OUTPUT.priceList, record: today() }),
          },
        ]}
        primaryAction={isMenus ? addMenu : addProduct}
        columns={CARD_COLUMNS}
        onOpen={({ id }) => open(id, isMenus)}
      />
      {dialog === "removed" && (
        <RemovedDialog
          onClose={() => setDialog(null)}
          onRestored={() => setRound((value) => value + 1)}
        />
      )}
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
          fields={["name", "group", "price", "choices"]}
          onClose={() => setDialog(null)}
          onSaved={({ id }) => open(id, true)}
        />
      )}
    </>
  );
};

export { MenuPage };
