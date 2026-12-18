import { quoted } from "./rule";
import type { Item, RenderRule } from "./rule";

const MONEY_TITLE =
  /\b(?:revenue|sales|amount|price|cost|costs|spend|spent|margin|profit|budget|paid|payment|fee|fees|salary|income|expense|expenses|refund|discount)\b/i;
const COUNT_TITLE =
  /\b(?:orders|items|units|count|quantity|qty|number|customers|reviews|requests|rate|percent|share|ratio)\b|%|#/i;
const CURRENCY_MARK = /[$€£¥₹₩₪₫]|\([A-Z]{3}\)/;
const EMPTY_CELL = /^<[a-z]+>$/;
const BARE_NUMBER = /^[−-]?\d{1,3}(?:,\d{3})*(?:\.\d+)?$|^[−-]?\d+(?:\.\d+)?$/;

// `textOf` names an empty cell by its tag.
function bareMoneyColumns(table: Item<"metabaseTables">): string[] {
  return table.columnTexts.flatMap(({ title, cells }) => {
    const filled = cells.map((cell) => cell.trim()).filter((cell) => !EMPTY_CELL.test(cell));
    const money = MONEY_TITLE.test(title) && !COUNT_TITLE.test(title) && !CURRENCY_MARK.test(title);
    const bare = filled.length > 0 && filled.every((cell) => BARE_NUMBER.test(cell));
    return money && bare ? [`${quoted(title)} (${quoted(filled[0])})`] : [];
  });
}

export const bareMoney: RenderRule<"bare-money"> = {
  name: "bare-money",
  fix: 'format a column of money as money: `column_settings: moneyColumns(["net_amount"], "USD")` from `src/kit/charts.ts`, beside its `"table.columns"`, puts the symbol in every cell',
  check: ({ metabaseTables }) =>
    metabaseTables.flatMap((table) => {
      const columns = bareMoneyColumns(table);
      return columns.length > 0
        ? [
            `Metabase's table ${quoted(table.label)} shows money as bare numbers: ${columns.join(", ")}.`,
          ]
        : [];
    }),
};
