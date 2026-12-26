import { useReadOnly } from "@handijitcom/app-kit/react";
import { uniqueKey } from "@handijitcom/data";
import type { GridProduct, SalesGrid } from "@handijitcom/engine-restaurant";
import {
  Button,
  ChipGroup,
  EmptyState,
  SearchField,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { KeyboardEvent, ReactElement } from "react";
import { useState } from "react";

import { moneyText } from "../kit";
import { usePending } from "./use-pending";

/** The chip before the groups: what is marked "Sık satılan". */
const PINNED = "pinned";

/** The products as buttons: a group at a time, or what is searched for in all of them. */
const ProductGrid = ({
  count,
  grid,
  onClearCount,
  onCode,
  onProduct,
}: {
  /** How many of the next product were typed; null: one. */
  readonly count: number | null;
  readonly onClearCount: () => void;
  /** What was typed and sent with Enter, when it is no product's name: a barcode. */
  readonly onCode: (code: string) => void;
  readonly grid: SalesGrid;
  readonly onProduct: (product: GridProduct) => Promise<void>;
}): ReactElement => {
  const isReadOnly = useReadOnly() !== null;
  const { follow, pendingOf } = usePending();
  const choose = (product: GridProduct): Promise<void> =>
    follow(product.id, 1, () => onProduct(product));
  const { groups, products } = grid;
  const hasPinned = products.some(({ pinned }) => pinned);
  const [chosen, setChosen] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const group = chosen ?? (hasPinned ? PINNED : groups[0]?.id);
  const wanted = uniqueKey(query);
  const shown = products.filter((product) =>
    wanted !== ""
      ? uniqueKey(product.name).includes(wanted)
      : group === PINNED
        ? product.pinned
        : product.groupId === group
  );
  const onEnter = (event: KeyboardEvent): void => {
    if (event.key !== "Enter" || wanted === "") return;
    event.preventDefault();
    const [only, another] = shown;
    // Several are still meant: the list stays as it is.
    if (another !== undefined || only?.isSoldOut === true) return;
    setQuery("");
    if (only === undefined) onCode(query.trim());
    else void choose(only);
  };
  return (
    <div className="restaurant-products">
      <div className="restaurant-products__find">
        <div onKeyDown={onEnter}>
          <SearchField
            label="Ürün ara"
            placeholder="Ürün ara"
            query={query}
            debounceMs={0}
            onQueryChange={setQuery}
          />
        </div>
        <span role="status">
          {count === null ? "" : `Sıradaki üründen ${String(count)} adet`}
        </span>
        {count !== null && (
          <Button
            type="button"
            size={UISize.SMALL}
            variant={UIVariant.SECONDARY}
            onClick={onClearCount}
          >
            Vazgeç
          </Button>
        )}
      </div>
      <ChipGroup
        label="Ürün grubu"
        isScrollable
        options={[
          ...(hasPinned ? [{ value: PINNED, label: "Sık satılanlar" }] : []),
          ...groups.map(({ id, name }) => ({ value: id, label: name })),
        ]}
        value={wanted === "" ? (group ?? null) : null}
        onChange={(value) => {
          setQuery("");
          if (value !== null) setChosen(value);
        }}
      />
      {shown.length === 0 ? (
        <EmptyState
          title={
            wanted === "" ? "Bu grupta ürün yok." : "Aranan ürün bulunamadı."
          }
        />
      ) : (
        <div className="restaurant-grid" role="group" aria-label="Ürünler">
          {shown.map((product) => (
            <button
              key={product.id}
              type="button"
              className="restaurant-product"
              disabled={product.isSoldOut || isReadOnly}
              data-adding={pendingOf(product.id) > 0}
              // eslint-disable-next-line handijit/no-dropped-press -- quick presses are all meant: the dish shows each at once and none is refused
              onClick={() => void choose(product)}
            >
              <span className="restaurant-product__name">{product.name}</span>
              <span className="restaurant-product__price">
                {product.isSoldOut ? "Tükendi" : moneyText(product.price)}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export { ProductGrid };
