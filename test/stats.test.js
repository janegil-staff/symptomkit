// test/stats.test.js
//
// Statistics on a small headache diary where every expected number was
// worked out by hand (see the table), plus COPD measures, an endometriosis
// count, trends, triggers and a check that the monthly numbers add up.

import { test } from "node:test";
import assert from "node:assert/strict";
import { defineDiary, createLog, summarize, monthly, rolling, trend, triggers, addDays, eachDay, DiaryError } from "../src/index.js";

const headache = defineDiary({
  id: "headache",
  symptoms: [
    { id: "pain", type: "scale", scale: [0, 3] },
    { id: "nausea", type: "yes-no" },
    { id: "aura", type: "yes-no" },
  ],
  medications: [
    { id: "triptan", kind: "acute" },
    { id: "paracetamol", kind: "acute" },
    { id: "propranolol", kind: "preventive" },
  ],
  triggers: ["sleep", "stress", "alcohol", "weather"],
});

//  day  pain nausea aura  medicines                       triggers        symptom day?
//  01   0    no     no    propranolol                                     no
//  02   2    yes    no    triptan, propranolol            sleep           yes
//  03   — not filled in —                                                 unknown
//  04   1    no     no    paracetamol ×2                  stress          yes
//  05   0    no     no    propranolol                                     no
//  06   0    —      —     (only pain answered)                            no
//  07   3    yes    yes   triptan ×2                      alcohol, sleep  yes
//  08   — only a note —                                                   unknown
//  09   0    no     no                                                    no
//  10   2    no     no    triptan, paracetamol            sleep           yes
const no = { nausea: false, aura: false };
const log = createLog(headache, [
  { day: "2026-11-01", symptoms: { pain: 0, ...no }, medications: { propranolol: 1 } },
  { day: "2026-11-02", symptoms: { pain: 2, nausea: true, aura: false }, medications: { triptan: 1, propranolol: 1 }, triggers: ["sleep"] },
  { day: "2026-11-04", symptoms: { pain: 1, ...no }, medications: { paracetamol: 2 }, triggers: ["stress"] },
  { day: "2026-11-05", symptoms: { pain: 0, ...no }, medications: { propranolol: 1 } },
  { day: "2026-11-06", symptoms: { pain: 0 } },
  { day: "2026-11-07", symptoms: { pain: 3, nausea: true, aura: true }, medications: { triptan: 2 }, triggers: ["alcohol", "sleep"] },
  { day: "2026-11-08", note: "Travelling" },
  { day: "2026-11-09", symptoms: { pain: 0, ...no } },
  { day: "2026-11-10", symptoms: { pain: 2, ...no }, medications: { triptan: 1, paracetamol: 1 }, triggers: ["sleep"] },
]);

test("summary of ten days, checked by hand", () => {
  const s = summarize(log, { from: "2026-11-01", to: "2026-11-10", medicationLimit: { kinds: ["acute"], days: 10, per: 30 } });
  assert.equal(s.days, 10);
  assert.equal(s.filled, 9);
  assert.equal(s.complete, 7);
  assert.equal(s.coverage, 0.9);
  assert.equal(s.answered, 8); // the note-only day doesn't count
  assert.equal(s.enoughData, true);
  assert.deepEqual(s.warnings.map((w) => w.code), ["PARTIAL_ENTRIES"]);
  assert.deepEqual(s.symptomDays, { count: 4, of: 8, rate: 0.5, per30Days: 15 });
  assert.deepEqual(s.symptoms.pain, { type: "scale", answered: 8, days: 4, rate: 0.5, mean: 1, meanOnSymptomDays: 2, max: 3, counts: [4, 1, 2, 1] });
  assert.deepEqual(s.symptoms.nausea, { type: "yes-no", answered: 7, days: 2, rate: 0.2857 });
  assert.deepEqual(s.symptoms.aura, { type: "yes-no", answered: 7, days: 1, rate: 0.1429 });
  assert.deepEqual(s.medications, {
    triptan: { kind: "acute", days: 3, doses: 4 },
    paracetamol: { kind: "acute", days: 2, doses: 3 },
    propranolol: { kind: "preventive", days: 3, doses: 3 },
  });
  assert.deepEqual(s.medicationDaysByKind, { preventive: 3, acute: 4 });
  // 4 acute days in 9 filled-in days → 13.3 per 30 days, over the app's limit of 10.
  assert.deepEqual(s.medicationLimit, { days: 4, limit: 10, per: 30, scaled: 13.3, reached: true });
  assert.deepEqual(s.streaks, {
    longestSymptomFree: { length: 2, from: "2026-11-05", to: "2026-11-06" },
    longestWithSymptoms: { length: 1, from: "2026-11-02", to: "2026-11-02" },
    current: { symptoms: true, length: 1, from: "2026-11-10", to: "2026-11-10" },
  });
});

test("too few days or too many gaps: the numbers come with a warning", () => {
  const s = summarize(log, { from: "2026-11-01", to: "2026-11-30" });
  assert.equal(s.coverage, 0.3);
  assert.equal(s.enoughData, false);
  assert.deepEqual(s.warnings.map((w) => w.code), ["LOW_COVERAGE", "PARTIAL_ENTRIES"]);
  // per30Days is still from answered days only — never padded with gaps as good days.
  assert.equal(s.symptomDays.per30Days, 15);
  const empty = summarize(log, { from: "2026-10-01", to: "2026-10-31" });
  assert.deepEqual(empty.symptomDays, { count: 0, of: 0, rate: null, per30Days: null });
  assert.equal(empty.symptoms.pain.mean, null);
  assert.equal(empty.streaks.current, null);
  assert.deepEqual(empty.warnings.map((w) => w.code), ["LOW_COVERAGE", "FEW_DAYS"]);
});

test("monthly cuts the edge months to the period, and the months add up", () => {
  const months = monthly(log, { from: "2026-10-25", to: "2026-11-10" });
  assert.deepEqual(months.map((m) => [m.month, m.from, m.to, m.days, m.symptomDays.count]), [
    ["2026-10", "2026-10-25", "2026-10-31", 7, 0],
    ["2026-11", "2026-11-01", "2026-11-10", 10, 4],
  ]);
  assert.equal(months[0].enoughData, false);
  // A whole year of generated data: the months' counts sum to the year's.
  const big = createLog(headache);
  for (const [i, day] of eachDay("2025-01-01", "2025-12-31").entries()) {
    if (i % 5 === 3) continue; // some gaps
    big.set({ day, symptoms: { pain: (i * 7) % 4, nausea: i % 3 === 0, aura: false }, ...(i % 4 === 0 ? { medications: { triptan: 1 } } : {}) });
  }
  const year = summarize(big, { from: "2025-01-01", to: "2025-12-31" });
  const parts = monthly(big, { from: "2025-01-01", to: "2025-12-31" });
  assert.equal(parts.length, 12);
  for (const key of ["days", "filled", "answered"]) assert.equal(parts.reduce((n, m) => n + m[key], 0), year[key], key);
  assert.equal(parts.reduce((n, m) => n + m.symptomDays.count, 0), year.symptomDays.count);
  assert.equal(parts.reduce((n, m) => n + m.medications.triptan.doses, 0), year.medications.triptan.doses);
});

test("rolling: symptom days in a moving window, null when too little was answered", () => {
  assert.deepEqual(
    rolling(log, { from: "2026-11-01", to: "2026-11-05", window: 3, minDays: 2 }),
    [
      { day: "2026-11-01", value: null, answered: 1 },
      { day: "2026-11-02", value: 0.5, answered: 2 },
      { day: "2026-11-03", value: 0.5, answered: 2 },
      { day: "2026-11-04", value: 1, answered: 2 },
      { day: "2026-11-05", value: 0.5, answered: 2 },
    ],
  );
  assert.deepEqual(
    rolling(log, { from: "2026-11-06", to: "2026-11-10", window: 3, minDays: 2, symptom: "pain" }).map((r) => r.value),
    [0.33, 1, 1.5, 1.5, 1],
  );
  assert.throws(() => rolling(log, { from: "2026-11-01", to: "2026-11-05", symptom: "nausea" }), /scale or count/);
});

test("triggers: same day and next day, with enough data on both sides", () => {
  const sameDay = triggers(log, { from: "2026-11-01", to: "2026-11-10", minDays: 1 });
  assert.deepEqual(
    sameDay.map((t) => [t.id, t.daysWith, t.symptomDaysWith, t.rateWith, t.daysWithout, t.symptomDaysWithout, t.rateWithout, t.difference, t.enoughData]),
    [
      ["sleep", 3, 3, 1, 5, 1, 0.2, 0.8, true],
      ["alcohol", 1, 1, 1, 7, 3, 0.4286, 0.5714, true],
      ["stress", 1, 1, 1, 7, 3, 0.4286, 0.5714, true],
      ["weather", 0, 0, null, 8, 4, 0.5, null, false],
    ],
  );
  // With the default of 5 days on each side, nothing here is enough to say anything.
  assert.equal(triggers(log, { from: "2026-11-01", to: "2026-11-10" }).every((t) => !t.enoughData), true);
  // Next day: stress on the 4th, no headache on the 5th.
  const nextDay = triggers(log, { from: "2026-11-01", to: "2026-11-10", lag: 1, minDays: 1 });
  const stress = nextDay.find((t) => t.id === "stress");
  assert.deepEqual([stress.daysWith, stress.rateWith, stress.daysWithout, stress.rateWithout, stress.difference], [1, 0, 5, 0.6, -0.6]);
  assert.equal(nextDay.find((t) => t.id === "alcohol").daysWith, 0); // the day after was only a note
  assert.throws(() => triggers(log, { from: "2026-11-01", to: "2026-11-10", lag: 2 }), /lag/);
});

test("a trigger that really does come before symptoms stands out", () => {
  const big = createLog(headache);
  for (const [i, day] of eachDay("2026-01-01", "2026-06-30").entries()) {
    const wine = i % 9 === 0;
    const yesterdayWine = i > 0 && (i - 1) % 9 === 0;
    big.set({ day, symptoms: { pain: yesterdayWine || i % 10 === 5 ? 2 : 0, ...no }, triggers: wine ? ["alcohol"] : i % 4 === 0 ? ["stress"] : [] });
  }
  const [top, ...rest] = triggers(big, { from: "2026-01-01", to: "2026-06-30", lag: 1 });
  assert.equal(top.id, "alcohol");
  assert.equal(top.rateWith, 1);
  assert.ok(top.enoughData);
  assert.ok(rest.every((t) => (t.difference ?? 0) < 0.2));
});

test("trend: this month against the months before", () => {
  const big = createLog(headache);
  for (const [i, day] of eachDay("2026-08-01", "2026-10-31").entries()) big.set({ day, symptoms: { pain: i % 3 === 0 ? 2 : 0, ...no } });
  for (const [i, day] of eachDay("2026-11-01", "2026-11-30").entries()) big.set({ day, symptoms: { pain: i % 6 === 0 ? 2 : 0, ...no } });
  const t = trend(big, { month: "2026-11" });
  // 31 symptom days in 92 → 10.1 per 30; then 5 in 30 → 5.0.
  assert.deepEqual(t, {
    month: "2026-11",
    against: 3,
    current: { from: "2026-11-01", to: "2026-11-30", per30Days: 5, enoughData: true },
    baseline: { from: "2026-08-01", to: "2026-10-31", per30Days: 10.1, enoughData: true },
    change: -5.1,
    direction: "better",
  });
  assert.equal(trend(big, { month: "2026-11", tolerance: 6 }).direction, "same");
  assert.equal(trend(big, { month: "2026-08" }).direction, "unknown"); // nothing before August
  assert.equal(trend(big, { month: "2026-12" }).direction, "unknown"); // nothing in December
  // Part-way through a month: count only up to today.
  for (const day of eachDay("2026-12-01", "2026-12-09")) big.set({ day, symptoms: { pain: 0, ...no } });
  assert.equal(trend(big, { month: "2026-12" }).direction, "unknown", "22 days still to come look like gaps");
  const soFar = trend(big, { month: "2026-12", to: "2026-12-09" });
  assert.deepEqual([soFar.current.to, soFar.current.per30Days, soFar.direction], ["2026-12-09", 0, "better"]);
  assert.throws(() => trend(big, { month: "2026-12", to: "2026-11-30" }), /in or after 2026-12/);
});

test("measures and counts: COPD peak flow, endometriosis pain episodes", () => {
  const copd = defineDiary({
    id: "copd",
    symptoms: [{ id: "breathless", scale: [0, 4], countsFrom: 2 }],
    measures: [{ id: "peak-flow", min: 50, max: 900 }, { id: "temperature", min: 34, max: 43, decimals: 1 }],
  });
  const c = createLog(copd, [
    { day: "2026-12-01", symptoms: { breathless: 1 }, measures: { "peak-flow": 300, temperature: 37.2 } },
    { day: "2026-12-02", symptoms: { breathless: 2 }, measures: { "peak-flow": 320 } },
    { day: "2026-12-03", measures: { "peak-flow": 310, temperature: 38.1 } },
    { day: "2026-12-04", measures: { "peak-flow": 280 } },
  ]);
  const s = summarize(c, { from: "2026-12-01", to: "2026-12-04" });
  assert.deepEqual(s.measures["peak-flow"], {
    count: 4, mean: 302.5, median: 305, min: 280, max: 320,
    first: { day: "2026-12-01", value: 300 }, last: { day: "2026-12-04", value: 280 },
  });
  assert.equal(s.measures.temperature.mean, 37.65);
  assert.deepEqual(s.symptomDays, { count: 1, of: 2, rate: 0.5, per30Days: 15 }); // 1 doesn't count on this scale

  const endo = defineDiary({ id: "endo", symptoms: [{ id: "episodes", type: "count", max: 20 }] });
  const e = createLog(endo, [0, 2, 3].map((n, i) => ({ day: addDays("2026-12-01", i), symptoms: { episodes: n } })));
  assert.deepEqual(summarize(e, { from: "2026-12-01", to: "2026-12-03" }).symptoms.episodes, {
    type: "count", answered: 3, days: 2, rate: 0.6667, total: 5, meanPerDay: 1.67, max: 3,
  });
});

test("bad periods are refused", () => {
  assert.throws(() => summarize(log, { from: "2026-11-10", to: "2026-11-01" }), (e) => e instanceof DiaryError && /after/.test(e.message));
  assert.throws(() => summarize(log, { from: "2026-11", to: "2026-11-30" }), /YYYY-MM-DD/);
  assert.throws(() => trend(log, { month: "2026-13" }), /month/);
  assert.throws(() => summarize(log, { from: "2026-11-01", to: "2026-11-10", medicationLimit: { days: 0 } }), /medicationLimit/);
});

test("ten years of entries summarise quickly", () => {
  const big = createLog(headache);
  for (const [i, day] of eachDay("2016-01-01", "2025-12-31").entries()) {
    big.set({ day, symptoms: { pain: i % 4, ...no }, triggers: i % 6 === 0 ? ["sleep"] : [] });
  }
  const t = performance.now();
  summarize(big, { from: "2016-01-01", to: "2025-12-31" });
  monthly(big, { from: "2016-01-01", to: "2025-12-31" });
  triggers(big, { from: "2016-01-01", to: "2025-12-31", lag: 1 });
  rolling(big, { from: "2025-01-01", to: "2025-12-31", window: 28 });
  assert.ok(performance.now() - t < 3000);
});
