import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.js";

const secrets = { CHART_KEY: "k", NOTION_TOKEN: "t", NOTION_DB_ID: "db" };
// The settings in wrangler.toml.
const env = {
  ...secrets, TIMEZONE: "Europe/Paris", DAY_START_HOUR: "4", LOCALE: "fr-FR",
  DONE_PROPERTY: "Status", DONE_VALUE: "Completed", WEIGHT_PROPERTY: "Priority", WEIGHTS: '{"I":3,"II":2}',
};
const schema = { Status: { type: "status" }, Priority: { type: "select" }, Done: { type: "checkbox" }, "Done on": { type: "date" } };
const SAT_18H = "2026-12-19T17:00:00Z"; // Saturday 19 Dec, 18:00 in Paris

// Fake Notion: serves the database schema, and the tasks two per page to exercise pagination.
async function render(tasks, { now = SAT_18H, key = "k", config = env } = {}) {
  const queries = [];
  Date.now = () => Date.parse(now);
  globalThis.fetch = async (url, { body }) => {
    if (!url.endsWith("/query")) return Response.json({ properties: schema });
    const query = JSON.parse(body);
    queries.push(query);
    const from = Number(query.start_cursor ?? 0);
    const results = tasks.slice(from, from + 2).map(([time, priority]) => ({
      last_edited_time: time,
      properties: { Priority: { select: priority ? { name: priority } : null }, "Done on": { date: { start: time } } },
    }));
    return Response.json({ results, has_more: from + 2 < tasks.length, next_cursor: String(from + 2) });
  };
  const res = await worker.fetch(new Request(`https://x/?key=${key}`), config);
  const html = await res.text();
  const [, state, streak] = html.match(/class="streak (\w+)">(\d+)/) ?? [];
  return { res, html, state, streak, queries };
}
const at = (day, hour = "11:00") => [`2026-12-${day}T${hour}:00Z`]; // 11:00 UTC = noon in Paris

test("one empty day is forgiven", async () => {
  const r = await render([at(19), at(18), at(16), at(15)]);
  assert.deepEqual([r.streak, r.state], ["4", "ok"]);
});

test("two empty days in a row end the streak", async () => {
  const r = await render([at(19), at(18), at(15)]);
  assert.equal(r.streak, "2");
});

test("an empty today does not break the streak", async () => {
  const safe = await render([at(18), at(17)]);
  assert.deepEqual([safe.streak, safe.state], ["2", "ok"]);
  const lastChance = await render([at(17), at(16)]); // yesterday empty: today must count
  assert.deepEqual([lastChance.streak, lastChance.state], ["2", "warn"]);
});

test("a task before 04:00 Paris counts for the day before", async () => {
  // 02:00 UTC on the 16th is 03:00 in Paris: it belongs to the 15th, so the 16th and 17th are empty.
  const r = await render([at(19), at(18), at(16, "02:00")]);
  assert.equal(r.streak, "2");
});

test("before 04:00 today is still the day before", async () => {
  const r = await render([at(18), at(17)], { now: "2026-12-20T01:00:00Z" }); // Sunday 02:00 in Paris
  assert.deepEqual([r.streak, r.state], ["2", "ok"]);
  assert.equal(r.html.match(/cell future/g).length, 1); // only Sunday
});

test("weights: I = 3, II = 2, others 1", async () => {
  const r = await render([[at(19)[0], "I"], [at(19)[0], "II"], [at(19)[0], "III"], at(19)]);
  assert.match(r.html, /<b>4 tasks · weight 7<\/b> sam\. 19 déc\./);
});

test("FORGIVEN_DAYS sets how many empty days in a row are skipped", async () => {
  const two = { ...env, FORGIVEN_DAYS: "2" };
  assert.equal((await render([at(19), at(16)], { config: two })).streak, "2");
  const last = await render([at(16)], { config: two }); // 17 and 18 empty: today must count
  assert.deepEqual([last.streak, last.state], ["1", "warn"]);
  const none = { ...env, FORGIVEN_DAYS: "0" };
  assert.equal((await render([at(19), at(18), at(16)], { config: none })).streak, "2");
});

test("a long streak shows 99", async () => {
  const days = Array.from({ length: 200 }, (_, i) => [new Date(Date.parse(SAT_18H) - i * 86_400_000).toISOString()]);
  const r = await render(days);
  assert.equal(r.streak, "99");
});

test("no tasks: an empty grid and a red 0", async () => {
  const r = await render([]);
  assert.deepEqual([r.streak, r.state], ["0", "lost"]);
  assert.equal(r.html.match(/class="cell/g).length, 140);
});

test("a wrong key is refused", async () => {
  const r = await render([], { key: "nope" });
  assert.equal(r.res.status, 403);
});

test("defaults: a checkbox, a date property, no weights, UTC, English", async () => {
  const config = { ...secrets, DONE_PROPERTY: "Done", DATE_PROPERTY: "Done on" };
  const r = await render([["2026-12-19"], ["2026-12-19"], ["2026-12-18"]], { config });
  assert.deepEqual(r.queries[0].filter.and[0], { property: "Done", checkbox: { equals: true } });
  assert.deepEqual(r.queries[0].filter.and[1], { property: "Done on", date: { on_or_after: "2026-08-03" } });
  assert.match(r.html, /<b>2 tasks<\/b> Sat, Dec 19/);
  assert.equal(r.streak, "2");
});

test("a wrong property name lists the real ones", async () => {
  const r = await render([], { config: { ...env, DONE_PROPERTY: "State" } });
  assert.equal(r.res.status, 500);
  assert.match(r.html, /No property "State"\. The database has: Status, Priority, Done, Done on\./);
});
