// The page's choices in the path, `/2026-03/orders/highest`, so a view can be linked to and survives
// a reload: the data app router carries the path alone, with no query string. One segment per
// choice, in the spec's order; a missing or unknown segment opens that choice's fallback. A tab's
// page keeps its choices under the tab's own path, its `base`: `/customers/2026-03/orders`.
//
// const ROUTE = {
//   month: matching(/^\d{4}-(0[1-9]|1[0-2])$/, "latest"),
//   measure: oneOf(["net-revenue", "orders"], "net-revenue"),
//   end: oneOf(["lowest", "highest"], "lowest"),
// };
// const { pathname, navigate } = useDataAppLocation();
// const route = readRoute(ROUTE, pathname, "/customers");
// const go = (change: Partial<RouteOf<typeof ROUTE>>) =>
//   navigate(writeRoute(ROUTE, { ...route, ...change }, "/customers"));

interface RouteSegment<T extends string> {
  accepts: (segment: string) => segment is T;
  fallback: T;
}

type RouteSpec = Record<string, RouteSegment<string>>;

export type RouteOf<S extends RouteSpec> = {
  [K in keyof S]: S[K] extends RouteSegment<infer T> ? T : never;
};

const SLUG = /^[a-z0-9][a-z0-9-]*$/;
// The app's one page, whose choices start at the path's root.
const ROOT = "/";

// The base without its trailing slash: `""` for the root.
function prefixOf(base: string): string {
  return base.replace(/\/+$/, "");
}

// The segments past `base`; none for a path outside it, which opens every fallback.
function segmentsUnder(base: string, pathname: string): string[] {
  const prefix = prefixOf(base);
  const inside = pathname === prefix || pathname.startsWith(`${prefix}/`);
  return inside
    ? pathname
        .slice(prefix.length)
        .split("/")
        .filter((segment) => segment !== "")
    : [];
}

// A choice among named values, each a lowercase slug such as "net-revenue".
export function oneOf<const T extends string>(values: readonly T[], fallback: T): RouteSegment<T> {
  for (const value of values) {
    if (!SLUG.test(value)) {
      throw new Error(`route value "${value}" is not a lowercase slug`);
    }
  }
  const accepts = (segment: string): segment is T => values.some((value) => value === segment);
  return { accepts, fallback };
}

// A choice whose values follow a pattern, such as a month `2026-03`. The page still checks the
// value against its data, such as the months it has, and opens the fallback for one it lacks.
export function matching(pattern: RegExp, fallback: string): RouteSegment<string> {
  const accepts = (segment: string): segment is string => pattern.test(segment);
  return { accepts, fallback };
}

export function readRoute<S extends RouteSpec>(
  spec: S,
  pathname: string,
  base: string = ROOT,
): RouteOf<S> {
  const segments = segmentsUnder(base, pathname);
  const route = Object.fromEntries(
    Object.entries(spec).map(([name, segment], index) => {
      const value = segments[index];
      return [name, value !== undefined && segment.accepts(value) ? value : segment.fallback];
    }),
  );
  if (!isRoute(spec, route)) {
    throw new Error(`route ${pathname} did not read as ${Object.keys(spec).join("/")}`);
  }
  return route;
}

// Trailing segments at their fallback are left out, as `readRoute` fills them back in: the first
// page reads `/`, not `/all/queue`, and a tab's first page its own path.
export function writeRoute<S extends RouteSpec>(
  spec: S,
  route: RouteOf<S>,
  base: string = ROOT,
): string {
  const values: Record<string, string> = route;
  const segments = Object.entries(spec).map(([name, segment]) => ({
    value: values[name],
    fallback: segment.fallback,
  }));
  for (
    let last = segments[segments.length - 1];
    last !== undefined && last.value === last.fallback;
  ) {
    segments.pop();
    last = segments[segments.length - 1];
  }
  const prefix = prefixOf(base);
  const path = segments.map(({ value }) => value).join("/");
  if (path === "") {
    return prefix === "" ? ROOT : prefix;
  }
  return `${prefix}/${path}`;
}

function isRoute<S extends RouteSpec>(spec: S, value: Record<string, string>): value is RouteOf<S> {
  return Object.entries(spec).every(([name, segment]) => {
    const part = value[name];
    return part !== undefined && (part === segment.fallback || segment.accepts(part));
  });
}
