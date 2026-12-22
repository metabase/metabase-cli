import { featureMention } from "../../runtime/command-help";
import { defineCommandGroup } from "../group";

export default defineCommandGroup({
  name: "timeline",
  description: "Manage timelines (events annotating time-series charts)",
  details: `A time-series chart draws a timeline's events whose \`timestamp\` falls inside its range. A saved question draws the timelines its \`visualization_settings\` list on a server with ${featureMention("timelineSelectionOnSavedQuestions")}, and those in its own collection on any other (a \`collection_id\` of \`null\` is the root, and sub-collections don't count). A dashboard card draws the timelines its card's \`visualization_settings\` list on a server with ${featureMention("timelineEventsOnDashboardCards")}, and none on any other. To cover every case, keep the card in the timeline's collection and set \`"timeline.selected_timeline_ids": [<timeline-id>]\` in its \`visualization_settings\`.`,
  subCommands: {
    list: () => import("./list").then((mod) => mod.default),
    get: () => import("./get").then((mod) => mod.default),
    events: () => import("./events").then((mod) => mod.default),
    create: () => import("./create").then((mod) => mod.default),
    update: () => import("./update").then((mod) => mod.default),
    archive: () => import("./archive").then((mod) => mod.default),
    delete: () => import("./delete").then((mod) => mod.default),
  },
});
