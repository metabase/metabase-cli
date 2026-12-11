import { defineCommandGroup } from "../group";

export default defineCommandGroup({
  name: "document",
  description: "Manage Metabase documents",
  docs: [
    "## A document is a TipTap JSON tree",
    "A document is a rich-text page that mixes prose with embedded saved questions (`cardEmbed` nodes) and inline links to Metabase entities (`smartLink` nodes). Its body is a [TipTap](https://tiptap.dev/) (ProseMirror) JSON tree, stored with `content_type` `application/json+vnd.prose-mirror`. Documents need no premium token.",
    "## Each block node needs an id",
    'A block node, such as a paragraph, a heading or a list, carries an `_id`, a UUID. Without the `_id`s, the document opens with a spurious "unsaved changes" prompt. [mb uuid](uuid.md) mints them.',
  ].join("\n\n"),
  skills: [{ skill: "document", purpose: "author the ProseMirror document body" }],
  subCommands: {
    list: () => import("./list").then((mod) => mod.default),
    get: () => import("./get").then((mod) => mod.default),
    create: () => import("./create").then((mod) => mod.default),
    update: () => import("./update").then((mod) => mod.default),
    copy: () => import("./copy").then((mod) => mod.default),
    archive: () => import("./archive").then((mod) => mod.default),
  },
});
