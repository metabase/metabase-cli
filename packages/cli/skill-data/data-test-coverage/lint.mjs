// The can't-fail lint: parts of a test body that cannot catch a broken rule, judged from the body
// alone. An error fails the gate; a warning is printed, because a correct test can trip it.

// Ends the WHERE condition, so `WHERE 0 = n.count` is not read as `WHERE 0`.
const CONSTANT_FALSE_WHERE =
  /\bwhere\s+(?:1\s*=\s*0|false|0)\s*(?:$|[);]|\b(?:and|group|order|limit|having|union)\b)/i;
const OUTPUT_PLACEHOLDER = /\{\{\s*output\s*\}\}/i;
// Comments and string literals can hold any word, so no check reads them.
const COMMENT_OR_STRING = /--[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'/g;
// FROM inside these calls names a part of a value, not a table: EXTRACT(YEAR FROM d).
const FROM_IN_ARGUMENTS = /\b(?:extract|trim|substring)\s*\([^()]*\)/gi;
// A table after FROM or JOIN: not a table function (`numbers(4)`, `values(...)`) or a subquery.
const READ_TABLE = /\b(?:from|join)\s+([a-z_][\w.]*)(?![\w.]|\s*\()/gi;
// `name AS (`, or with a column list, `name(n) AS (`, as a recursive CTE declares it.
const CTE_NAME = /\b([a-z_]\w*)\s*(?:\([^()]*\))?\s+as\s*\(/gi;
// Tables that hold no data to snapshot: MySQL's placeholder and ClickHouse's generators.
const ROWLESS_TABLES = new Set([
  "dual",
  "system.one",
  "system.numbers",
  "system.numbers_mt",
  "system.zeros",
]);
// The tail of a float printed from arithmetic, such as 0.30000000000000004 or 0.7999999999.
const PRINTED_FLOAT = /\.\d*(?:[1-9]0{5,}[1-9]\d{0,2}|9{5,}\d{0,3})$/;

function code(sql) {
  return sql.replace(COMMENT_OR_STRING, " ");
}

function tableNames(table) {
  return [`${table.schema}.${table.name}`.toLowerCase(), table.name.toLowerCase()];
}

// The names that refer to what the entity produced. A transform's output is its target table; an
// action has none, so its `empty` expectations read the tables it modifies, which are its inputs.
function namesTheOutput(sql, entity, body, target) {
  if (entity.kind === "transform") {
    return tableNames(target).some((name) => sql.toLowerCase().includes(name));
  }
  if (entity.kind === "action") {
    return body.inputs.some((input) =>
      tableNames(input.table).some((name) => sql.toLowerCase().includes(name)),
    );
  }
  return OUTPUT_PLACEHOLDER.test(sql);
}

function tablesRead(sql) {
  const text = code(sql).replace(FROM_IN_ARGUMENTS, "0");
  const ctes = new Set([...text.matchAll(CTE_NAME)].map((match) => match[1].toLowerCase()));
  return [...text.matchAll(READ_TABLE)]
    .map((match) => match[1])
    .filter((name) => !ctes.has(name.toLowerCase()) && !ROWLESS_TABLES.has(name.toLowerCase()));
}

function projectedRows(rows, columns) {
  return rows
    .map((row) => JSON.stringify(columns.map((column) => (column in row ? row[column] : null))))
    .toSorted();
}

function copiesAnInput(expectation, inputs) {
  const columns = expectation.columns.map((column) => column.name).toSorted();
  const expected = JSON.stringify(projectedRows(expectation.rows, columns));
  return inputs.some(
    (input) =>
      input.format === "rows" &&
      input.rows.length > 0 &&
      columns.every((column) => input.columns.some((declared) => declared.name === column)) &&
      JSON.stringify(projectedRows(input.rows, columns)) === expected,
  );
}

// `target` is a transform's `{ schema, name }`, and null for any other kind of entity.
export function lintTest(ref, entity, body, target) {
  const errors = [];
  const warnings = [];
  for (const input of body.inputs.filter((candidate) => candidate.format === "sql")) {
    for (const table of tablesRead(input.sql)) {
      errors.push(
        `${ref} sql input for ${input.table.name} reads the real table ${table}: its rows drift with live data, so cast them as rows`,
      );
    }
  }
  for (const expectation of body.expectations) {
    const label = `${ref} ${expectation.type} "${expectation.name}"`;
    if (
      expectation.type === "empty" &&
      !namesTheOutput(code(expectation.sql), entity, body, target)
    ) {
      errors.push(`${label} never reads the output, so it passes whatever the entity does`);
    }
    if (expectation.type === "empty" && CONSTANT_FALSE_WHERE.test(code(expectation.sql))) {
      errors.push(`${label} has a constant-false WHERE, so it can never return a row`);
    }
    if (expectation.type !== "equals" || expectation.format !== "rows") {
      continue;
    }
    const noisy = expectation.rows
      .flatMap((row) => Object.values(row))
      .filter((value) => typeof value === "number" && PRINTED_FLOAT.test(String(value)));
    for (const value of noisy) {
      warnings.push(
        `${label} expects ${value}, a float printed from arithmetic: derive it by hand`,
      );
    }
    if (copiesAnInput(expectation, body.inputs)) {
      warnings.push(`${label} repeats an input's rows, so it proves only that they pass through`);
    }
  }
  return { errors, warnings };
}
