# Notion Todo Heatmap

**Your Notion productivity on your iPhone home screen.** A GitHub-style heatmap and streak of the tasks you complete, seen every time you unlock your phone, and in your Notion page.

<p>
  <img src="docs/home-screen.png" alt="The heatmap as a widget on an iPhone home screen" width="32%">
  <img src="docs/notion.png" alt="The same heatmap embedded above a Notion task database" width="66%">
</p>

- **Outside Notion.** A Notion template only shows when you open Notion. This is a web page, so it also works as a home-screen widget, where a streak actually pulls you back.
- **Nothing to log.** It reads the task database you already use. Tick a task done; the day turns green.
- **A streak 🔥 that forgives** empty days (1 by default), and turns amber when today is your last chance.
- Optional weights for important tasks, light and dark mode, your time zone and language. Free on Cloudflare, ~200 lines, no dependencies.

## Setup (about 5 minutes)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/titouanmm/notion-todo-heatmap)

The button asks for the secrets of steps 1 and 2 and every [setting](#settings) on one page, then deploys: skip to step 4. By hand:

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
4. **Show it.** Open `https://notion-todo-heatmap.<you>.workers.dev/?key=<CHART_KEY>`. If a setting is wrong, the page tells you which property names your database has.
   - **Notion:** type `/embed` on your page and paste the URL.
   - **iPhone:** add a web widget with an app such as Web Widget and paste the URL.

## Settings

Set them under `[vars]` in `wrangler.toml`, or on the deploy button's page. The defaults fit Notion's default task template.

| Setting | Default | What it does |
|---|---|---|
| `DONE_PROPERTY` | `Status` | The name of the column that marks a task done: a status, select or checkbox column |
| `DONE_VALUE` | `Done` | The option in that column that means done, e.g. `Completed` (not used for a checkbox) |
| `DATE_PROPERTY` | *(none)* | A date property that holds the day a task was done. Without it, a task counts on the day it was last edited |
| `WEIGHT_PROPERTY` | *(none)* | A select column that makes some tasks count more, e.g. `Priority`. Without it, every task counts 1 |
| `WEIGHTS` | `{}` | The weight of each option, e.g. `{"High": 3, "Medium": 2}`. Other options count 1 |
| `FORGIVEN_DAYS` | `1` | How many empty days in a row the streak forgives. `0` = a strict streak |
| `TIMEZONE` | `UTC` | Your [time zone](https://en.wikipedia.org/wiki/List_of_tz_database_time_zones), e.g. `America/New_York` |
| `DAY_START_HOUR` | `0` | The hour your day starts. `4` puts work done at 2 a.m. on the day before |
| `LOCALE` | `en-US` | The language of the month, weekday and date labels, e.g. `fr-FR` |

## How it counts

- A day's colour is its weight compared to your best day in the 20 weeks.
- The streak counts days with at least one task, back from today. `FORGIVEN_DAYS` empty days in a row are skipped; one more ends it. An empty today never breaks it, but the number turns amber when today is the last day to save it.
- With no `DATE_PROPERTY`, editing an old completed task moves it to today. Add a date property (Notion automations can fill it when the status changes) if that matters to you.
- The page is cached for 5 minutes.

## Development

`npm test` runs the tests against a fake Notion with a fixed clock. `npx wrangler dev` serves the page locally, with the secrets in a `.dev.vars` file (see `.dev.vars.example`).

Hope this helps!

## License

[MIT](LICENSE)
