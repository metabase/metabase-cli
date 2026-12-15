import { createCn } from "cn/engine";

import tables from "./cn-tables";

// The class merger every component uses, on tables `npm run cn:tables` fits to the classes in
// src/ and to the theme's own sizes and shadows in src/index.css; `npm run dev` and `npm run build`
// refit them first. A class family no file in src/ used when the tables were last fit is joined,
// not merged: both classes stay and the stylesheet's order picks the winner.
export const cn = createCn(tables);
