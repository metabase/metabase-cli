import type { PageHelpers } from "./page";
import { quoted } from "./rule";
import type { Item } from "./rule";

interface FilledBox {
  fill: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

// Runs in the page: each chart, the panel it sits in (null outside one), the boxes its shapes fill
// and every text it draws.
export function chartFacts(page: PageHelpers) {
  const frames = [...document.querySelectorAll('[class*="chartFrame"]')];
  const looseSvgs = [...document.querySelectorAll("svg")].filter(
    (svg) =>
      !page.inFrame(svg) &&
      (svg.parentElement?.closest("svg") ?? null) === null &&
      page.isBigSvg(svg),
  );
  const charts = [...frames, ...looseSvgs].flatMap((root) => {
    const svgs = (root.matches("svg") ? [root] : [...root.querySelectorAll("svg")]).filter(
      page.isBigSvg,
    );
    if (svgs.length === 0) {
      return [];
    }
    const marks: FilledBox[] = [];
    const texts: string[] = [];
    const turned: string[] = [];
    for (const svg of svgs) {
      for (const text of svg.querySelectorAll("text")) {
        const content = (text.textContent ?? "").trim();
        if (content !== "") {
          texts.push(content);
          if (page.isTurned(text)) {
            turned.push(content);
          }
        }
      }
      for (const shape of svg.querySelectorAll(
        "path, rect, circle, ellipse, polygon, polyline, line",
      )) {
        if (!shape.checkVisibility({ opacityProperty: true, visibilityProperty: true })) {
          continue;
        }
        const style = getComputedStyle(shape);
        const { left, top, width, height } = shape.getBoundingClientRect();
        // A series of zeros stacked on a bar draws shapes of no height, which paint nothing.
        const filled = width > 0 && height > 0 && Number.parseFloat(style.fillOpacity) > 0;
        const fill = filled ? page.toHex(style.fill) : null;
        // Metabase's charts draw each bar as a filled path.
        if (fill !== null && shape.matches("path, rect")) {
          marks.push({ fill, x: left, y: top, width, height });
        }
      }
    }
    return [{ title: page.panelOf(root), texts, turned, marks }];
  });
  return { charts };
}

export type Chart = Item<"charts">;

// Greys, axes and gridlines sit below this saturation; lighter is a hover fill, darker is ink.
const SERIES_SATURATION_MIN = 0.25;
const SERIES_LIGHTNESS_MIN = 0.15;
const SERIES_LIGHTNESS_MAX = 0.9;
// An axis label that names a date, a month, a quarter or a year: a series over time, whose bars may
// be even, as a steady trend is.
const DATE_LABEL =
  /^(?:(?:\d{1,2}\s+)?(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?(?:\s+\d{1,2},?)?(?:\s+\d{2,4})?|\d{4}(?:-\d{2}){0,2}|q[1-4](?:\s+\d{4})?|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|week\b.*)$/i;

export function parseHex(color: string): number[] | null {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color.trim());
  return match === null ? null : [match[1], match[2], match[3]].map((hex) => parseInt(hex, 16));
}

export function isSeriesColor(rgb: number[]): boolean {
  const max = Math.max(...rgb) / 255;
  const min = Math.min(...rgb) / 255;
  const lightness = (max + min) / 2;
  if (lightness < SERIES_LIGHTNESS_MIN || lightness > SERIES_LIGHTNESS_MAX || max === min) {
    return false;
  }
  return (max - min) / (1 - Math.abs(2 * lightness - 1)) >= SERIES_SATURATION_MIN;
}

export function isDate(text: string): boolean {
  return DATE_LABEL.test(text.trim());
}

export function chartName(chart: Chart): string {
  return chart.title === null ? "A chart outside a panel" : quoted(chart.title);
}
