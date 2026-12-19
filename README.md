# Notion Heatmap

A GitHub-style heatmap of the tasks you complete in Notion, with a streak counter. It runs as one small Cloudflare Worker (free plan) and shows inside your Notion page or as an iPhone widget.

<p>
  <img src="docs/notion.png" alt="The heatmap embedded above a Notion task database" width="66%">
  <img src="docs/iphone.png" alt="The same heatmap in the Notion iPhone app" width="32%">
</p>

- 20 weeks of days, coloured by how much you got done. Tap or hover a day to see its tasks.
- A streak 🔥 that forgives one empty day, and turns amber when today is your last chance.
- Light and dark mode. No JavaScript on the page, no dependencies, ~200 lines.

## Setup (about 5 minutes)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/titouanmm/notion-heatmap)

The button does steps 3 and 4 for you. By hand:

1. **Notion token.** Create an [internal integration](https://www.notion.so/profile/integrations) and copy its secret. Open your task database, then **••• → Connections**, and add the integration.
2. **Database ID.** Copy the 32 characters in the database's URL, before `?v=`.
3. **Deploy.** Clone this repo, set the [settings](#settings) in `wrangler.toml` to match your database, then:
   ```sh
   npm install
   npx wrangler secret put NOTION_TOKEN   # step 1
   npx wrangler secret put NOTION_DB_ID   # step 2
   npx wrangler secret put CHART_KEY      # any random string: it keeps your page private
   npx wrangler deploy
   ```
4. **Show it.** Open `https://notion-heatmap.<you>.workers.dev/?key=<CHART_KEY>`. If a setting is wrong, the page tells you which property names your database has.
   - **Notion:** type `/embed` on your page and paste the URL.
   - **iPhone:** add a web widget with an app such as Web Widget and paste the URL.

## Settings

Set them under `[vars]` in `wrangler.toml`. The file in this repo holds the author's setup as an example.

| Setting | Default | What it does |
|---|---|---|
| `DONE_PROPERTY` | `Status` | The property that marks a task done: a status, select or checkbox |
| `DONE_VALUE` | `Done` | The option that means done (not used for a checkbox) |
| `DATE_PROPERTY` | *(none)* | A date property that holds the day a task was done. Without it, a task counts on the day it was last edited |
| `WEIGHT_PROPERTY` | *(none)* | A select property that makes some tasks count more, e.g. `Priority` |
| `WEIGHTS` | `{}` | The weight of each option, e.g. `{"High": 3, "Medium": 2}`. Other options count 1 |
| `TIMEZONE` | `UTC` | Your [time zone](https://en.wikipedia.org/wiki/List_of_tz_database_time_zones), e.g. `America/New_York` |
| `DAY_START_HOUR` | `0` | The hour your day starts. `4` puts work done at 2 a.m. on the day before |
| `LOCALE` | `en-US` | The language of the month, weekday and date labels, e.g. `fr-FR` |

## How it counts

- A day's colour is its weight compared to your best day in the 20 weeks.
- The streak counts days with at least one task, back from today. One empty day is forgiven; two in a row end it. An empty today never breaks it, but the number turns amber when yesterday was empty too.
- With no `DATE_PROPERTY`, editing an old completed task moves it to today. Add a date property (Notion automations can fill it when the status changes) if that matters to you.
- The page is cached for 5 minutes.

## Development

`npm test` runs the tests against a fake Notion with a fixed clock. `npx wrangler dev` serves the page locally, with the secrets in a `.dev.vars` file (see `.dev.vars.example`).

## License

[MIT](LICENSE)
