import type { CSSProperties } from "react";

import { look } from "../look";
import { along, contrast, shade, toward, vivid } from "./color";
import { BLACK, NEAR_BLACK, WHITE } from "./palette";
import { reads, tokens } from "./tokens";

const MARK_CONTRAST = 3.1;
// Every shade stands this far off white, as a WCAG 2 ratio: one ladder of lightness for every
// family. The grounds are tints of the first series shade, so a pale, bright family doesn't glare.
const RAMP = [1.075, 1.18, 1.3, 1.43, 1.58] as const;
const DEEP = 13.8;
const SERIES = [5, 9, 3, 13.4, 2.25, 6.7, 3.9] as const;
const ORDERED = [1.45, 2.35, 4, 7.2, 13] as const;

export interface StorySurface {
  ground: string;
  ink: string;
  inkMuted: string;
  accent: string;
  mark: string;
}

export type StoryFamily = Extract<keyof typeof look.families, string>;

export interface StoryPalette {
  family: string;
  seed: string;
  paper: StorySurface;
  // Grounds from the paper, each a step deeper, for chapters or cards in turn.
  ramp: StorySurface[];
  // A dark ground under light text: an opening.
  deep: StorySurface;
  // Series side by side in one chart, deeper and paler in turn.
  series: string[];
  // Ordered levels, palest first: ratings, sizes, steps.
  ordered: string[];
}

function surfaceOn(ground: string, seed: string): StorySurface {
  const legible = (color: string) => reads(color, ground);
  const ink = [tokens.text, NEAR_BLACK, WHITE].find(legible) ?? NEAR_BLACK;
  // The family's color, deepened on a light ground and lightened on a dark one.
  const toned = ink === WHITE ? [WHITE] : [vivid(seed), BLACK];
  return {
    ground,
    ink,
    inkMuted: toward(ground, ink, legible),
    accent: along(seed, toned, legible),
    mark: along(seed, toned, (color) => contrast(color, ground) >= MARK_CONTRAST),
  };
}

export function storyPalette(family: StoryFamily): StoryPalette {
  return familyPalette(family, look.families);
}

export function familyPalette(
  family: string,
  families: Readonly<Record<string, string>>,
): StoryPalette {
  const seed = families[family];
  if (seed === undefined) {
    throw new Error(
      `The look has no family "${family}": pick one of ${Object.keys(families).join(", ")}.`,
    );
  }
  const base = shade(seed, SERIES[0]);
  const ground = (ratio: number) => surfaceOn(shade(base, ratio), seed);
  return {
    family,
    seed,
    paper: ground(RAMP[0]),
    ramp: RAMP.map(ground),
    deep: surfaceOn(shade(seed, DEEP), seed),
    series: SERIES.map((ratio) => shade(seed, ratio)),
    ordered: ORDERED.map((ratio) => shade(seed, ratio)),
  };
}

export function storyStyle(surface: StorySurface): CSSProperties & Record<`--${string}`, string> {
  return {
    background: surface.ground,
    color: surface.ink,
    "--story-paper": surface.ground,
    "--story-ground": surface.ground,
    "--story-ink": surface.ink,
    "--story-ink-muted": surface.inkMuted,
    "--story-accent": surface.accent,
    "--story-mark": surface.mark,
    "--app-text": surface.ink,
    "--app-text-secondary": surface.inkMuted,
    "--app-accent-ink": surface.accent,
  };
}
