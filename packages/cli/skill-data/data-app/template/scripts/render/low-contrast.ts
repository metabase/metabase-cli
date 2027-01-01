import { apcaContrast, contrast } from "../../src/kit/color";
import { APCA_TEXT_MIN, TEXT_CONTRAST } from "../../src/kit/tokens";
import type { Tokens } from "../../src/kit/tokens";
import type { PageHelpers } from "./page";
import { quoted } from "./rule";
import type { Item, RenderRule } from "./rule";

// WCAG 2's floor for large text; text's is the look's own.
const LARGE_TEXT_CONTRAST_MIN = 3;

export function textPairFacts(page: PageHelpers) {
  const LARGE_PX = 24;
  const LARGE_BOLD_PX = 18.66;
  // CSS bold: WCAG 2 lets 14pt text count as large only when it is bold, not semibold.
  const BOLD = 700;
  const SKIPPED = "svg, option, textarea, input, [disabled], [aria-disabled='true']";
  // Beside the app's root too: a toast or a banner the app mounts on the body.
  const textPairs = [...document.body.querySelectorAll("*")].flatMap((el) => {
    if (page.ownText(el).trim() === "" || el.closest(SKIPPED) !== null || !page.isOwn(el)) {
      return [];
    }
    const style = getComputedStyle(el);
    const ink = page.channelsOf(style.color);
    const under = page.groundOf(el);
    // Text drawn transparent, as a placeholder that holds a width, is meant to be unseen.
    if (ink === null || ink[3] === 0 || under === null) {
      return [];
    }
    const size = Number.parseFloat(style.fontSize);
    const large = size >= LARGE_PX || (size >= LARGE_BOLD_PX && Number(style.fontWeight) >= BOLD);
    return [
      {
        label: page.textOf(el),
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
  return pair.large ? LARGE_TEXT_CONTRAST_MIN : TEXT_CONTRAST;
}

export interface ColorPair {
  color: string;
  background: string;
}

// The look's label on each of its brand fills. A brand fills a shape unchanged, under the first of
// white, near-black and black that reads there, or else whichever of white and black has the higher
// ratio, so its label may fall under APCA's floor; WCAG 2's ratio still holds it.
export function brandPairs(tokens: Tokens): ColorPair[] {
  return [
    [tokens.onPrimary, tokens.primary],
    [tokens.onAccent, tokens.accent],
    [tokens.onMark, tokens.mark],
  ].map(([color, background]) => ({
    color: color.toLowerCase(),
    background: background.toLowerCase(),
  }));
}

function contrastShortfall(pair: TextPair, brand: ColorPair[]): string | null {
  const ratio = contrast(pair.color, pair.background);
  const floor = contrastFloor(pair);
  if (ratio < floor) {
    return `${Math.floor(ratio * 10) / 10}:1, under ${floor}:1`;
  }
  const lightness = apcaContrast(pair.color, pair.background);
  const isBrand = brand.some(
    (own) => own.color === pair.color && own.background === pair.background,
  );
  if (lightness < APCA_TEXT_MIN && !isBrand) {
    return `${Math.round(ratio * 10) / 10}:1, but its lightness contrast is Lc ${Math.round(lightness)}, under Lc ${APCA_TEXT_MIN}`;
  }
  return null;
}

export const lowContrast: RenderRule<"low-contrast"> = {
  name: "low-contrast",
  fix: "a filled button's label takes `text-primary-foreground`; text on a tint takes `text-ink`; muted text (`text-ink-secondary`) stays on the surface",
  check: ({ textPairs }, { brand }) => {
    const failing = textPairs.flatMap((pair) => {
      const shortfall = contrastShortfall(pair, brand);
      const what = `${pair.color} on ${pair.background}: ${shortfall}`;
      return shortfall === null ? [] : [{ label: pair.label, what }];
    });
    return [...new Set(failing.map(({ what }) => what))].map((what) => {
      const same = failing.filter((found) => found.what === what);
      const count = same.length > 1 ? ` (×${same.length})` : "";
      return `${quoted(same[0].label)}${count} is ${what}.`;
    });
  },
};
