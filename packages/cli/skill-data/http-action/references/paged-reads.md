# Paged reads

Each call reads one page, and every viewer who opens the app reads every page of each source it shows. Each viewer may make 60 calls a minute that reach the service and 120 HTTP-action calls a minute, cached answers included; past either, a call gets 429 `too-many-requests` with `Retry-After`. The service has its own limit, usually per key and so shared by all viewers (Linear's is); its rate-limit headers, which a test shows, give it and what is left, and its 429 reaches the app the same way. So a full load must stay well under those:

- **Filter on the server**: pass the template's filters (`status_type`, `project_id`, `project_status_type`), or write the filter into your own query. Never read everything for the app to filter.
- **Take the largest page the service allows**, under 2 MB and its cost limit, which a test finds (_Cost_): `first` up to 50 for Linear projects and updates, 250 for issues.
- **Count the calls**: rows divided by page size, for each source a page reads. A workspace's 40,000 Linear issues are 160 calls of 250; filter them by project. More than about 40 pages per load is a design smell: filter harder, read fewer fields, or move the data to the warehouse.
- **Paging backwards** (`last`, `before`): check that pages don't overlap. Linear returns a `last` page in reverse, so `before` is the page's `endCursor` (its last node's cursor), not `startCursor`.
- **Cache every read**, so a second load within the TTL costs the service nothing.

**Cost.** A check without a key (the skill's _GraphQL_) proves only that a query is valid; a service can still refuse it for its cost, which Linear counts only once a key is sent. Linear refuses a query over 10,000 points and counts nested lists at about twice its documented rules: one query was refused at 40 projects a page and answered at 22. So size each page with the key: test the action at a page size (the skill's _Write, import, hand over_), read its cost in Linear's `X-Complexity` response header, halve the size after a refusal, and set `max` well below the largest page answered. Every test spends the service's quota.
