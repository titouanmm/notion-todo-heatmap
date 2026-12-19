import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.js";

const env = { CHART_KEY: "k", NOTION_TOKEN: "t", NOTION_DB_ID: "db" };
const SAT_18H = "2026-12-19T17:00:00Z"; // Saturday 19 Dec, 18:00 in Paris

// Fake Notion: serves the tasks two per page, to exercise pagination.
async function render(tasks, now = SAT_18H, key = "k") {
  Date.now = () => Date.parse(now);
  globalThis.fetch = async (_url, { body }) => {
    const from = Number(JSON.parse(body).start_cursor ?? 0);
    const results = tasks.slice(from, from + 2).map(([time, priority]) => ({
      last_edited_time: time,
      properties: { Priority: { select: priority ? { name: priority } : null } },
    }));
    return Response.json({ results, has_more: from + 2 < tasks.length, next_cursor: String(from + 2) });
  };
  const res = await worker.fetch(new Request(`https://x/?key=${key}`), env);
  const html = await res.text();
  const [, color, streak] = html.match(/class="streak[^"]*" style="color:(#\w+)">([^<]+)</) ?? [];
  return { res, html, color, streak };
}
const at = (day, hour = "11:00") => [`2026-12-${day}T${hour}:00Z`]; // 11:00 UTC = noon in Paris
const BLACK = "#1f2328", AMBER = "#cb9434", RED = "#c0392b";

test("one empty day is forgiven", async () => {
  const r = await render([at(19), at(18), at(16), at(15)]);
  assert.deepEqual([r.streak, r.color], ["4", BLACK]);
});

test("two empty days in a row end the streak", async () => {
  const r = await render([at(19), at(18), at(15)]);
  assert.equal(r.streak, "2");
});

test("an empty today does not break the streak", async () => {
  const safe = await render([at(18), at(17)]);
  assert.deepEqual([safe.streak, safe.color], ["2", BLACK]);
  const lastChance = await render([at(17), at(16)]); // yesterday empty: today must count
  assert.deepEqual([lastChance.streak, lastChance.color], ["2", AMBER]);
});

test("a task before 04:00 Paris counts for the day before", async () => {
  // 02:00 UTC on the 16th is 03:00 in Paris: it belongs to the 15th, so the 16th and 17th are empty.
  const r = await render([at(19), at(18), at(16, "02:00")]);
  assert.equal(r.streak, "2");
});

test("before 04:00 today is still the day before", async () => {
  const r = await render([at(18), at(17)], "2026-12-20T01:00:00Z"); // Sunday 02:00 in Paris
  assert.deepEqual([r.streak, r.color], ["2", BLACK]);
  assert.equal(r.html.match(/cell future/g).length, 1); // only Sunday
});

test("weights: I = 3, II = 2, others 1", async () => {
  const r = await render([[at(19)[0], "I"], [at(19)[0], "II"], [at(19)[0], "III"], at(19)]);
  assert.match(r.html, /title="4 tasks · weight 7 · sam\. 19 déc\."/);
});

test("a streak that reaches the first day of the grid gets a +", async () => {
  const days = Array.from({ length: 200 }, (_, i) => [new Date(Date.parse(SAT_18H) - i * 86_400_000).toISOString()]);
  const r = await render(days);
  assert.equal(r.streak, "139+"); // Mon 3 Aug to Sat 19 Dec
});

test("no tasks: an empty grid and a red 0", async () => {
  const r = await render([]);
  assert.deepEqual([r.streak, r.color], ["0", RED]);
  assert.equal(r.html.match(/class="cell/g).length, 140);
});

test("a wrong key is refused", async () => {
  const r = await render([], SAT_18H, "nope");
  assert.equal(r.res.status, 403);
});
