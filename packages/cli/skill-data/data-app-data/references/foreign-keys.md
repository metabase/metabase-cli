# Another table's field through a foreign key

`SKILL.md`, _Questions_: pass the other table's field without its `tableId`, with the foreign key's `fieldId` as `sourceFieldId`.

```ts
const { tableId: _categoryTable, ...category } = products.fields.category;
const productCategory = { ...category, sourceFieldId: orders.fields.productId.fieldId };
```
