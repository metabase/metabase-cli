import { defineCommandGroup } from "../group";

export default defineCommandGroup({
  name: "content-translation",
  description: "Download or replace the content translation dictionary",
  details:
    "Both commands need an admin credential. The dictionary is outside Remote Sync: `mb git-sync import` and `mb git-sync export` don't deploy it.",
  subCommands: {
    download: () => import("./download").then((mod) => mod.default),
    upload: () => import("./upload").then((mod) => mod.default),
  },
});
