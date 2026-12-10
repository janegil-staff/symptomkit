// src/overuse.js
//
// Medication days per month, counted the way ICHD-3 counts them for
// medication-overuse headache (section 8.2), next to its limits — so a doctor
// can see at a glance whether a limit has been reached, and for how long.
//
//   medicationOveruse(log, { month: "2026-11", months: 6 });
//   // rules: [{ id: "triptan", ichd: "8.2.2", limit: 10, days: [4, 8, 11, 12, 10, 13],
//   //           reached: [false, false, true, true, true, true], monthsInARow: 4, moreThanThreeMonths: true }, …]
//
// It counts and compares; it doesn't diagnose. ICHD-3 itself says the day
// limits come from expert opinion, and a diagnosis needs a doctor.
//
// How it counts:
// - Medication days, not doses: a day counts once for a class however many
//   doses were taken, and once for "all non-opioid painkillers together" or
//   "several classes together" however many classes were taken that day.
// - Only days with an entry count. A day nothing was recorded is never a
//   medication day — so counts are what was recorded, never more.
// - A month below a limit with too few days recorded is `null` (unclear),
//   not `false`: the missing days could have reached it.
// - Medications count by their class (given, or from their ATC code — see
//   medclass.js), whatever their kind. Medications without a class aren't counted.

import { addMonths, isMonth, monthRange } from "./day.js";
import { DiaryError, isPlainObject } from "./errors.js";

/** @typedef {import("./medclass.js").MedClass} MedClass */
/** @typedef {ReturnType<typeof import("./log.js").createLog>} Log */

/**
 * @typedef {object} OveruseRule
 * @property {string} id "ergotamine", "triptan", "paracetamol", "nsaid", "other-non-opioid", "non-opioid",
 *   "opioid", "combination", "multiple" or "headache"
 * @property {string} ichd the ICHD-3 section, e.g. "8.2.2"
 * @property {number} limit days per month
 * @property {number[]} days days per month, oldest month first
 * @property {(boolean | null)[]} reached per month: true = at or above the limit; false = below with enough
 *   days recorded; null = below, but too few days were recorded to tell
 * @property {number} monthsInARow months in a row, ending with the last month, where the limit was reached
 * @property {boolean} moreThanThreeMonths monthsInARow > 3, as ICHD-3's "for more than 3 months"
 */

/**
 * @typedef {object} OveruseMonth
 * @property {string} month "YYYY-MM"
 * @property {number} days days in the month
 * @property {number} recorded days with an entry
 * @property {number} coverage recorded ÷ days
 * @property {boolean} enoughData coverage reaches minCoverage
 * @property {Partial<Record<MedClass, number>>} classDays medication days per class (only classes the diary has)
 */

/**
 * @typedef {object} OveruseResult
 * @property {OveruseMonth[]} months oldest first
 * @property {OveruseRule[]} rules the limits that apply to this diary's classes, plus headache days
 * @property {string[]} reached ids of the medication rules with moreThanThreeMonths, in ICHD-3 order
 * @property {Record<string, string[]>} counted which medication ids each class was counted from
 */

/**
 * @typedef {object} OveruseOptions
 * @property {string} month the last month to look at, "YYYY-MM"
 * @property {number} [months] how many months, ending with `month` (default 6)
 * @property {number} [minCoverage] share of a month's days that must be recorded to call it below a limit (default 0.7)
 */

/** ICHD-3 section 8.2 — limits in days per month */
const LIMITS = /** @type {const} */ ([
  { id: "ergotamine", ichd: "8.2.1", limit: 10, classes: ["ergotamine"] },
  { id: "triptan", ichd: "8.2.2", limit: 10, classes: ["triptan"] },
  { id: "paracetamol", ichd: "8.2.3.1", limit: 15, classes: ["paracetamol"] },
  { id: "nsaid", ichd: "8.2.3.2", limit: 15, classes: ["nsaid"] },
  { id: "other-non-opioid", ichd: "8.2.3.3", limit: 15, classes: ["other-non-opioid"] },
  // all non-opioid analgesics are one class: together on ≥15 days counts even if none alone does
  { id: "non-opioid", ichd: "8.2.3", limit: 15, classes: ["paracetamol", "nsaid", "other-non-opioid"] },
  { id: "opioid", ichd: "8.2.4", limit: 10, classes: ["opioid"] },
  { id: "combination", ichd: "8.2.5", limit: 10, classes: ["combination"] },
  // any of them on ≥10 days in total, when none of the rules above is reached on its own
  {
    id: "multiple",
    ichd: "8.2.6",
    limit: 10,
    classes: ["ergotamine", "triptan", "paracetamol", "nsaid", "other-non-opioid", "opioid", "combination"],
  },
]);

const HEADACHE = { id: "headache", ichd: "8.2 A", limit: 15 };

/**
 * Medication days per month against ICHD-3's limits for medication overuse.
 * @param {Log} log
 * @param {OveruseOptions} options
 * @returns {OveruseResult}
 */
export function medicationOveruse(log, options) {
  if (!isPlainObject(options) || !isMonth(options.month))
    throw new DiaryError('medicationOveruse needs { month: "YYYY-MM" } — the last month to look at');
  const count = options.months ?? 6;
  if (!Number.isInteger(count) || count < 1 || count > 120) throw new DiaryError("months must be a whole number from 1 to 120");
  const minCoverage = options.minCoverage ?? 0.7;
  if (typeof minCoverage !== "number" || !(minCoverage >= 0 && minCoverage <= 1))
    throw new DiaryError("minCoverage must be a number from 0 to 1");

  const diary = log.diary;
  /** @type {Map<string, MedClass>} */
  const classOf = new Map();
  for (const m of diary.medications) if (m.class) classOf.set(m.id, m.class);
  const present = new Set(classOf.values());
  /** @type {Record<string, string[]>} */
  const counted = {};
  for (const [id, c] of classOf) (counted[c] ??= []).push(id);

  /** @type {OveruseMonth[]} */
  const months = [];
  /** @type {Record<string, number[]>} */
  const days = Object.fromEntries([...LIMITS.map((l) => l.id), HEADACHE.id].map((id) => [id, []]));

  for (let i = count - 1; i >= 0; i--) {
    const month = addMonths(options.month, -i);
    const { first, last, days: total } = monthRange(month);
    let recorded = 0;
    let headache = 0;
    /** @type {Record<string, number>} */
    const perRule = Object.fromEntries(LIMITS.map((l) => [l.id, 0]));
    /** @type {Partial<Record<MedClass, number>>} */
    const classDays = {};
    for (const c of present) classDays[c] = 0;

    for (const { entry } of log.days(first, last)) {
      if (!entry) continue;
      recorded++;
      if (diary.isSymptomDay(entry) === true) headache++;
      /** @type {Set<MedClass>} */
      const today = new Set();
      for (const [id, doses] of Object.entries(entry.medications ?? {})) {
        const c = classOf.get(id);
        if (c && doses > 0) today.add(c);
      }
      for (const c of today) classDays[c] = /** @type {number} */ (classDays[c]) + 1;
      for (const l of LIMITS) if (l.classes.some((c) => today.has(c))) perRule[l.id]++;
    }

    months.push({
      month,
      days: total,
      recorded,
      coverage: Math.round((recorded / total) * 1e4) / 1e4,
      enoughData: recorded / total >= minCoverage,
      classDays,
    });
    for (const l of LIMITS) days[l.id].push(perRule[l.id]);
    days[HEADACHE.id].push(headache);
  }

  /** @param {number} n @param {number} limit @param {OveruseMonth} m */
  const reachedFor = (n, limit, m) => (n >= limit ? true : m.enoughData ? false : null);

  // Only the rules that can apply to this diary: single classes it has; the
  // non-opioid group when it has more than one non-opioid class; several classes
  // when it has more than one class
  const nonOpioid = ["paracetamol", "nsaid", "other-non-opioid"].filter((c) => present.has(/** @type {MedClass} */ (c))).length;
  const counting = [...present].filter((c) => c !== "other").length;
  const applies = LIMITS.filter((l) =>
    l.id === "non-opioid" ? nonOpioid > 1 : l.id === "multiple" ? counting > 1 : l.classes.some((c) => present.has(c)),
  );

  /** @type {OveruseRule[]} */
  const rules = applies.map((l) => {
    const reached = days[l.id].map((n, i) => reachedFor(n, l.limit, months[i]));
    return { id: l.id, ichd: l.ichd, limit: l.limit, days: days[l.id], reached, monthsInARow: 0, moreThanThreeMonths: false };
  });

  // "Several classes together" only counts in a month where no single rule was reached
  const multiple = rules.find((r) => r.id === "multiple");
  if (multiple)
    multiple.reached = multiple.reached.map((v, i) =>
      v === true && rules.some((r) => r !== multiple && r.reached[i] === true) ? false : v,
    );

  rules.push({
    id: HEADACHE.id,
    ichd: HEADACHE.ichd,
    limit: HEADACHE.limit,
    days: days[HEADACHE.id],
    reached: days[HEADACHE.id].map((n, i) => reachedFor(n, HEADACHE.limit, months[i])),
    monthsInARow: 0,
    moreThanThreeMonths: false,
  });

  for (const r of rules) {
    let run = 0;
    for (let i = r.reached.length - 1; i >= 0 && r.reached[i] === true; i--) run++;
    r.monthsInARow = run;
    r.moreThanThreeMonths = run > 3;
  }

  return {
    months,
    rules,
    reached: rules.filter((r) => r.id !== HEADACHE.id && r.moreThanThreeMonths).map((r) => r.id),
    counted,
  };
}
