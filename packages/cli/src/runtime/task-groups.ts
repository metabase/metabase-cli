// `mb --help` lists the groups in this order.
export const TASK_GROUPS = [
  { key: "connect", title: "Connect and set up" },
  { key: "explore", title: "Explore and query" },
  { key: "data-model", title: "Data model" },
  { key: "content", title: "Content" },
  { key: "delivery", title: "Delivery and apps" },
  { key: "transforms", title: "Transforms" },
  { key: "version-control", title: "Version control and checks" },
  { key: "admin", title: "Administration" },
  { key: "utilities", title: "Skills and utilities" },
] as const;

export type TaskGroupKey = (typeof TASK_GROUPS)[number]["key"];
