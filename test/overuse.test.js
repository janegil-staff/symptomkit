// test/overuse.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { defineDiary, createLog, medicationOveruse, monthRange, addMonths, addDays, DiaryError } from "../src/index.js";

const diary = defineDiary({
  id: "headache",
  symptoms: [{ id: "pain", type: "scale", scale: [0, 3] }],
  medications: [
    { id: "suma", kind: "acute", atc: "N02CC01" },
    { id: "riza", kind: "acute", atc: "N02CC04" },
    { id: "ergo", kind: "acute", atc: "N02CA02" },
    { id: "ibux", kind: "acute", atc: "M01AE01" },
    { id: "asa", kind: "acute", atc: "N02BA01" },
    { id: "para", kind: "acute", atc: "N02BE01" },
    { id: "metamizole", kind: "acute", atc: "N02BB02" },
    { id: "oxy", kind: "acute", atc: "N02AA05" },
    { id: "paralgin", kind: "acute", atc: "N02AJ06" },
    { id: "other", kind: "acute", class: "other" },
    { id: "prop", kind: "preventive" },
  ],
});

/**
 * A log where each month gets the given medication days. Each plan lists, per
 * medication id, on how many days (from the 1st, or from `from`) it was taken.
 * @param {string} last last month
 * @param {Array<{ meds?: Record<string, number | [number, number]>, headache?: number, recorded?: number }>} plan oldest month first
 */
function build(last, plan) {
  const log = createLog(diary);
  plan.forEach((p, i) => {
    const month = addMonths(last, i - plan.length + 1);
    const { first, days } = monthRange(month);
    const recorded = p.recorded ?? days;
    for (let d = 0; d < recorded; d++) {
      const day = addDays(first, d);
      /** @type {Record<string, number>} */
      const medications = {};
      for (const [id, spec] of Object.entries(p.meds ?? {})) {
        const [from, n] = Array.isArray(spec) ? spec : [0, spec];
        if (d >= from && d < from + n) medications[id] = 1;
      }
      log.set({ day, symptoms: { pain: d < (p.headache ?? 0) ? 2 : 0 }, medications });
    }
  });
  return log;
}

const rule = (/** @type {any} */ r, /** @type {string} */ id) => r.rules.find((/** @type {any} */ x) => x.id === id);

test("limits: 9 days is below, 10 is at — and 14 / 15 for the non-opioid painkillers", () => {
  const r = medicationOveruse(build("2026-11", [{ meds: { suma: 9, para: 14, oxy: 9 } }, { meds: { suma: 10, para: 15, oxy: 10 } }]), {
    month: "2026-11",
    months: 2,
  });
  assert.deepEqual(rule(r, "triptan").reached, [false, true]);
  assert.deepEqual(rule(r, "paracetamol").reached, [false, true]);
  assert.deepEqual(rule(r, "opioid").reached, [false, true]);
  assert.deepEqual(rule(r, "triptan").days, [9, 10]);
  assert.deepEqual(rule(r, "paracetamol").days, [14, 15]);
});

test("medication days, not doses: two triptans or two doses on one day count once", () => {
  const log = createLog(diary);
  for (let d = 0; d < 30; d++) {
    const day = addDays("2026-11-01", d);
    log.set({ day, symptoms: { pain: 0 }, medications: d < 6 ? { suma: 3, riza: 2 } : d < 9 ? { suma: 1 } : {} });
  }
  const r = medicationOveruse(log, { month: "2026-11", months: 1 });
  assert.deepEqual(rule(r, "triptan").days, [9]);
  assert.deepEqual(r.months[0].classDays.triptan, 9);
  assert.deepEqual(r.counted.triptan, ["suma", "riza"]);
});

test("all non-opioid painkillers count together, even when none reaches 15 alone", () => {
  // paracetamol on days 1–8, ibuprofen on 9–16: 16 days together; aspirin on 1–5 adds no new days
  const r = medicationOveruse(build("2026-11", [{ meds: { para: [0, 8], ibux: [8, 8], asa: [0, 5] } }]), { month: "2026-11", months: 1 });
  assert.deepEqual(rule(r, "paracetamol").reached, [false]);
  assert.deepEqual(rule(r, "nsaid").days, [13]); // ibuprofen and aspirin are both NSAIDs: days 1–5 and 9–16
  assert.deepEqual(rule(r, "nsaid").reached, [false]);
  assert.deepEqual(rule(r, "non-opioid").days, [16]);
  assert.deepEqual(rule(r, "non-opioid").reached, [true]);
  assert.equal(rule(r, "non-opioid").ichd, "8.2.3");
});

test("several classes together: 10 days in total, only when no single limit is reached", () => {
  const r = medicationOveruse(
    build("2026-11", [
      { meds: { suma: [0, 6], oxy: [6, 5] } }, // 11 days together, each class below its limit
      { meds: { suma: [0, 10], oxy: [10, 5] } }, // the triptan limit is reached: not counted as "several"
      { meds: { suma: [0, 4], oxy: [4, 4] } }, // 8 days together: below
    ]),
    { month: "2026-11", months: 3 },
  );
  assert.deepEqual(rule(r, "multiple").days, [11, 15, 8]);
  assert.deepEqual(rule(r, "multiple").reached, [true, false, false]);
  assert.deepEqual(rule(r, "triptan").reached, [false, true, false]);
});

test("combination painkillers are their own class, and 'other' medication is counted but has no limit", () => {
  const r = medicationOveruse(build("2026-11", [{ meds: { paralgin: 10, other: 20 } }]), { month: "2026-11", months: 1 });
  assert.deepEqual(rule(r, "combination").reached, [true]);
  assert.deepEqual(rule(r, "non-opioid").days, [0]); // the combination isn't counted as paracetamol
  assert.deepEqual(rule(r, "paracetamol").days, [0]);
  assert.equal(r.months[0].classDays.other, 20);
  assert.ok(!r.rules.some((/** @type {any} */ x) => x.id === "other"));
});

test("more than 3 months: four months in a row ending with the last month", () => {
  const plan = (/** @type {number[]} */ ns) => ns.map((n) => ({ meds: { suma: n }, headache: 16 }));
  const three = medicationOveruse(build("2026-11", plan([2, 12, 12, 12])), { month: "2026-11", months: 4 });
  assert.equal(rule(three, "triptan").monthsInARow, 3);
  assert.equal(rule(three, "triptan").moreThanThreeMonths, false);
  assert.deepEqual(three.reached, []);

  const four = medicationOveruse(build("2026-11", plan([12, 12, 12, 12])), { month: "2026-11", months: 4 });
  assert.equal(rule(four, "triptan").monthsInARow, 4);
  assert.equal(rule(four, "triptan").moreThanThreeMonths, true);
  assert.deepEqual(four.reached, ["triptan"]);
  assert.equal(rule(four, "headache").moreThanThreeMonths, true);
  assert.equal(rule(four, "headache").ichd, "8.2 A");

  // a break in the middle: only the months after it count
  const broken = medicationOveruse(build("2026-11", plan([12, 12, 3, 12, 12])), { month: "2026-11", months: 5 });
  assert.equal(rule(broken, "triptan").monthsInARow, 2);
});

test("a month with too few days recorded is unclear when below a limit — and never adds days", () => {
  const r = medicationOveruse(
    build("2026-11", [
      { meds: { suma: 8 }, recorded: 12 }, // 8 days, but only 12 of 31 recorded: could have been 10
      { meds: { suma: 11 }, recorded: 12 }, // 11 days recorded: reached, however many were missing
      { meds: { suma: 8 } },
    ]),
    { month: "2026-11", months: 3 },
  );
  assert.deepEqual(rule(r, "triptan").reached, [null, true, false]);
  assert.deepEqual(
    r.months.map((m) => [m.recorded, m.enoughData]),
    [
      [12, false],
      [12, false],
      [30, true],
    ],
  );
  // a lower minCoverage makes the first month a clear "below"
  const lenient = medicationOveruse(build("2026-11", [{ meds: { suma: 8 }, recorded: 12 }]), {
    month: "2026-11",
    months: 1,
    minCoverage: 0.3,
  });
  assert.deepEqual(rule(lenient, "triptan").reached, [false]);
});

test("months with nothing recorded, and medications without a class", () => {
  const r = medicationOveruse(createLog(diary), { month: "2026-02", months: 3 });
  assert.deepEqual(
    r.months.map((m) => [m.month, m.days, m.recorded]),
    [
      ["2025-12", 31, 0],
      ["2026-01", 31, 0],
      ["2026-02", 28, 0],
    ],
  );
  for (const x of r.rules) assert.deepEqual(x.reached, [null, null, null]);
  // a diary whose medications have no classes has only the headache rule
  const plain = defineDiary({
    id: "copd",
    symptoms: [{ id: "breath", type: "yes-no" }],
    medications: [{ id: "salbutamol", kind: "rescue" }],
  });
  const res = medicationOveruse(createLog(plain), { month: "2026-11", months: 1 });
  assert.deepEqual(
    res.rules.map((x) => x.id),
    ["headache"],
  );
  assert.deepEqual(res.counted, {});
});

test("only rules that can apply to the diary are listed", () => {
  const triptanOnly = defineDiary({ id: "t", symptoms: [{ id: "pain", type: "yes-no" }], medications: [{ id: "suma", atc: "N02CC01" }] });
  const res = medicationOveruse(createLog(triptanOnly), { month: "2026-11", months: 1 });
  assert.deepEqual(
    res.rules.map((x) => x.id),
    ["triptan", "headache"],
  ); // no "several classes" with one class
  const all = medicationOveruse(createLog(diary), { month: "2026-11", months: 1 });
  assert.deepEqual(
    all.rules.map((x) => `${x.id} ${x.ichd} ${x.limit}`),
    [
      "ergotamine 8.2.1 10",
      "triptan 8.2.2 10",
      "paracetamol 8.2.3.1 15",
      "nsaid 8.2.3.2 15",
      "other-non-opioid 8.2.3.3 15",
      "non-opioid 8.2.3 15",
      "opioid 8.2.4 10",
      "combination 8.2.5 10",
      "multiple 8.2.6 10",
      "headache 8.2 A 15",
    ],
  );
});

test("bad options are refused", () => {
  const log = createLog(diary);
  assert.throws(() => medicationOveruse(log, /** @type {any} */ ({})), DiaryError);
  assert.throws(() => medicationOveruse(log, { month: "2026-13" }), /YYYY-MM/);
  assert.throws(() => medicationOveruse(log, { month: "2026-11", months: 0 }), /months/);
  assert.throws(() => medicationOveruse(log, { month: "2026-11", minCoverage: 2 }), /minCoverage/);
});

test("random diaries: every count matches a plain recount of the log", () => {
  const ids = diary.medications.map((m) => m.id);
  const classOf = Object.fromEntries(diary.medications.filter((m) => m.class).map((m) => [m.id, m.class]));
  let s = 7;
  const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  for (let run = 0; run < 30; run++) {
    const log = createLog(diary);
    for (let d = 0; d < 200; d++) {
      if (rnd() < 0.2) continue; // days not recorded
      /** @type {Record<string, number>} */
      const medications = {};
      for (const id of ids) if (rnd() < 0.12) medications[id] = 1 + Math.floor(rnd() * 3);
      log.set({ day: addDays("2026-05-01", d), symptoms: { pain: Math.floor(rnd() * 4) }, medications });
    }
    const r = medicationOveruse(log, { month: "2026-11", months: 7 });
    r.months.forEach((m, i) => {
      const { first, last } = monthRange(m.month);
      const entries = log
        .days(first, last)
        .filter((x) => x.entry)
        .map((x) => /** @type {any} */ (x.entry));
      const daysWith = (/** @type {string[]} */ classes) =>
        entries.filter((e) => Object.keys(e.medications ?? {}).some((id) => classes.includes(classOf[id]))).length;
      assert.equal(m.recorded, entries.length);
      assert.equal(rule(r, "triptan").days[i], daysWith(["triptan"]));
      assert.equal(rule(r, "nsaid").days[i], daysWith(["nsaid"]));
      assert.equal(rule(r, "non-opioid").days[i], daysWith(["paracetamol", "nsaid", "other-non-opioid"]));
      assert.equal(
        rule(r, "multiple").days[i],
        daysWith(["ergotamine", "triptan", "paracetamol", "nsaid", "other-non-opioid", "opioid", "combination"]),
      );
      assert.equal(rule(r, "headache").days[i], entries.filter((e) => e.symptoms.pain >= 1).length);
    });
  }
});
