import { APCA_TEXT_MIN, apcaContrast, contrast } from "../../src/kit/tokens";
import type { Tokens } from "../../src/kit/tokens";
import type { PageHelpers } from "./page";
import { quoted } from "./rule";
import type { Item, RenderRule } from "./rule";

// WCAG 2's floors: 4.5:1 for text, 3:1 for large text.
const TEXT_CONTRAST_MIN = 4.5;
const LARGE_TEXT_CONTRAST_MIN = 3;

// Runs in the page: the app's own text on the fill it reads against, both composited, and whether
// its size makes it large text.
export function textPairFacts(page: PageHelpers) {
  const LARGE_PX = 24;
  const LARGE_BOLD_PX = 18.66;
  const BOLD = 600;
  const SKIPPED = "svg, option, textarea, input, [disabled], [aria-disabled='true']";
  const textPairs = [...document.querySelectorAll("#root *")].flatMap((el) => {
    if (!page.hasOwnText(el) || el.closest(SKIPPED) !== null || !page.isOwn(el)) {
      return [];
    }
    const style = getComputedStyle(el);
    const ink = page.channelsOf(style.color);
    const under = page.groundOf(el);
    if (ink === null || under === null) {
      return [];
    }
    const size = Number.parseFloat(style.fontSize);
    const large = size >= LARGE_PX || (size >= LARGE_BOLD_PX && Number(style.fontWeight) >= BOLD);
    return [
      {
        label: page.labelOf(el),
        color: page.hexOf(page.composite(ink, under, page.opacityOf(el))),
        background: page.hexOf(under),
        large,
      },
    ];
  });
  return { textPairs };
}

type TextPair = Item<"textPairs">;

function contrastFloor(pair: TextPair): number {
  return pair.large ? LARGE_TEXT_CONTRAST_MIN : TEXT_CONTRAST_MIN;
}

// Text in `color` on `background`, both `#rrggbb`.
export interface ColorPair {
  color: string;
  background: string;
}

// The look's labels on the brand's fills. The brand fills them exactly, under whichever label
// reads best, so that label may fall under APCA's floor; WCAG 2's ratio still holds it.
export function brandPairs(tokens: Tokens): ColorPair[] {
  return [
    [tokens.onPrimary, tokens.primary],
    [tokens.onPrimary, tokens.primaryHover],
    [tokens.onAccent, tokens.accent],
    [tokens.onMark, tokens.mark],
  ].map(([color, background]) => ({
    color: color.toLowerCase(),
    background: background.toLowerCase(),
  }));
}

function isBrandPair(pair: ColorPair, brand: ColorPair[]): boolean {
  return brand.some(
    (own) =>
      own.color === pair.color.toLowerCase() && own.background === pair.background.toLowerCase(),
  );
}

// Why a text's color pair fails, or null when it reads.
function contrastShortfall(pair: TextPair, brand: ColorPair[]): string | null {
  const ratio = contrast(pair.color, pair.background);
  const floor = contrastFloor(pair);
  if (ratio < floor) {
    return `${Math.floor(ratio * 10) / 10}:1, under ${floor}:1`;
  }
  const lightness = apcaContrast(pair.color, pair.background);
  if (lightness < APCA_TEXT_MIN && !isBrandPair(pair, brand)) {
    return `${Math.round(ratio * 10) / 10}:1, but its lightness contrast is Lc ${Math.round(lightness)}, under Lc ${APCA_TEXT_MIN}`;
  }
  return null;
}

export const lowContrast: RenderRule<"low-contrast"> = {
  name: "low-contrast",
  fix: "a filled button's label takes `var(--app-on-primary)`; text on a tint takes the ink; muted text stays on the surface",
  check: ({ textPairs }, { brand }) => {
    const failing = textPairs.filter((pair) => contrastShortfall(pair, brand) !== null);
    const keyOf = (pair: TextPair) => `${pair.color} ${pair.background} ${contrastFloor(pair)}`;
    return [...new Set(failing.map(keyOf))].flatMap((key) => {
      const pairs = failing.filter((pair) => keyOf(pair) === key);
      const [first] = pairs;
      const shortfall = contrastShortfall(first, brand);
      const count = pairs.length > 1 ? ` (×${pairs.length})` : "";
      return shortfall === null
        ? []
        : [
            `${quoted(first.label)}${count} is ${first.color} on ${first.background}: ${shortfall}.`,
          ];
    });
  },
};
