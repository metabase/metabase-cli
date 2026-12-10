// The page's choices in the path, `/2026-03/orders/highest`, so a view can be linked to and survives
// a reload: the data app router carries the path alone, with no query string. One segment per
// choice, in the spec's order; a missing or unknown segment opens that choice's fallback.
//
// const ROUTE = {
//   month: matching(/^\d{4}-(0[1-9]|1[0-2])$/, "latest"),
//   measure: oneOf(["net-revenue", "orders"], "net-revenue"),
//   end: oneOf(["lowest", "highest"], "lowest"),
// };
// const { pathname, navigate } = useDataAppLocation();
// const route = readRoute(ROUTE, pathname);
// const go = (change: Partial<RouteOf<typeof ROUTE>>) => navigate(writeRoute(ROUTE, { ...route, ...change }));

export interface RouteSegment<T extends string> {
  accepts: (segment: string) => segment is T;
  fallback: T;
}

type RouteSpec = Record<string, RouteSegment<string>>;

export type RouteOf<S extends RouteSpec> = {
  [K in keyof S]: S[K] extends RouteSegment<infer T> ? T : never;
};

const SLUG = /^[a-z0-9][a-z0-9-]*$/;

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

export function readRoute<S extends RouteSpec>(spec: S, pathname: string): RouteOf<S> {
  const segments = pathname.split("/").filter((segment) => segment !== "");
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
// page reads `/`, not `/all/queue`.
export function writeRoute<S extends RouteSpec>(spec: S, route: RouteOf<S>): string {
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
  return `/${segments.map(({ value }) => value).join("/")}`;
}

function isRoute<S extends RouteSpec>(spec: S, value: Record<string, string>): value is RouteOf<S> {
  return Object.entries(spec).every(([name, segment]) => {
    const part = value[name];
    return part !== undefined && (part === segment.fallback || segment.accepts(part));
  });
}
