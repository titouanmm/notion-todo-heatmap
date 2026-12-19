# Notion Todo Heatmap

A Cloudflare Worker that serves a 20-week, GitHub-style heatmap of completed Notion tasks with a streak badge, as one HTML page with no JavaScript. Its settings and counting rules live in [README.md](README.md) only.

| Task | Go to | Read |
|---|---|---|
| Counting, streak, look of the chart | `worker.js` | `fetchDays()`, `streak()`, the CSS in `page()` |
| Settings | `wrangler.toml` `[vars]`, `settings()` in `worker.js` | README "Settings" |
| Tests | `test.mjs` | `npm test` (fake Notion, fixed clock) |
| Secrets | CLI only | `npx wrangler secret put NOTION_TOKEN` (also `NOTION_DB_ID`, `CHART_KEY`) |
| Deploy | CLI only | The author's worker: `npx wrangler deploy -c wrangler.local.toml` (git-ignored, his settings). Plain `wrangler deploy` would replace them with the defaults |

## Rules

- No runtime npm dependency: Workers deploy one file. `wrangler` is a dev dependency only.
- Never put secrets in a file. The page URL holds `CHART_KEY`, so responses stay `Cache-Control: private`.
- A new setting changes the README table in the same commit.
- Run `npm test` before a deploy; change the Notion query only with the pagination test passing.
