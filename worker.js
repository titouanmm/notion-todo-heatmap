// Notion Activity Chart: a Cloudflare Worker that serves a 20-week grid of completed Notion tasks.
// Secrets (npx wrangler secret put …): NOTION_TOKEN, NOTION_DB_ID, CHART_KEY (the page needs ?key=CHART_KEY).

const TZ = "Europe/Paris";
const DAY_START_HOUR = 4;
const WEEKS = 20;
const WEIGHTS = { I: 3, II: 2 }; // any other priority, or none: 1
const COLORS = ["#ebedf0", "#9be9a8", "#40c463", "#30a14e", "#216e39"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_MS = 86_400_000;

// A day runs from 04:00 to 04:00 Paris time (1 h off on the two DST-change nights).
const dayOf = (ms) => new Date(ms - DAY_START_HOUR * 3_600_000).toLocaleDateString("sv-SE", { timeZone: TZ });
// Day keys are YYYY-MM-DD, computed in UTC so no time zone can shift them.
const addDays = (key, n) => new Date(Date.parse(key) + n * DAY_MS).toISOString().slice(0, 10);
const monday = (key) => addDays(key, -((new Date(Date.parse(key)).getUTCDay() + 6) % 7));

async function fetchDays(env, since) {
  const days = new Map(); // day key -> { count, score }
  let cursor;
  do {
    const res = await fetch(`https://api.notion.com/v1/databases/${env.NOTION_DB_ID}/query`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.NOTION_TOKEN}`,
        "Notion-Version": "2022-06-28",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        filter: {
          and: [
            { property: "Status", status: { equals: "Completed" } },
            { timestamp: "last_edited_time", last_edited_time: { on_or_after: since } },
          ],
        },
        page_size: 100,
        start_cursor: cursor,
      }),
    });
    if (!res.ok) throw new Error(`Notion API ${res.status}: ${await res.text()}`);
    const data = await res.json();

    for (const page of data.results) {
      const key = dayOf(Date.parse(page.last_edited_time));
      const day = days.get(key) ?? { count: 0, score: 0 };
      day.count++;
      day.score += WEIGHTS[page.properties.Priority?.select?.name] ?? 1;
      days.set(key, day);
    }
    cursor = data.has_more ? data.next_cursor : undefined;
  } while (cursor);
  return days;
}

// Days with a task, counted back from today. One empty day is forgiven; a second one in a row
// ends the streak. An empty today is not over yet, so it is skipped.
function streak(past) {
  let i = past.length - 1;
  const todayEmpty = !past[i].count;
  if (todayEmpty) i--;
  const yesterdayEmpty = !past[i].count;
  let n = 0;
  let gap = 0;
  for (; i >= 0; i--) {
    if (past[i].count) { n++; gap = 0; } else if (++gap === 2) break;
  }
  const color = n === 0 ? "#c0392b" : todayEmpty && yesterdayEmpty ? "#cb9434" : "#1f2328";
  return { text: Math.min(n, 99), color }; // 2 digits at most, to keep the label column narrow
}

function page(days, start, today) {
  const cells = Array.from({ length: WEEKS * 7 }, (_, i) => {
    const key = addDays(start, i);
    return { key, future: key > today, ...(days.get(key) ?? { count: 0, score: 0 }) };
  });
  const past = cells.filter((c) => !c.future);
  const best = Math.max(1, ...past.map((c) => c.score));
  const { text, color } = streak(past);

  const months = [];
  for (let w = 0; w < WEEKS; w++) {
    const m = Number(addDays(start, w * 7).slice(5, 7)) - 1;
    if (months.at(-1)?.m === m) continue;
    if (months.length && w - months.at(-1).w < 3) months.pop(); // the names would overlap
    months.push({ w, m });
  }

  const cellHTML = (c, i) => {
    if (c.future) return '<div class="cell future"></div>';
    const date = new Date(Date.parse(c.key)).toLocaleDateString("fr-FR", {
      timeZone: "UTC", weekday: "short", day: "numeric", month: "short",
    });
    const what = c.count ? `${c.count} task${c.count > 1 ? "s" : ""} · weight ${c.score}` : "No activity";
    const level = Math.ceil((4 * c.score) / best);
    // A bubble is ~180 px wide: centred on the 3 first or 6 last columns, it would pass the chart's sides.
    const side = i < 21 ? " l" : i >= 98 ? " r" : "";
    return `<div class="cell${side}" tabindex="0" style="background:${COLORS[level]}"><span class="tip"><b>${what}</b> ${date}</span></div>`;
  };

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Activity</title>
<style>
  :root { --labels: 40px; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    background: #fff; color: #1f2328; padding: 16px;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif;
  }
  .months { position: relative; height: 20px; margin-left: var(--labels); font-size: 11px; color: #656d76; }
  .months span { position: absolute; }
  .grid { display: flex; width: fit-content; position: relative; }
  .labels {
    display: grid; grid-auto-rows: 13px; row-gap: 3px; align-items: center;
    width: var(--labels); flex-shrink: 0; font-size: 10px; color: #656d76;
  }
  .streak { font-size: 16px; font-weight: 700; white-space: nowrap; }
  .weeks { display: grid; grid-auto-flow: column; grid-template-rows: repeat(7, 13px); grid-auto-columns: 13px; gap: 3px; }
  .cell { position: relative; border-radius: 2.5px; border: 1px solid rgba(27,31,36,0.06); outline: none; }
  /* One bubble at a time: the cell under the pointer or finger wins over the last tapped (focused) one. */
  .cell:hover, .weeks:not(:has(.cell:hover)) .cell:focus { border-color: #0969da; }
  .cell.future { border: 1px dashed #d1d9e0; }
  .tip {
    display: none; position: absolute; bottom: calc(100% + 6px); left: 50%; transform: translateX(-50%);
    z-index: 1; pointer-events: none; white-space: nowrap; background: #fff; border: 1px solid #d1d9e0;
    border-radius: 8px; padding: 8px 12px; font-size: 12px; color: #656d76; box-shadow: 0 4px 16px rgba(0,0,0,.1);
  }
  .cell:hover .tip, .weeks:not(:has(.cell:hover)) .cell:focus .tip { display: block; }
  /* Edge columns: the bubble sticks to the chart's side (labels included). With no top/bottom set, it keeps the cell's height. */
  .l, .r { position: static; }
  .l .tip, .r .tip { bottom: auto; transform: translateY(calc(-100% - 7px)); }
  .l .tip { left: 0; }
  .r .tip { left: auto; right: 0; }
  .tip b { color: #1f2328; font-weight: 600; margin-right: 6px; }
</style>
</head>
<body>
<div class="months">${months.map((m) => `<span style="left:${m.w * 16}px">${MONTHS[m.m]}</span>`).join("")}</div>
<div class="grid">
  <div class="labels"><div>Mon</div><div></div><div>Wed</div><div></div><div>Fri</div><div></div><div class="streak" style="color:${color}">${text}&#x1F525;</div></div>
  <div class="weeks">${cells.map(cellHTML).join("")}</div>
</div>
</body>
</html>`;
}

const escapeHTML = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export default {
  async fetch(request, env) {
    if (!env.CHART_KEY || new URL(request.url).searchParams.get("key") !== env.CHART_KEY) {
      return new Response("Forbidden", { status: 403 });
    }
    const headers = { "Content-Type": "text/html;charset=UTF-8", "Cache-Control": "private, max-age=300" };
    const today = dayOf(Date.now());
    const start = addDays(monday(today), -(WEEKS - 1) * 7);
    try {
      return new Response(page(await fetchDays(env, start), start, today), { headers });
    } catch (err) {
      return new Response(
        `<!DOCTYPE html><body style="color:#d1242f;font-family:-apple-system,sans-serif;padding:20px">
<p>Error loading activity data:</p><pre>${escapeHTML(err.message)}</pre>
<p style="color:#656d76;margin-top:12px">Check the NOTION_TOKEN and NOTION_DB_ID secrets.</p></body>`,
        { status: 500, headers },
      );
    }
  },
};
