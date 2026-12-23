# Paged reads

Each call reads one page, and every viewer who opens the app reads every page of each source it shows. Each viewer may make 60 calls a minute that reach the service and 120 HTTP-action calls a minute, cached answers included; past either, a call gets 429 `too-many-requests` with `Retry-After`. The service has its own limit, usually per key and so shared by all viewers; its rate-limit headers, which a test shows, give it and what is left, and its 429 reaches the app the same way. So a full load must stay well under those:

- **Filter on the server**: give the action a parameter for each filter the app needs, and write it into the query (`filter: { project: { id: { eq: $projectId } } }`) or the query string. Never read everything for the app to filter.
- **Take the largest page the service allows**, under 2 MB and its cost limit, which a test finds (_Cost_), and fewer for nodes with many fields or nested lists.
- **Count the calls**: rows divided by page size, for each source a page reads. 40,000 rows are 160 calls of 250: filter them. More than about 40 pages per load is a design smell: filter harder, read fewer fields, or move the data to the warehouse.
- **Paging backwards** (`last`, `before`): test two pages and check that they don't overlap, as a service may return a `last` page in reverse.
- **Cache every read**, so a second load within the TTL costs the service nothing.

**Cost.** A GraphQL service can refuse a query for its cost, which it counts from the fields and page sizes asked for, often only once a key is sent. So set the key with the user first (the skill's _Write, check, commit_, step 5), then size each page with it: test the action at a page size, read its cost where the service reports it, which a test shows among the response headers, halve the size after a refusal, and set the parameter's `max` well below the largest page answered. Every test spends the service's quota.

For the built-in Linear service, also read `references/linear.md`.
