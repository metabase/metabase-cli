import { createCn } from "cn/config";

// The class merger every component uses. It must know the theme's own type sizes and shadows
// (src/index.css): an unknown `text-label` reads as a color, so `cn("text-label text-ink")`
// would drop the size. A size or shadow added to the theme is added here too.
export const cn = createCn({
  extend: {
    theme: {
      text: [
        "title",
        "section",
        "card-title",
        "lead",
        "body",
        "label",
        "kicker",
        "figure",
        "read",
        "standfirst",
        "headline",
        "display",
      ],
      shadow: ["card", "card-raised"],
    },
  },
});
