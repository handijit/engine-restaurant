import {
  ProgramRecordDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  RecordPage,
  TableCard,
  useNavigation,
  useSection,
  WriteButton,
  useShellNavigate,
} from "@handijitcom/app-kit/react";
import { ALLERGENS } from "@handijitcom/engine-restaurant";
import {
  Alert,
  ConfirmDialog,
  DataTable,
  formatNumber,
  FormGrid,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import { moneyCell, numberCell } from "@handijitcom/ui/table-cells";
import type { FC, ReactElement } from "react";
import { useState } from "react";

import { Fact, labelIn, moneyText, useRun } from "../kit";
import { PRODUCT_EDITORS } from "../parts/product-form";
import { OtherDetails, SOLD_OTHER } from "../parts/vat";
import type { CardVat } from "../parts/vat";
import type { Route } from "../routes";
import { RecipeTab } from "../stock/recipe-tab";
import { readOnly, useCellWrite } from "../parts/cells";

type Portion = {
  readonly name: string;
  readonly price: number;
  readonly factor: number;
};
type Choice = {
  readonly part: string;
  readonly product: string;
  readonly extra: number;
};
type Product = {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly group_name: string;
  readonly price: number;
  readonly vat: CardVat;
  readonly station_name: string | null;
  readonly short_name: string | null;
  readonly kitchen_name: string | null;
  readonly barcode: string | null;
  readonly allergens: readonly { readonly allergen: string }[];
  readonly is_alcohol: boolean;
  readonly pinned: boolean;
  readonly sort: number;
  readonly active: boolean;
  readonly sold_out: boolean;
  readonly portions: readonly Portion[];
  readonly option_groups: readonly string[];
  readonly choices: readonly Choice[];
};

/** The card's parts, each edited in a dialog of its own. */
const PRODUCT_SECTIONS = {
  card: {
    title: "Ürün bilgileri",
    fields: ["name", "group", "has_portions", "price", "portions", "barcode"],
  },
  sale: {
    title: "Mutfak ve satış ekranı",
    fields: ["station", "kitchen_name", "short_name", "sort", "pinned"],
  },
  options: {
    title: "Seçenekler ve içerik",
    fields: ["option_groups", "allergens", "is_alcohol"],
  },
  other: SOLD_OTHER,
} as const;
const MENU_SECTIONS = {
  card: {
    title: "Menü bilgileri",
    fields: ["name", "group", "price", "choices"],
  },
  sale: { title: "Satış ekranı", fields: ["short_name", "sort", "pinned"] },
  other: SOLD_OTHER,
} as const;
type Section = keyof typeof PRODUCT_SECTIONS;

const EditButton = ({
  title,
  onClick,
}: {
  readonly title: string;
  readonly onClick: () => void;
}): ReactElement => (
  <WriteButton
    type="button"
    size={UISize.SMALL}
    variant={UIVariant.GHOST}
    aria-label={`Düzenle: ${title}`}
    onClick={onClick}
  >
    Düzenle
  </WriteButton>
);

const Portions = ({
  onSave,
  rows,
}: {
  readonly rows: readonly Portion[];
  readonly onSave: (portions: readonly Portion[]) => Promise<string | null>;
}): ReactElement => (
  <TableCard title="Porsiyonlar">
    <DataTable<Portion>
      label="Porsiyonlar"
      rows={[...rows]}
      getRowKey={({ name }) => name}
      columns={readOnly("page", [
        {
          key: "name",
          isWrapped: true,
          label: "Porsiyon",
          isAlwaysVisible: true,
          render: ({ name }) => name,
        },
        {
          key: "factor",
          label: "Malzeme katı",
          isNumeric: true,
          render: ({ factor }) => formatNumber(factor / 10_000, 4),
          edit: numberCell({
            scaleDigits: 4,
            min: 1,
            max: 1_000_000,
            value: ({ factor }) => factor,
            onSave: (row, factor) =>
              factor === null
                ? Promise.resolve("Malzeme katını yazın.")
                : onSave(
                    rows.map((one) => (one === row ? { ...one, factor } : one))
                  ),
          }),
        },
        {
          key: "price",
          label: "Fiyat (KDV dahil)",
          isMoney: true,
          isAlwaysVisible: true,
          render: ({ price }) => moneyText(price),
          edit: moneyCell({
            minorDigits: 2,
            currency: "TL",
            min: 0,
            value: ({ price }) => price,
            onSave: (row, price) =>
              price === null
                ? Promise.resolve("Fiyatı yazın.")
                : onSave(
                    rows.map((one) => (one === row ? { ...one, price } : one))
                  ),
          }),
        },
      ])}
    />
  </TableCard>
);

const Choices = ({
  onSave,
  rows,
  names,
}: {
  readonly onSave: (choices: readonly Choice[]) => Promise<string | null>;
  readonly rows: readonly Choice[];
  readonly names: ReadonlyMap<string, string>;
}): ReactElement => (
  <TableCard title="İçindekiler">
    <DataTable<Choice>
      label="İçindekiler"
      rows={[...rows]}
      getRowKey={({ part, product }) => `${part}|${product}`}
      columns={readOnly("page", [
        {
          key: "part",
          label: "Bölüm",
          isAlwaysVisible: true,
          render: ({ part }) => part,
        },
        {
          key: "product",
          isWrapped: true,
          label: "Ürün",
          isAlwaysVisible: true,
          render: ({ product }) => names.get(product) ?? "–",
        },
        {
          key: "extra",
          label: "Fark",
          isMoney: true,
          render: ({ extra }) => (extra === 0 ? "–" : moneyText(extra)),
          edit: moneyCell({
            minorDigits: 2,
            currency: "TL",
            min: 0,
            value: ({ extra }) => extra,
            onSave: (row, extra) =>
              onSave(
                rows.map((one) =>
                  one === row ? { ...one, extra: extra ?? 0 } : one
                )
              ),
          }),
        },
      ])}
    />
  </TableCard>
);

/** A product, or a menu: what it costs, where it is made and how it stands on the sales screen. */
const ProductPage: FC<{
  readonly id: string;
  readonly isMenu?: boolean;
  readonly tab?: "recipe" | "summary";
}> = ({ id, isMenu = false, tab = "summary" }) => {
  const navigation = useNavigation<Route>();
  const openAgain = useShellNavigate<Route>();
  const { call } = useEngine();
  const { isBusy, run } = useRun();
  const write = useCellWrite();
  const [current, setCurrent] = useSection<string>(tab);
  const [dialog, setDialog] = useState<Section | "close" | "remove" | null>(
    null
  );
  const record = isMenu ? "menu" : "product";
  const channel = `catalog.${record}`;
  const what = isMenu ? "Menü" : "Ürün";
  const list: Route = { view: "menu", tab: isMenu ? "menus" : "products" };
  const load = useLoad(async () => {
    const product = await call<Product>(`${channel}:get`, id);
    const named = async (
      of: string,
      ids: readonly string[]
    ): Promise<readonly (readonly [string, string])[]> =>
      Promise.all(
        [...new Set(ids)].map(async (each) => {
          const { name } = await call<{ name: string }>(`${of}:get`, each);
          return [each, name] as const;
        })
      );
    return {
      product,
      names: new Map([
        ...(await named("catalog.option-group", product.option_groups)),
        ...(await named(
          "catalog.product",
          product.choices.map((choice) => choice.product)
        )),
      ]),
    };
  }, [id, channel]);
  const back = { label: "Menü", onClick: () => navigation.navigate(list) };
  const { data } = load;
  if (data === null)
    return (
      <RecordPage
        title={what}
        back={back}
        isLoading={load.isLoading}
        error={load.error}
        onRetry={load.reload}
        tabs={[{ id: "summary", label: "Özet", content: null }]}
      />
    );
  const { names, product } = data;
  const sections = isMenu ? MENU_SECTIONS : PRODUCT_SECTIONS;
  const close = (): void => setDialog(null);
  const edit = (section: Section): ReactElement => (
    <EditButton
      title={PRODUCT_SECTIONS[section].title}
      onClick={() => setDialog(section)}
    />
  );
  const saveRows = (
    rows: Partial<Pick<Product, "choices" | "portions">>
  ): Promise<string | null> =>
    write(
      `${channel}:save`,
      { id, version: product.version, ...rows },
      load.reload
    );
  const setActive = async (active: boolean): Promise<void> => {
    await run(
      `${channel}:save`,
      { id, version: product.version, active },
      {
        done: `${what} satışa ${active ? "açıldı" : "kapatıldı"}.`,
        onUndone: load.reload,
      }
    );
    close();
    load.reload();
  };
  const setSoldOut = async (soldOut: boolean): Promise<void> => {
    await run(
      "catalog.sold-out.set",
      { product: id, soldOut },
      {
        done: soldOut
          ? `${product.name} bugün için tükendi.`
          : `${product.name} yeniden satışta.`,
        onUndone: load.reload,
      }
    );
    load.reload();
  };
  const section =
    dialog === null || dialog === "close" || dialog === "remove"
      ? undefined
      : (sections as typeof PRODUCT_SECTIONS)[dialog];
  return (
    <>
      <RecordPage
        testId="product"
        title={product.name}
        status={
          !product.active
            ? { label: "Satışa kapalı", tone: "neutral" }
            : product.sold_out
              ? { label: "Tükendi", tone: "danger" }
              : { label: "Satışta", tone: "success" }
        }
        meta={`${product.group_name} · ${moneyText(product.price)}`}
        back={back}
        {...(product.active
          ? {
              nextStep: {
                label: product.sold_out ? "Yeniden satışa aç" : "Tükendi",
                isWrite: true,
                isLoading: isBusy,
                onClick: () => setSoldOut(!product.sold_out),
              },
            }
          : {
              nextStep: {
                label: "Satışa aç",
                isWrite: true,
                isLoading: isBusy,
                onClick: () => setActive(true),
              },
            })}
        secondaryActions={[
          ...(product.active
            ? [
                {
                  id: "close",
                  label: "Satışa kapat",
                  isWrite: true,
                  onSelect: () => setDialog("close"),
                },
              ]
            : []),
          {
            id: "remove",
            label: "Sil",
            isDanger: true,
            isWrite: true,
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
                {(product.price === 0 ||
                  product.portions.some(({ price }) => price === 0)) && (
                  <Alert tone="warning" variant="inline">
                    {`Fiyatı 0 TL${product.price === 0 ? "" : " olan porsiyonu var"}; ücretsiz satılır. Yanlışsa fiyatı düzeltin.`}
                  </Alert>
                )}
                <ContentCard title={sections.card.title} actions={edit("card")}>
                  <FormGrid>
                    <Fact label="Ad" value={product.name} />
                    <Fact label="Grup" value={product.group_name} />
                    <Fact
                      label="Fiyat (KDV dahil)"
                      value={moneyText(product.price)}
                    />
                    {!isMenu && <Fact label="Barkod" value={product.barcode} />}
                  </FormGrid>
                  <OtherDetails
                    vat={product.vat}
                    onEdit={() => setDialog("other")}
                  />
                </ContentCard>
                {product.portions.length > 0 && (
                  <Portions
                    rows={product.portions}
                    onSave={(portions) => saveRows({ portions })}
                  />
                )}
                {isMenu && (
                  <Choices
                    rows={product.choices}
                    names={names}
                    onSave={(choices) => saveRows({ choices })}
                  />
                )}
                <ContentCard title={sections.sale.title} actions={edit("sale")}>
                  <FormGrid>
                    {!isMenu && (
                      <>
                        <Fact
                          label="Hazırlandığı yer"
                          value={product.station_name}
                        />
                        <Fact
                          label="Mutfak adı"
                          value={product.kitchen_name ?? product.name}
                        />
                      </>
                    )}
                    <Fact
                      label="Kısa ad"
                      value={product.short_name ?? product.name}
                    />
                    <Fact label="Sıra" value={String(product.sort)} />
                    <Fact
                      label="Öne alınmış"
                      value={product.pinned ? "Evet" : "Hayır"}
                    />
                  </FormGrid>
                </ContentCard>
                {!isMenu && (
                  <ContentCard
                    title={PRODUCT_SECTIONS.options.title}
                    actions={edit("options")}
                  >
                    <FormGrid>
                      <Fact
                        span={12}
                        label="Seçenek grupları"
                        value={product.option_groups
                          .map((group) => names.get(group))
                          .join(", ")}
                      />
                      <Fact
                        span={12}
                        label="Alerjenler"
                        value={product.allergens
                          .map(({ allergen }) => labelIn(ALLERGENS, allergen))
                          .join(", ")}
                      />
                      <Fact
                        label="Alkollü içecek"
                        value={product.is_alcohol ? "Evet" : "Hayır"}
                      />
                    </FormGrid>
                  </ContentCard>
                )}
              </>
            ),
          },
          ...(isMenu
            ? []
            : [
                {
                  id: "recipe",
                  label: "Reçete",
                  frame: "cards" as const,
                  content: <RecipeTab product={id} />,
                },
              ]),
        ]}
      />
      {section !== undefined && (
        <ProgramRecordDialog
          record={record}
          title={section.title}
          row={product}
          fields={section.fields}
          renderField={PRODUCT_EDITORS}
          spans={{ allergens: 12 }}
          onClose={close}
          onSaved={() => {
            close();
            load.reload();
          }}
        />
      )}
      <ConfirmDialog
        isOpen={dialog === "close"}
        variant="neutral"
        title={`${product.name} satışa kapatılsın mı?`}
        description="Satış ekranında görünmez, geçmiş satışları kalır. İstediğinizde yeniden açabilirsiniz."
        confirmLabel="Satışa kapat"
        onClose={close}
        onConfirm={() => setActive(false)}
      />
      <ConfirmDialog
        isOpen={dialog === "remove"}
        variant="destructive"
        title={`${product.name} silinsin mi?`}
        description="Geçmiş satışları ve raporları değişmez."
        confirmLabel={isMenu ? "Menüyü sil" : "Ürünü sil"}
        onClose={close}
        onConfirm={async () => {
          const gone = await run(
            `${channel}:remove`,
            { id, version: product.version },
            {
              done: `${product.name} silindi.`,
              onUndone: () => openAgain({ view: "product", id, isMenu }),
            }
          );
          close();
          if (gone !== undefined) navigation.replace(list);
        }}
      />
    </>
  );
};

export { ProductPage };
