# Components

The template's code is behavior, not pages. `src/components/ui` holds the primitives: plain elements in the look's classes, with no component library underneath. The page, its frame and the parts it is known by are your own, in `src/components/`.

- **Your own parts.** Build them from the primitives (`Button`, `Card`, `Table`, `Input`, `NativeSelect`, `Toggle`, `ToggleGroup`, `Skeleton`, `Separator` from `@/components/ui/…`) and Tailwind classes from the scales: type `text-title`, `text-section`, `text-card-title`, `text-lead`, `text-body`, `text-label`, `text-kicker`, `text-figure`; space `gap-region`, `gap-section`, `px-gutter`, and Tailwind's own steps; colors `bg-surface`, `text-ink-secondary`, `bg-brand-subtle`, `text-positive-ink`, `border-border`. A page composes with these names, never a Tailwind value in brackets; a part in `src/components/` may hold exact geometry. Merge classes with `cn` from `@/lib/utils`, never from the `cn` package: only the template's `cn` knows the theme's sizes.
- **Primitives as they are.** Set a primitive's look through its variants, never classes that restyle it. A link styled as a button takes `buttonVariants`, and a select is `NativeSelect`, the platform's `<select>` with `<option>` children.
- **Phone.** At a phone's width (`useNarrow()`, `src/kit/ui.tsx`), stack the page to one column, drop the columns a phone doesn't need from a Metabase table rather than scroll it, and draw a pie as a row.
- **The brand** (`bg-brand`) marks the selection and state, nothing else. One filled button (`bg-primary`) per region.
