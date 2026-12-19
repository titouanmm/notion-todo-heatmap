// Notion Todo Heatmap: a Cloudflare Worker that serves a 20-week grid of completed Notion tasks.
// Secrets (npx wrangler secret put …): NOTION_TOKEN, NOTION_DB_ID, CHART_KEY (the page needs ?key=CHART_KEY).
// Settings: [vars] in wrangler.toml, described in the README.

const WEEKS = 20;
const DAY_MS = 86_400_000;

function settings(env) {
  return {
    tz: env.TIMEZONE || "UTC",
    dayStart: Number(env.DAY_START_HOUR || 0),
    doneProp: env.DONE_PROPERTY || "Status",
    doneValue: env.DONE_VALUE || "Done",
    dateProp: env.DATE_PROPERTY || "",
    weightProp: env.WEIGHT_PROPERTY || "",
    weights: JSON.parse(env.WEIGHTS || "{}"), // option name -> weight; any other option, or none: 1
    locale: env.LOCALE || "en-US",
    forgiven: Number(env.FORGIVEN_DAYS ?? 1),
  };
}

// A day runs from dayStart to dayStart in the time zone (1 h off on the two DST-change nights).
const dayOf = (ms, s) => new Date(ms - s.dayStart * 3_600_000).toLocaleDateString("sv-SE", { timeZone: s.tz });
// Day keys are YYYY-MM-DD, computed in UTC so no time zone can shift them.
const addDays = (key, n) => new Date(Date.parse(key) + n * DAY_MS).toISOString().slice(0, 10);
const monday = (key) => addDays(key, -((new Date(Date.parse(key)).getUTCDay() + 6) % 7));
const utcLabel = (key, locale, opts) => new Date(Date.parse(key)).toLocaleDateString(locale, { timeZone: "UTC", ...opts });

async function notion(env, path, body) {
  const res = await fetch(`https://api.notion.com/v1/${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${env.NOTION_TOKEN}`,
      "Notion-Version": "2022-06-28",
      "Content-Type": "application/json",
    },
    body: body && JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Notion API ${res.status}: ${await res.text()}`);
  return res.json();
}

// Reads the property types from the database, so a wrong name fails with the list of real ones.
function property(props, name, types) {
  const p = props[name];
  if (!p) throw new Error(`No property "${name}". The database has: ${Object.keys(props).join(", ")}.`);
  if (!types.includes(p.type)) throw new Error(`"${name}" is a ${p.type} property; expected ${types.join(" or ")}.`);
  return p.type;
}

async function fetchDays(env, s, since) {
  const { properties } = await notion(env, `databases/${env.NOTION_DB_ID}`);
  const doneType = property(properties, s.doneProp, ["status", "select", "checkbox"]);
  if (s.dateProp) property(properties, s.dateProp, ["date"]);
  if (s.weightProp) property(properties, s.weightProp, ["select"]);

  const done = { property: s.doneProp, [doneType]: { equals: doneType === "checkbox" ? true : s.doneValue } };
  const recent = s.dateProp
    ? { property: s.dateProp, date: { on_or_after: since } }
    : { timestamp: "last_edited_time", last_edited_time: { on_or_after: since } };

  const days = new Map(); // day key -> { count, score }
  let cursor;
  do {
    const data = await notion(env, `databases/${env.NOTION_DB_ID}/query`, {
      filter: { and: [done, recent] },
      page_size: 100,
      start_cursor: cursor,
    });
    for (const page of data.results) {
      const when = s.dateProp ? page.properties[s.dateProp].date.start : page.last_edited_time;
      const key = when.length === 10 ? when : dayOf(Date.parse(when), s); // a date without a time is the day itself
      const day = days.get(key) ?? { count: 0, score: 0 };
      day.count++;
      day.score += s.weights[page.properties[s.weightProp]?.select?.name] ?? 1;
      days.set(key, day);
    }
    cursor = data.has_more ? data.next_cursor : undefined;
  } while (cursor);
  return days;
}

// Days with a task, counted back from today. Up to `forgiven` empty days in a row are skipped;
// one more ends the streak. An empty today is not over yet, so it is skipped.
function streak(past, forgiven) {
  let i = past.length - 1;
  const todayEmpty = !past[i].count;
  if (todayEmpty) i--;
  let n = 0;
  let gap = 0;
  let lead = -1; // empty days between yesterday and the latest task
  for (; i >= 0; i--) {
    if (past[i].count) { if (lead < 0) lead = gap; n++; gap = 0; } else if (++gap > forgiven) break;
  }
  // Amber: if today stays empty, the streak ends tomorrow.
  const state = n === 0 ? "lost" : todayEmpty && lead === forgiven ? "warn" : "ok";
  return { text: Math.min(n, 99), state }; // 2 digits at most, to keep the label column narrow
}

function page(days, start, today, s) {
  const cells = Array.from({ length: WEEKS * 7 }, (_, i) => {
    const key = addDays(start, i);
    return { key, future: key > today, ...(days.get(key) ?? { count: 0, score: 0 }) };
  });
  const past = cells.filter((c) => !c.future);
  const best = Math.max(1, ...past.map((c) => c.score));
  const weighted = Boolean(s.weightProp);
  const { text, state } = streak(past, s.forgiven);

  const months = [];
  for (let w = 0; w < WEEKS; w++) {
    const key = addDays(start, w * 7);
    if (months.at(-1)?.key.slice(0, 7) === key.slice(0, 7)) continue;
    if (months.length && w - months.at(-1).w < 3) months.pop(); // the names would overlap
    months.push({ w, key });
  }
  const weekday = (i) => utcLabel(addDays(start, i), s.locale, { weekday: "short" }); // start is a Monday

  const cellHTML = (c, i) => {
    if (c.future) return '<div class="cell future"></div>';
    const date = utcLabel(c.key, s.locale, { weekday: "short", day: "numeric", month: "short" });
    const tasks = `${c.count} task${c.count > 1 ? "s" : ""}`;
    const what = !c.count ? "No activity" : weighted ? `${tasks} · weight ${c.score}` : tasks;
    const level = Math.ceil((4 * c.score) / best);
    // A bubble is ~180 px wide: centred on the 3 first or 6 last columns, it would pass the chart's sides.
    const side = i < 21 ? " l" : i >= 98 ? " r" : "";
    return `<div class="cell${side}" tabindex="0" style="background:var(--c${level})"><span class="tip"><b>${what}</b> ${date}</span></div>`;
  };

  return `<!DOCTYPE html>
<html lang="${s.locale.slice(0, 2)}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="color-scheme" content="light dark">
<title>Activity</title>
<style>
  /* Backgrounds match Notion's light and dark pages, so the embed blends in. */
  :root {
    --labels: 40px; --bg: #fff; --fg: #1f2328; --muted: #656d76; --line: #d1d9e0; --edge: rgba(27,31,36,.06);
    --c0: #ebedf0; --c1: #9be9a8; --c2: #40c463; --c3: #30a14e; --c4: #216e39;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #191919; --fg: #e6edf3; --muted: #8d96a0; --line: #3d444d; --edge: rgba(255,255,255,.05);
      --c0: #2a2a2a; --c1: #0e4429; --c2: #006d32; --c3: #26a641; --c4: #39d353;
    }
  }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    background: var(--bg); color: var(--fg); padding: 16px;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif;
  }
  .months { position: relative; height: 20px; margin-left: var(--labels); font-size: 11px; color: var(--muted); }
  .months span { position: absolute; }
  .grid { display: flex; width: fit-content; position: relative; }
  .labels {
    display: grid; grid-auto-rows: 13px; row-gap: 3px; align-items: center;
    width: var(--labels); flex-shrink: 0; font-size: 10px; color: var(--muted);
  }
  .streak { font-size: 16px; font-weight: 700; white-space: nowrap; color: var(--fg); }
  .streak.warn { color: #cb9434; }
  .streak.lost { color: #c0392b; }
  .weeks { display: grid; grid-auto-flow: column; grid-template-rows: repeat(7, 13px); grid-auto-columns: 13px; gap: 3px; }
  .cell { position: relative; border-radius: 2.5px; border: 1px solid var(--edge); outline: none; }
  /* One bubble at a time: the cell under the pointer or finger wins over the last tapped (focused) one. */
  .cell:hover, .weeks:not(:has(.cell:hover)) .cell:focus { border-color: #0969da; }
  .cell.future { border: 1px dashed var(--line); }
  .tip {
    display: none; position: absolute; bottom: calc(100% + 6px); left: 50%; transform: translateX(-50%);
    z-index: 1; pointer-events: none; white-space: nowrap; background: var(--bg); border: 1px solid var(--line);
    border-radius: 8px; padding: 8px 12px; font-size: 12px; color: var(--muted); box-shadow: 0 4px 16px rgba(0,0,0,.1);
  }
  .cell:hover .tip, .weeks:not(:has(.cell:hover)) .cell:focus .tip { display: block; }
  /* Edge columns: the bubble sticks to the chart's side (labels included). With no top/bottom set, it keeps the cell's height. */
  .l, .r { position: static; }
  .l .tip, .r .tip { bottom: auto; transform: translateY(calc(-100% - 7px)); }
  .l .tip { left: 0; }
  .r .tip { left: auto; right: 0; }
  .tip b { color: var(--fg); font-weight: 600; margin-right: 6px; }
</style>
</head>
<body>
<div class="months">${months.map((m) => `<span style="left:${m.w * 16}px">${utcLabel(m.key, s.locale, { month: "short" })}</span>`).join("")}</div>
<div class="grid">
  <div class="labels"><div>${weekday(0)}</div><div></div><div>${weekday(2)}</div><div></div><div>${weekday(4)}</div><div></div><div class="streak ${state}">${text}&#x1F525;</div></div>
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
    try {
      const s = settings(env);
      const today = dayOf(Date.now(), s);
      const start = addDays(monday(today), -(WEEKS - 1) * 7);
      return new Response(page(await fetchDays(env, s, start), start, today, s), { headers });
    } catch (err) {
      return new Response(
        `<!DOCTYPE html><body style="color:#d1242f;font-family:-apple-system,sans-serif;padding:20px">
<p>Error loading activity data:</p><pre style="white-space:pre-wrap">${escapeHTML(err.message)}</pre>
<p style="color:#656d76;margin-top:12px">Check the secrets and the settings in wrangler.toml (see the README).</p></body>`,
        { status: 500, headers },
      );
    }
  },
};
