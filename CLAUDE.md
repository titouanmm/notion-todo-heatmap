# Notion Activity Chart

A Cloudflare Worker that reads the completed tasks of a Notion Todo database and serves a 20-week, GitHub-style activity grid with a streak badge, as one HTML page with no JavaScript. Shown in a Notion embed and an iPhone "Web Widget".

| Task | Go to | Read |
|---|---|---|
| Weights, colours, time zone, day start, grid length | `worker.js` | the constants at the top |
| Streak rule | `worker.js` | `streak()` |
| Look of the chart | `worker.js` | the CSS in `page()` |
| Tests | `test.mjs` | `npm test` (fake Notion, fixed clock) |
| Secrets | CLI only | `npx wrangler secret put NOTION_TOKEN` (also `NOTION_DB_ID`, `CHART_KEY`) |
| Deploy | CLI only | `npx wrangler deploy` |

## Rules

- A task counts on the day of its **Last edited time**, in Paris time, where a day starts at 04:00. Editing an old completed task moves it to the edit day: accepted.
- Streak: days with a task, counted back from today. One empty day is forgiven; two in a row end it. An empty today never breaks it. Amber = today and yesterday empty.
- No runtime npm dependency: Workers deploy one file. `wrangler` is a dev dependency only.
- Never put secrets in a file. The page URL holds `CHART_KEY`, so responses stay `Cache-Control: private`.
- Run `npm test` before a deploy; change the Notion query only with the pagination test passing.
