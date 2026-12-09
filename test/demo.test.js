// test/demo.test.js
//
// The demo's three diaries and sample data: valid, the same every time, and
// telling the truth — the triggers built in to matter come out as patterns,
// the ones that are noise don't.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createLog, summarize, triggers, trend, buildReport, renderReport, toFhir, fromFhir, daysBetween, addDays } from "../src/index.js";
import { DIARIES, sampleEntries, labelsOf } from "../examples/demo/diaries.js";

const today = "2026-12-09";

test("sample data is valid for all three diaries, and the same every time", () => {
  for (const kind of Object.keys(DIARIES)) {
    const entries = sampleEntries(kind, today);
    const { diary } = DIARIES[kind];
    for (const e of entries) assert.deepEqual(diary.check(e), [], `${kind} ${e.day}`);
    assert.deepEqual(sampleEntries(kind, today), entries);
    assert.notDeepEqual(sampleEntries(kind, today, 7), entries, "another seed, another diary");
    const log = createLog(diary, entries);
    assert.ok(daysBetween(log.last, today) >= 0 && daysBetween(log.last, today) < 5, `${kind} ends near today`);
    assert.ok(log.size > 110 && log.size < 130, `${kind}: ${log.size} of 130 days, some left out`);
  }
});

test("built-in triggers show up as patterns; noise doesn't", () => {
  const expected = { headache: ["sleep", "stress"], copd: ["cold", "infection"], endometriosis: ["period"] };
  for (const [kind, real] of Object.entries(expected)) {
    const log = createLog(DIARIES[kind].diary, sampleEntries(kind, today));
    // Over the whole sample, and over the demo's "last 90 days" view.
    for (const from of [log.first, addDays(today, -89)]) {
      const found = triggers(log, { from, to: today })
        .filter((t) => t.enoughData && t.pValue < 0.05 && t.difference > 0)
        .map((t) => t.id);
      for (const id of real) assert.ok(found.includes(id), `${kind} from ${from}: ${id} should be found (got ${found.join(", ")})`);
    }
  }
  const headache = createLog(DIARIES.headache.diary, sampleEntries("headache", today));
  for (const from of [headache.first, addDays(today, -89)]) {
    const noise = triggers(headache, { from, to: today }).filter((t) => ["alcohol", "screen"].includes(t.id));
    assert.ok(noise.every((t) => !(t.pValue < 0.05 && t.difference > 0)), "alcohol and screen time have no effect in the sample");
  }
});

test("the demo's trend has data on both sides", () => {
  const log = createLog(DIARIES.headache.diary, sampleEntries("headache", today));
  const lastMonth = trend(log, { month: "2026-11" });
  assert.notEqual(lastMonth.direction, "unknown");
  assert.notEqual(trend(log, { month: "2026-12", to: today }).direction, "unknown");
});

test("every diary goes through the report and FHIR", () => {
  for (const kind of Object.keys(DIARIES)) {
    const { diary } = DIARIES[kind];
    const log = createLog(diary, sampleEntries(kind, today));
    const report = buildReport(log, { from: "2026-08-12", to: today });
    assert.ok(report.summary.enoughData, kind);
    assert.match(renderReport(report, { locale: "nb", labels: labelsOf(diary) }), /Symptomdagbok/);
    const { entries, problems } = fromFhir(diary, JSON.parse(JSON.stringify(toFhir(log, { labels: labelsOf(diary) }))));
    assert.deepEqual(problems, []);
    assert.deepEqual(entries, log.entries());
    assert.ok(summarize(log, { from: log.first, to: log.last }).symptomDays.count > 5);
  }
});
