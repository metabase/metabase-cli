import { createCn } from "cn/engine";

import tables from "./cn-tables";

// The tables are generated: `npm run cn:tables` fits them to the classes in src/ and the theme's
// sizes and shadows in src/index.css, on `npm install` and before dev, build, typecheck and unit
// tests. A class family no file in src/ used when the tables were last fit is joined,
// not merged: both classes stay and the stylesheet's order picks the winner.
export const cn = createCn(tables);
