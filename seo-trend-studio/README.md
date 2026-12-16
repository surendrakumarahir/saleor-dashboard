# SEO & Trend Studio (EasyToPick.in)

India-focused SEO operations studio for **easytopick.in**: product and category optimization, Search Console, keyword/rank tracking, technical audits, AI content drafts, approvals, and analytics.

The PDP score is an internal checklist heuristic. It is not a Google score or a ranking guarantee. Google Analytics organic revenue and Saleor order revenue are reported separately because the two systems use different attribution and order-value rules.

## Quick Start

```bash
pnpm run start:seo-studio
```

Open **http://localhost:9010** in your browser. By default the server binds only to `127.0.0.1`; Saleor access and refresh tokens stay server-side in an eight-hour HTTP-only session and are not returned to the browser. Access tokens are refreshed before expiry when the session has a refresh token.

## Environment Variables (`.env` in repo root)

| Variable                                       | Required | Description                                                                                                         |
| ---------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------- |
| `API_URL`                                      | Yes      | Saleor GraphQL endpoint (already in `.env`)                                                                         |
| `STOREFRONT_URL`                               | Optional | Storefront base URL (defaults to `https://easytopick.in`)                                                           |
| `SEO_STUDIO_PORT`                              | Optional | Server port (defaults to `9010`)                                                                                    |
| `SEO_STUDIO_HOST`                              | Optional | Bind address (defaults to `127.0.0.1`; expose to another device only on a trusted network)                          |
| `ALLOWED_ORIGINS`                              | Optional | Comma-separated browser origins allowed to call the local API                                                       |
| `SALEOR_STAFF_EMAIL` / `SALEOR_STAFF_PASSWORD` | Optional | Enables 1-click `.env` login in the Connect Saleor modal                                                            |
| `GEMINI_API_KEY` or `OPENAI_API_KEY`           | Optional | Enables AI SEO & Blog generation (falls back to smart templates if unset)                                           |
| `SERPAPI_KEY`                                  | Optional | Enables live Google Trends `geo=IN` Top & Rising queries (falls back to Google Autocomplete + Trends link if unset) |
| `STOREFRONT_SEARCH_ANALYTICS_URL`              | Optional | JSON endpoint returning `{ topSearches, zeroResultSearches }`                                                       |
| `REVALIDATE_SECRET` / `INDEXNOW_KEY`           | Optional | Sent as headers when calling `/api/revalidate` and `/api/indexnow`                                                  |
| `GSC_SERVICE_ACCOUNT_JSON_PATH`                | Optional | Service account JSON path used for GSC and GA4 read-only reports                                                    |
| `GSC_SITE_URL`                                 | Optional | Search Console property (defaults to `sc-domain:easytopick.in`)                                                     |
| `GA4_PROPERTY_ID`                              | Optional | Numeric GA4 property ID; add the service account as a Viewer and enable the Analytics Data API                      |
| `GA4_CURRENCY_CODE`                            | Optional | Fallback currency for GA4 reports if the API response omits it (defaults to INR)                                    |
| `SERPAPI_LANGUAGE` / `SERPAPI_LOCATION`        | Optional | Rank-check locale settings (`gl=in` remains fixed)                                                                  |

## Operational notes

- Analytics supports 28, 90, and 365 day views. Saleor orders are paginated and bounded to the selected dates; non-INR revenue is shown in its original currency. GA4 reports Organic Search sessions, purchases, purchase revenue, and landing pages. GSC's normal reporting delay is reflected in the chosen date window.
- The crawler checks `robots.txt`, follows same-site sitemap indexes and URLs, honors disallow rules, validates redirect destinations against the storefront domain, and pins checked public IPs for connections. It is capped at 50 pages per run and reports progress; an interrupted server process drops the active job while preserving the last completed report.
- Backups include the SEO Studio JSON data files, keep the newest 30 snapshots, and can be restored from Settings. Restore automatically creates a safety backup first.
- Saleor sessions expire after eight hours and live only in server memory. Restarting the SEO Studio server ends active sessions.
- Cross-origin browser access is disabled except for this app's localhost origin. If the Saleor Dashboard running on port 9000 must call this API, add its exact origin to `ALLOWED_ORIGINS`.
- Data remains file-backed under `seo-trend-studio/data/`; this is suitable for a single local instance. A shared multi-user deployment should move job/history state to a transactional database before scaling it out.
