import { ListCount, useMoreList } from "@handijitcom/app-kit/program-react";
import {
  PatternState,
  TableCard,
  useNavigation,
} from "@handijitcom/app-kit/react";
import type { RecipeRowView } from "@handijitcom/engine-restaurant";
import { DataTable, Input, SegmentedControl } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { moneyText } from "../kit";
import type { Route } from "../routes";
import { useSettled } from "../use-settled";
import { RatioBadge } from "./recipe-tab";
import { readOnly } from "../parts/cells";

type Show = "all" | "known" | "missing";
type Sort = "name" | "ratio";

/** Reçeteler: what each dish costs beside its price, and which are not written yet. */
const RecipesPanel = (): ReactElement => {
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [sort, setSort] = useState<Sort>("name");
  const settled = useSettled(search.trim());
  const load = useMoreList<RecipeRowView>("recipes.list", {
    search: settled,
    show,
    sort,
  });
  return (
    <PatternState
      isLoading={load.data === null}
      error={load.error}
      onRetry={load.reload}
    >
      <TableCard
        title="Reçeteler ve maliyet"
        toolbar={
          <div className="restaurant-actions">
            <SegmentedControl<Show>
              label="Hangi ürünler"
              options={[
                { value: "all", label: "Tümü" },
                { value: "missing", label: "Reçetesi yok" },
                { value: "known", label: "Reçetesi var" },
              ]}
              value={show}
              onChange={setShow}
            />
            <SegmentedControl<Sort>
              label="Sıralama"
              options={[
                { value: "name", label: "Ada göre" },
                { value: "ratio", label: "En pahalıya mal olan" },
              ]}
              value={sort}
              onChange={setSort}
            />
            <Input
              aria-label="Ürün ara"
              placeholder="Ürün adı ara"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <span>
              <ListCount list={load} />
            </span>
          </div>
        }
      >
        <DataTable<RecipeRowView>
          label="Reçeteler"
          rows={[...(load.data?.rows ?? [])]}
          getRowKey={({ id }) => id}
          emptyMessage="Burada ürün yok."
          onRowActivate={({ id }) =>
            navigation.navigate({ view: "product", id, tab: "recipe" })
          }
          columns={readOnly("computed", [
            {
              key: "name",
              isWrapped: true,
              label: "Ürün",
              isAlwaysVisible: true,
              render: ({ name }) => name,
            },
            {
              key: "group",
              isWrapped: true,
              label: "Grup",
              render: ({ group }) => group,
            },
            {
              key: "price",
              label: "Fiyat (KDV dahil)",
              isMoney: true,
              render: ({ price }) => moneyText(price),
            },
            {
              key: "cost",
              label: "Malzeme maliyeti",
              isMoney: true,
              isAlwaysVisible: true,
              render: ({ cost }) => (cost === null ? "–" : moneyText(cost)),
            },
            {
              key: "ratio",
              label: "Fiyata oranı",
              isAlwaysVisible: true,
              render: ({ ratio }) => <RatioBadge ratio={ratio} />,
            },
          ])}
        />
      </TableCard>
    </PatternState>
  );
};

export { RecipesPanel };
