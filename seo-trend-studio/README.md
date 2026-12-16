# SEO & Trend Studio (EasyToPick.in)

All-in-one India (`geo=IN`) Keyword Research, Google Autocomplete & Trends Explorer, AI SEO & Blog Outline Generator, and 1-Click Saleor PDP Publisher for **easytopick.in**.

## Quick Start

```bash
pnpm run start:seo-studio
```

Open **http://localhost:9010** in your browser.

## Environment Variables (`.env` in repo root)

| Variable | Required | Description |
| --- | --- | --- |
| `API_URL` | Yes | Saleor GraphQL endpoint (already in `.env`) |
| `STOREFRONT_URL` | Optional | Storefront base URL (defaults to `https://easytopick.in`) |
| `SEO_STUDIO_PORT` | Optional | Server port (defaults to `9010`) |
| `SALEOR_STAFF_EMAIL` / `SALEOR_STAFF_PASSWORD` | Optional | Enables 1-click `.env` login in the Connect Saleor modal |
| `GEMINI_API_KEY` or `OPENAI_API_KEY` | Optional | Enables AI SEO & Blog generation (falls back to smart templates if unset) |
| `SERPAPI_KEY` | Optional | Enables live Google Trends `geo=IN` Top & Rising queries (falls back to Google Autocomplete + Trends link if unset) |
| `STOREFRONT_SEARCH_ANALYTICS_URL` | Optional | JSON endpoint returning `{ topSearches, zeroResultSearches }` |
| `REVALIDATE_SECRET` / `INDEXNOW_KEY` | Optional | Sent as headers when calling `/api/revalidate` and `/api/indexnow` |
