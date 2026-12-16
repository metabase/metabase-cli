# Components

The template's code is behavior, not pages. `src/components/ui` holds the primitives: plain elements in the look's classes, with no component library underneath. The page, its frame and the parts it is known by are your own, in `src/components/`.

- **Your own parts.** Build them from the primitives (`Button`, `Card`, `Table`, `Toggle`, `ToggleGroup`, `Skeleton`, `Separator` from `@/components/ui/…`) and Tailwind classes from the scales: type `text-title`, `text-section`, `text-card-title`, `text-lead`, `text-body`, `text-label`, `text-kicker`, `text-figure`; space `gap-region`, `gap-section`, `px-gutter`, and Tailwind's own steps; colors `bg-surface`, `text-ink-secondary`, `bg-brand-subtle`, `text-positive-ink`, `border-border`. A page composes with these names, never a Tailwind value in brackets; a part in `src/components/` may hold exact geometry. Merge classes with `cn` from `@/lib/utils`, never from the `cn` package: only the template's `cn` knows the theme's sizes.
