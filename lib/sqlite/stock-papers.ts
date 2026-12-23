import type { TemplateDefinition } from "@handijitcom/doc-template";
import {
  COUNT_STATUSES,
  OUTPUT,
  OUTPUT_NAMES,
  qtyText,
  smallText,
} from "@handijitcom/engine-restaurant";

import { whatToBuy } from "./modules/inventory";
import { createDishes } from "./modules/recipes";
import type { RestaurantWorld } from "./world";

/** Sayım: an open one is written on by hand, a finished one says what it found. */
const COUNT_SOURCE = `{{> letterhead}}
<h1 class="hd-title">Sayım</h1>
<p class="hd-muted">{{startedAt | datetime}} · {{status}} · {{count}} malzeme</p>
<table class="hd-table">
{{#if isOpen}}<thead><tr><th>Malzeme</th><th>Birim</th><th class="num">Sayılan</th></tr></thead>
<tbody>
{{#each lines as line}}<tr><td>{{line.name}}</td><td>{{line.unit}}</td><td class="num">{{#if line.counted}}{{line.counted}}{{else}}................{{/if}}</td></tr>
{{/each}}</tbody>{{else}}<thead><tr><th>Malzeme</th><th class="num">Kayıtlı</th><th class="num">Sayılan</th><th class="num">Fark</th><th class="num">Farkın değeri</th></tr></thead>
<tbody>
{{#each lines as line}}<tr><td>{{line.name}}</td><td class="num">{{line.expected}}</td><td class="num">{{line.counted}}</td><td class="num">{{line.difference}}</td><td class="num">{{line.value | amount}}</td></tr>
{{/each}}</tbody>{{/if}}
</table>
{{#if isOpen}}{{else}}<table class="hd-totals">
<tr><td>Eksik çıkan</td><td>{{short | money}}</td></tr>
<tr><td>Fazla çıkan</td><td>{{over | money}}</td></tr>
</table>{{/if}}`;

/** Reçete kartı: what the kitchen weighs, without what it costs. */
const RECIPE_SOURCE = `{{> letterhead}}
<h1 class="hd-title">{{name}}</h1>
{{#each recipes as recipe}}<p class="hd-muted">{{recipe.title}}</p>
<table class="hd-table">
<thead><tr><th>Malzeme</th><th class="num">Miktar</th><th class="num">Fire</th></tr></thead>
<tbody>
{{#each recipe.lines as line}}<tr><td>{{line.name}}</td><td class="num">{{line.qty}}</td><td class="num">{{line.waste}}</td></tr>
{{/each}}</tbody>
</table>
{{/each}}`;

const BUY_SOURCE = `{{> letterhead}}
<h1 class="hd-title">Alınacaklar</h1>
<p class="hd-muted">{{date | day}} · {{count}} malzeme</p>
<table class="hd-table">
<thead><tr><th>Malzeme</th><th>Son alınan yer</th><th class="num">Stok</th><th class="num">Kritik seviye</th><th class="num">Alınacak</th></tr></thead>
<tbody>
{{#each rows as row}}<tr><td>{{row.name}}</td><td>{{row.supplier}}</td><td class="num">{{row.stock}}</td><td class="num">{{row.critical}}</td><td class="num"><strong>{{row.suggested}}</strong></td></tr>
{{/each}}</tbody>
</table>`;

const onA4 = (
  output: string,
  source: string
): Readonly<Record<string, TemplateDefinition>> => ({
  A4: {
    key: `restaurant.${output}-a4`,
    name: OUTPUT_NAMES[output] as string,
    kind: "document",
    paper: "A4",
    source,
  },
});

/** The papers of the store room: a count, what is to be bought, and the kitchen's recipes. */
const registerStockPapers = (world: RestaurantWorld): void => {
  const { clock, counts, outputs } = world;
  const { dish } = createDishes(world);
  outputs.register({
    code: OUTPUT.countSheet,
    layouts: onA4(OUTPUT.countSheet, COUNT_SOURCE),
    data: (id, company) => {
      const { lines, ...count } = counts.detail(id);
      return {
        company,
        ...count,
        isOpen: count.status === "open",
        status: COUNT_STATUSES.find(({ value }) => value === count.status)
          ?.label,
        count: lines.length,
        short: Math.abs(count.short),
        lines: lines.map((line) => ({
          ...line,
          expected: qtyText(line.expected, line.unit),
          counted:
            line.counted === null ? null : qtyText(line.counted, line.unit),
          difference: qtyText(line.difference, line.unit),
        })),
      };
    },
  });
  outputs.register({
    code: OUTPUT.recipeCard,
    layouts: onA4(OUTPUT.recipeCard, RECIPE_SOURCE),
    title: (product) => `Reçete · ${dish(product).name}`,
    data: (product, company) => {
      const { name, portions, recipes, unit } = dish(product);
      return {
        company,
        name,
        recipes: recipes.map(({ lines, portionId, ...recipe }) => ({
          title: [
            portions.find(({ id }) => id === portionId)?.name,
            `Çıkan miktar: ${qtyText(recipe.yield, unit ?? "porsiyon")}`,
          ]
            .filter(Boolean)
            .join(" · "),
          lines: lines.map((line) => ({
            name: line.name,
            qty: smallText(line.qty, line.unit),
            waste: line.waste === 0 ? "" : `%${String(line.waste / 100)}`,
          })),
        })),
      };
    },
  });
  outputs.register({
    code: OUTPUT.toBuy,
    layouts: onA4(OUTPUT.toBuy, BUY_SOURCE),
    data: (_day, company) => {
      const rows = whatToBuy(world);
      return {
        company,
        date: clock.today(),
        count: rows.length,
        rows: rows.map((row) => ({
          name: row.name,
          supplier: row.supplier ?? "",
          stock: qtyText(row.stock, row.unit),
          critical: qtyText(row.critical, row.unit),
          suggested: qtyText(row.suggested, row.unit),
        })),
      };
    },
  });
};

export { registerStockPapers };
