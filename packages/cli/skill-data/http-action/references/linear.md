# The Linear service

What the built-in Linear service's GraphQL API adds to paged reads (`references/paged-reads.md`):

- **Cost.** Linear refuses a query over 10,000 points: a field counts 0.1, an object 1, and a list multiplies what it holds by its page size (`first`, 50 without one). The `X-Complexity` response header gives a query's cost, and nested lists can cost more than that count predicts: one query was refused at 40 projects a page and answered at 22.
- **Rate limits** are per Linear user, shared by every viewer of the app and every key of that user: 2,500 requests and 3,000,000 points an hour for an API key. `X-RateLimit-Requests-Remaining` and `X-RateLimit-Complexity-Remaining` say what is left.
- **Paging backwards**: a `last` page has come back in reverse, so `before` is the page's `endCursor` (its last node's cursor), not `startCursor`. Test two pages.

**Check a query** without a key (optional). Linear checks a query before the key: it answers 400 for an invalid query and 401 for a valid one.

```bash
mkdir -p ./.scratch
cat > ./.scratch/query.graphql <<'QUERY'
query Check($first: Int!) { projects(first: $first) { nodes { id externalLinks(first: 50) { nodes { url } } } } }
QUERY
jq -n --rawfile query ./.scratch/query.graphql '{query: $query, variables: {first: 1}}' \
  | curl -s -w '\n%{http_code}\n' -H 'Content-Type: application/json' --data @- https://api.linear.app/graphql
```

401: the query is valid. 400: `errors[0].message` names the problem; fix it and check again. Send no key. A valid query can still be refused for its cost: size its pages with the key (_Cost_).
