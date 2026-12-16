// The can't-fail lint: parts of a test body that cannot catch a broken rule, judged from the body
// alone. An error fails the gate; a warning is printed, because a correct test can trip it.

const OUTPUT_PLACEHOLDER = /\{\{\s*output\s*\}\}/i;
// Comments, string literals and dollar-quoted strings can hold any word, so no check reads them.
const COMMENT_OR_STRING = /--[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'|\$\$[\s\S]*?\$\$/g;
// A quoted identifier ("Orders", `orders`, [orders]) loses its quotes and its spaces, so it reads as
// one name, and a quoted "from" is no keyword.
const QUOTED_NAME = /"([^"]*)"|`([^`]*)`|\[(\w+)\]/g;
const INNERMOST_GROUP = /\(([^()]*)\)/g;
// Each parenthesized group is read on its own and stands as this mark where it sat.
const GROUP_MARK = "§";
// FROM inside these calls names a part of a value, not a table: EXTRACT(YEAR FROM d).
const FROM_IN_ARGUMENTS = new Set(["extract", "trim", "substring", "position", "overlay"]);
// `IS [NOT] DISTINCT FROM` compares values; it reads no table.
const READ_KEYWORD = /\b(distinct\s+)?(from|join)\b/gi;
const FROM_LIST_END =
  /\b(?:where|prewhere|group|order|limit|having|union|intersect|except|window|qualify|settings|format|offset|fetch|final|sample|array|join|left|right|inner|outer|full|cross|natural|on|using)\b|;/i;
const TABLE_MODIFIERS = new Set(["lateral", "only"]);
// Tables that hold no data to snapshot: MySQL's placeholder and ClickHouse's generators.
const ROWLESS_TABLES = new Set([
  "dual",
  "system.one",
  "system.numbers",
  "system.numbers_mt",
  "system.zeros",
]);
const WHERE_END =
  /^(?:group|order|limit|having|union|intersect|except|window|qualify|settings|format)\b/i;
const FALSE_LITERAL = /^(?:false|0|null|not\s+true)$/i;
const INTEGER_COMPARISON = /^(-?\d+)\s*(=|<>|!=|<=|>=|<|>)\s*(-?\d+)$/;
// The tail of a float printed from arithmetic, such as 0.30000000000000004 or 0.7999999999.
const PRINTED_FLOAT = /\.\d*(?:[1-9]0{5,}[1-9]\d{0,2}|9{5,}\d{0,3})$/;

function code(sql) {
  return sql
    .replace(COMMENT_OR_STRING, " ")
    .replace(QUOTED_NAME, (_quoted, double, backtick, bracket) =>
      (double ?? backtick ?? bracket).replace(/\s+/g, "_"),
    );
}

// The SQL as flat parts, innermost group first: each group's text, and last the text outside every
// group, with each inner group replaced by GROUP_MARK. `cte` names the CTE whose body a part is.
function flatParts(sql) {
  const parts = [];
  let text = code(sql);
  for (let before = null; before !== text; ) {
    before = text;
    text = text.replace(INNERMOST_GROUP, (_group, inner, offset, whole) => {
      const preceding = whole.slice(0, offset);
      const caller = preceding.match(/([a-z_][\w.]*)\s*$/i)?.[1].toLowerCase();
      if (!FROM_IN_ARGUMENTS.has(caller)) {
        const cte = preceding.match(/\b([a-z_]\w*)\s*(?:§|\([^()]*\))?\s*as\s*$/i);
        parts.push({ text: inner, cte: cte === null ? null : cte[1].toLowerCase() });
      }
      return ` ${GROUP_MARK} `;
    });
  }
  parts.push({ text, cte: null });
  return parts;
}

// The tables a part names after FROM (each of a comma-separated list) or JOIN. A group, or a name
// followed by a group (a table function such as `numbers(4)`), is no table.
function tablesNamedIn(text) {
  const tables = [];
  for (const read of text.matchAll(READ_KEYWORD)) {
    if (read[1] !== undefined) {
      continue;
    }
    const rest = text.slice(read.index + read[0].length);
    const end = rest.search(FROM_LIST_END);
    const list = end === -1 ? rest : rest.slice(0, end);
    const items = read[2].toLowerCase() === "join" ? [list] : list.split(",");
    for (const item of items) {
      const words = item.trim().split(/\s+/);
      while (TABLE_MODIFIERS.has(words[0]?.toLowerCase())) {
        words.shift();
      }
      const [name, next] = words;
      if (name !== undefined && name !== "" && name !== GROUP_MARK && next !== GROUP_MARK) {
        tables.push(name.toLowerCase());
      }
    }
  }
  return tables;
}

// Every table the SQL reads, lowercase, as written (`raw.orders`, or `orders` unqualified). A CTE's
// name reads the CTE, except inside that CTE's own body when the WITH is not recursive, where it
// reads the real table.
function tablesRead(sql) {
  const parts = flatParts(sql);
  const ctes = new Set(parts.map((part) => part.cte).filter((name) => name !== null));
  const recursive = /\bwith\s+recursive\b/i.test(code(sql));
  return parts.flatMap((part) =>
    tablesNamedIn(part.text).filter((name) => !ctes.has(name) || (name === part.cte && !recursive)),
  );
}

// `schema.name`, or `name` for a table with no schema (MySQL), as SQL that reads it writes it.
function qualifiedName(table) {
  const name = table.name.toLowerCase();
  return table.schema ? `${table.schema.toLowerCase()}.${name}` : name;
}

// Whether the SQL reads what the entity produced. A transform's output is its target table. An
// action has none: its `empty` must read one of its input tables, which hold the tables it modifies
// and those it only reads, so this cannot tell a modified table from a lookup.
function readsTheOutput(sql, entity, body, target) {
  if (entity.kind === "transform" || entity.kind === "action") {
    const tables = entity.kind === "transform" ? [target] : body.inputs.map((input) => input.table);
    const names = new Set(tables.map(qualifiedName));
    return tablesRead(sql).some((name) => names.has(name));
  }
  return OUTPUT_PLACEHOLDER.test(code(sql));
}

// The condition after each WHERE, up to the clause that ends it or the parenthesis that closes it.
function whereConditions(text) {
  const conditions = [];
  for (const where of text.matchAll(/\bwhere\b/gi)) {
    let depth = 0;
    let end = where.index + where[0].length;
    for (; end < text.length; end++) {
      const rest = text.slice(end);
      if (text[end] === "(") {
        depth++;
      } else if (text[end] === ")" && depth-- === 0) {
        break;
      } else if (
        depth === 0 &&
        (text[end] === ";" || (/\W/.test(text[end - 1]) && WHERE_END.test(rest)))
      ) {
        break;
      }
    }
    conditions.push(text.slice(where.index + where[0].length, end));
  }
  return conditions;
}

function isFalseTerm(term) {
  const bare = term
    .trim()
    .replace(/^\((.*)\)$/s, "$1")
    .trim();
  if (FALSE_LITERAL.test(bare)) {
    return true;
  }
  const comparison = bare.match(INTEGER_COMPARISON);
  if (comparison === null) {
    return false;
  }
  const [, left, operator, right] = comparison;
  const [a, b] = [Number(left), Number(right)];
  const holds = {
    "=": a === b,
    "<>": a !== b,
    "!=": a !== b,
    "<": a < b,
    ">": a > b,
    "<=": a <= b,
    ">=": a >= b,
  };
  return !holds[operator];
}

// A WHERE that can never hold: one of its AND terms is false whatever the row. A condition with OR
// is left alone, and BETWEEN's own AND is no term boundary.
function hasConstantFalseWhere(sql) {
  return whereConditions(code(sql))
    .map((condition) => condition.replace(/\bbetween\s+\S+\s+and\s+\S+/gi, "between_range"))
    .some(
      (condition) => !/\bor\b/i.test(condition) && condition.split(/\band\b/i).some(isFalseTerm),
    );
}

function projectedRows(rows, columns) {
  return rows
    .map((row) => JSON.stringify(columns.map((column) => (column in row ? row[column] : null))))
    .toSorted();
}

function copiesAnInput(expectation, inputs) {
  const columns = expectation.columns.map((column) => column.name).toSorted();
  const expected = JSON.stringify(projectedRows(expectation.rows, columns));
  return inputs.some((input) => {
    const hasRows = input.format === "rows" && input.rows.length > 0;
    const declaresEveryColumn =
      hasRows &&
      columns.every((column) => input.columns.some((declared) => declared.name === column));
    return declaresEveryColumn && JSON.stringify(projectedRows(input.rows, columns)) === expected;
  });
}

// `target` is a transform's `{ schema, name }`, and null for any other kind of entity.
export function lintTest(ref, entity, body, target) {
  const errors = [];
  const warnings = [];
  for (const input of body.inputs.filter((candidate) => candidate.format === "sql")) {
    for (const table of tablesRead(input.sql).filter((name) => !ROWLESS_TABLES.has(name))) {
      errors.push(
        `${ref} sql input for ${input.table.name} reads the real table ${table}: its rows drift with live data, so cast them as rows`,
      );
    }
  }
  for (const expectation of body.expectations) {
    const label = `${ref} ${expectation.type} "${expectation.name}"`;
    if (expectation.type === "empty") {
      if (!readsTheOutput(expectation.sql, entity, body, target)) {
        errors.push(`${label} never reads the output, so it passes whatever the entity does`);
      }
      if (hasConstantFalseWhere(expectation.sql)) {
        errors.push(`${label} has a constant-false WHERE, so it can never return a row`);
      }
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
