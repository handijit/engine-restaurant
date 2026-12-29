import type { DataContext } from "@handijitcom/data/sqlite";
import { workText } from "@handijitcom/engine-kit/sqlite";

/** What was sold or bought, in one line ("Kebap, Ayran, Künefe +1"), of each of a page's records. */
type Work = (ids: readonly string[]) => (id: string) => string;

/** `?1` is the page's ids. They lead the join, so each record's lines are found by its id. */
const PAGE = "json_each(?1) page CROSS JOIN";
const namesOf = (lines: string): string =>
  `SELECT id, json_group_array(name) AS names FROM (${lines}) GROUP BY id`;
const SQL = {
  // The dishes that were not called off, or what was given back of them; a fee is no dish.
  order: namesOf(
    `SELECT l.order_id AS id, l.name AS name FROM ${PAGE} restaurant_order_line l
      WHERE l.order_id = page.value AND l.deleted_at IS NULL AND l.product_id IS NOT NULL
        AND l.menu_line_id IS NULL
        AND (l.void_of_id IS NULL OR NOT EXISTS (SELECT 1 FROM restaurant_order_line s
          WHERE s.id = l.void_of_id AND s.order_id = l.order_id))
        AND l.qty + COALESCE((SELECT SUM(v.qty) FROM restaurant_order_line v
          WHERE v.void_of_id = l.id AND v.order_id = l.order_id AND v.deleted_at IS NULL), 0) <> 0
      ORDER BY l.sort, l.id`
  ),
  goods: namesOf(
    `SELECT l.goods_id AS id, p.name AS name FROM ${PAGE} restaurant_goods_line l
      JOIN product_product p ON p.id = l.material_id WHERE l.goods_id = page.value ORDER BY l.sort, l.id`
  ),
  purchase: namesOf(
    `SELECT l.document_id AS id, l.description AS name FROM ${PAGE} commercialdocument_line l
      WHERE l.document_id = page.value AND l.deleted_at IS NULL ORDER BY l.position`
  ),
} as const;

const createWork =
  ({ db }: Pick<DataContext, "db">, of: keyof typeof SQL): Work =>
  (ids) => {
    const said = new Map(
      (
        db.prepare(SQL[of]).all(JSON.stringify(ids)) as {
          id: string;
          names: string;
        }[]
      ).map(({ id, names }) => [id, workText(names)])
    );
    return (id) => said.get(id) ?? "";
  };

export { createWork };
