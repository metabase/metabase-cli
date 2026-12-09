# Paged reads

Each call reads one page, and every viewer who opens the app reads every page of each source it shows. Each viewer may make 60 calls a minute that reach the service and 120 HTTP-action calls a minute, cached answers included; past either, a call gets 429 `too-many-requests` with `Retry-After`. The service has its own limit, usually per key and so shared by all viewers (Linear's is); its rate-limit headers, which a test shows, give it and what is left, and its 429 reaches the app the same way. So a full load must stay well under those:

- **Filter on the server**: give the action a parameter for each filter the app needs, and write it into the query (`filter: { project: { id: { eq: $projectId } } }`) or the query string. Never read everything for the app to filter.
- **Take the largest page the service allows**, under 2 MB and its cost limit, which a test finds (_Cost_): Linear takes `first` up to 250, and fewer for nodes with many fields or nested lists.
- **Count the calls**: rows divided by page size, for each source a page reads. A workspace's 40,000 Linear issues are 160 calls of 250; filter them by project. More than about 40 pages per load is a design smell: filter harder, read fewer fields, or move the data to the warehouse.
- **Paging backwards** (`last`, `before`): check that pages don't overlap. Linear returns a `last` page in reverse, so `before` is the page's `endCursor` (its last node's cursor), not `startCursor`.
- **Cache every read**, so a second load within the TTL costs the service nothing.

**Check a query** without a key (optional). A service that checks a query before the key says whether it is valid. Linear answers 400 for an invalid query and 401 for a valid one:

```bash
mkdir -p ./.scratch
cat > ./.scratch/query.graphql <<'EOF'
query Check($first: Int!) { projects(first: $first) { nodes { id externalLinks(first: 50) { nodes { url } } } } }
EOF
jq -n --rawfile query ./.scratch/query.graphql '{query: $query, variables: {first: 1}}' \
  | curl -s -w '\n%{http_code}\n' -H 'Content-Type: application/json' --data @- https://api.linear.app/graphql
```

401: the query is valid. 400: `errors[0].message` names the problem; fix it and check again. Send no key.

**Cost.** A check without a key (above) proves only that a query is valid; a service can still refuse it for its cost, which Linear counts only once a key is sent. Linear refuses a query over 10,000 points and counts nested lists at about twice its documented rules: one query was refused at 40 projects a page and answered at 22. So size each page with the key: test the action at a page size (the skill's _Write, import, hand over_), read its cost in Linear's `X-Complexity` response header, halve the size after a refusal, and set `max` well below the largest page answered. Every test spends the service's quota.
