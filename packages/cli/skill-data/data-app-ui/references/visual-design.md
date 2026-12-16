<!-- Adapted from Impeccable and Anthropic's frontend-design skill (Apache-2.0) and Hallmark (MIT): see NOTICE-visual-design.md beside this skill. -->

# Visual design for a data app

A data app is a custom interface for one job: a dashboard people check, an internal tool people act in, or something people read through. It is never Metabase's own dashboard look.

**The request's own words win.** Where it names a format, a layout, a visual or an order, build exactly that, and confirm nothing it already says. This guide fills in only what the request leaves open. The data rules (`data-app-ui`, _What the app shows_) and the floor (`data-app-ui`, _Floor_) hold whatever it says: every figure comes from a query, and a color it names is the brand (`--brand`).

**Your harness's design skills.** If your harness has a dataviz or frontend design skill, use it for direction. Metabase charts come first, and this guide's data rules and floor win.

## 1. The instance's look

The app's colors and font are the Metabase instance's, so it reads as part of the Metabase it runs in: `npm run brief` writes them into `src/look.ts` from the instance's whitelabel colors and font, read once and handed in as `--instance` (`SKILL.md`, _Visual design_, step 1), and keeps the read in `BRIEF.md`'s `Instance:` line. Whatever the instance sets none of is Metabase's own. The look is data: never edit `src/look.ts`, nor `src/kit/tokens.ts` beyond `MODE` and the grounds and text beside it, which a dark app sets and the brand's tokens derive against. Your idea for the app gives it its character, not its colors.

- **The brand is the accent** (`var(--app-accent)`): the selection, a picked item, the app's mark, the one filled button per region (`var(--app-primary)`) and the series' first color where the instance sets no chart colors of its own. It fills a shape as it is, however pale, under whichever ink reads on it (`var(--app-on-primary)`, `var(--app-on-accent)`); text, links and focus rings take it deepened until it reads (`var(--app-accent-ink)`). Without a brand it is Metabase's own (`src/kit/tokens.ts`).
- **The chart series** (`tokens.charts`): where the instance sets chart colors, each in its own slot with Metabase's own (`METABASE_CHARTS`) in the slots it leaves; else the brand, then Metabase's own. Metabase gets them through the theme.
- **Grounds and text**, Metabase's own, which no appearance setting changes (`src/kit/tokens.ts`): a panel is `bg-surface` on the page's `bg-page`, edged by `border-border`; text is `text-ink`, a secondary label `text-ink-secondary`.
- **The font**: the instance's, else Metabase's (`METABASE_FONT`), which the app loads from the instance so it draws on every page, a Metabase component or not.
- `src/kit/tokens.ts` holds the rest: the fill inside a panel, the strong border and each state's fill, ink and chip, all Metabase's own; the selected row's tint (`bg-brand-subtle`, `var(--app-accent-subtle)`, inside which `text-ink-secondary` deepens to read) and a row's hover (`bg-brand-hover`, `var(--app-accent-hover)`), the brand mixed into the surface; and `src/kit/theme.ts` the SDK's theme.
- **Green, amber and red are states.** They never fill a chart or a button: a waterfall's steps take the look's first two series. A state's fill (`tokens.positive`) draws its mark, its ink (`tokens.positiveInk`) its words, and `tokens.positiveSubtle` the chip under them; `warning` and `negative` take the same three. A state's fill is for its mark, so its words always take its ink.
- **Color is never the only code**: a tone has its number or its words beside it, a series its name in the legend or at the line's end, a status dot its label.
- **A change takes the color of whether it is good for the reader**: sales up is `positive`, and so are refunds or wait times down. Its sign and number sit beside it, and it stays grey (`text-ink-secondary`) when neither direction is better.
- A color the request names is the brand: `npm run brief` with `--brand <#RRGGBB>` lays it over the instance's look and keeps it on `BRIEF.md`'s `Brand:` line. It sets the brand, and leads the series where the instance sets no chart colors of its own.
- Load no webfont (a CDN font is a `csp-violation` in the diagnostics feed), write no global selector (`body`, `h1`, `button`: the SDK's components share the page), and keep popovers inside the root element, never `createPortal(…, document.body)`, where they lose the tokens.

<!-- requires: whitelabelLook -->

Metabase's font and the instance's, one Metabase ships or its own files, load from the instance, and the app's root element declares them for the whole page, the SDK's components included.

<!-- /requires -->

## 2. Write the brief

`npm run brief -- --playbook none --instance <look>` (section 1) starts `BRIEF.md` at the app's root. Fill in every `<…>` before writing UI code; later changes read it. Keep each label at the start of its line:

- `Request:` the user's request in one line.
- `Playbook:` its name alone, as `npm run brief` writes it. Leave it as it is: tools read this line.
- `Job:` who uses the app and the job it does for them.
- `Idea:` the one idea the app is built on, and why it fits this data and this reader: what it shows or lets people do that a generic page of this data wouldn't. Write the idea you will build, not a list to pick from.
- `Instance:` the instance read, as `npm run brief` writes it. Leave it as it is: `src/look.ts` is written from it.
- `Look:` the look's name and accent, as `npm run brief` writes them, then where the brand goes in this app.
- `Tell the user:` the line your final message ends with: what you built and why it fits ("Built a renewals desk: account managers clear the week's renewals and propose each in one place").

## 3. Before handoff

Polish what the page drew, which the source can't show, in two rounds at most:

1. With `npm run dev` running, run `npm run check:render`. It opens the page at the URL `npm run dev` wrote to `.dev-url`, at a desktop's width and a phone's, reads it without clicking anything, and prints `FAIL <rule> <view>` and the fix for: something running past a phone's edge; an error on the page; a region still loading once the page settled; a period or trend that ends partway through the data (`partial-period`); a list the app draws past a page with no pager; a Metabase table showing more than a page of rows; a chart legend cut short with an ellipsis (`legend-truncated`); and text under its contrast floor (`low-contrast`). Fix every FAIL.
2. When you can see images, open `.render/desktop.png` and `.render/mobile.png` and check them against: one thing leads the first screen and does the brief's Job; the page is the brief's Idea, not a generic page of this data; are interactive elements obvious at a glance, every action a button you'd click without hovering it first; no date or figure wraps, and no table has a column it could fold into the row's identity; no number shows twice; every chart's labels read, and a trend ends at the last complete period, never a partial one read as a drop; each action's button is in sight and says what it does. Fix what fails.
3. Run `npm run check:render` once more. Stop there, and name anything left in your final message.
