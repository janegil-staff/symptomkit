// src/stats.js
//
// The numbers a patient and a doctor look at: symptom days, how bad, how
// much medicine, streaks, trends and triggers — computed from the days that
// were actually filled in. Gaps are never counted as good days, and every
// result says whether there's enough data behind it.
//
//   const s = summarize(log, { from: "2026-11-01", to: "2026-11-30" });
//   s.symptomDays.count;      // 9
//   s.symptomDays.per30Days;  // 10.4 — scaled to 30 days, because 4 days were missing
//   s.enoughData;             // true
//
// These are descriptions of what was recorded. They don't diagnose, and a
// trigger that often comes before symptoms is a pattern to talk about, not
// proof of a cause.

import { addDays, monthOf, monthRange, addMonths, isDay, isMonth, compareDays, daysBetween } from "./day.js";
import { DiaryError } from "./errors.js";

/** @typedef {import("./diary.js").Entry} Entry */
/** @typedef {ReturnType<typeof import("./log.js").createLog>} Log */

/** Rounded, so results compare and print cleanly. @param {number} x @param {number} [d] */
const round = (x, d = 4) => {
  const f = 10 ** d;
  return Math.round(x * f) / f;
};
/** @param {number} a @param {number} b */
const ratio = (a, b) => (b > 0 ? round(a / b) : null);

/** @param {string} from @param {string} to */
function checkRange(from, to) {
  if (!isDay(from) || !isDay(to)) throw new DiaryError(`from and to must be "YYYY-MM-DD" days, got ${JSON.stringify(from)} and ${JSON.stringify(to)}`);
  if (compareDays(from, to) > 0) throw new DiaryError(`from (${from}) is after to (${to})`);
  if (daysBetween(from, to) > 366 * 50) throw new DiaryError("A period can be at most 50 years");
}

/**
 * @typedef {object} SummaryOptions
 * @property {string} from first day (included)
 * @property {string} to last day (included)
 * @property {number} [minCoverage] share of days that must be filled in for enoughData (default 0.7)
 * @property {number} [minDays] answered days needed for enoughData (default 7)
 * @property {{ kinds?: string[], ids?: string[], days: number, per?: number }} [medicationLimit]
 *   your app's own rule, e.g. { kinds: ["acute"], days: 10, per: 30 }: flags when the
 *   medication days, scaled to `per` days, reach the limit. symptomkit sets no limit of its own.
 */

/**
 * Everything about one period.
 * @param {Log} log
 * @param {SummaryOptions} options
 */
export function summarize(log, options) {
  const { from, to } = options;
  checkRange(from, to);
  const diary = log.diary;
  const minCoverage = options.minCoverage ?? 0.7;
  const minDays = options.minDays ?? 7;
  const days = log.days(from, to);

  let filled = 0;
  let complete = 0;
  let answered = 0; // days with at least one symptom answered
  let symptomDayCount = 0;

  /** @type {Record<string, any>} */
  const symptoms = {};
  for (const s of diary.symptoms) {
    if (s.type === "scale") {
      symptoms[s.id] = { type: s.type, answered: 0, days: 0, sum: 0, sumOnSymptomDays: 0, max: null, counts: Array(s.scale[1] - s.scale[0] + 1).fill(0) };
    } else if (s.type === "yes-no") symptoms[s.id] = { type: s.type, answered: 0, days: 0 };
    else symptoms[s.id] = { type: s.type, answered: 0, days: 0, total: 0, max: null };
  }
  /** @type {Record<string, { kind: string, days: number, doses: number }>} */
  const medications = {};
  for (const m of diary.medications) medications[m.id] = { kind: m.kind, days: 0, doses: 0 };
  /** @type {Record<string, number>} */
  const kindDays = {};
  /** @type {Record<string, { day: string, value: number }[]>} */
  const measureValues = {};
  for (const m of diary.measures) measureValues[m.id] = [];

  /** @type {(boolean | null)[]} */
  const dayStates = [];
  for (const { day, entry } of days) {
    if (entry) {
      filled++;
      if (diary.completeness(entry) === "complete") complete++;
    }
    const state = diary.isSymptomDay(entry);
    dayStates.push(state);
    if (state !== null) answered++;
    if (state === true) symptomDayCount++;
    if (!entry) continue;

    for (const s of diary.symptoms) {
      const v = entry.symptoms?.[s.id];
      if (v === undefined) continue;
      const acc = symptoms[s.id];
      acc.answered++;
      if (s.type === "scale") {
        const n = /** @type {number} */ (v);
        acc.sum += n;
        acc.counts[n - s.scale[0]]++;
        acc.max = acc.max === null ? n : Math.max(acc.max, n);
        if (n >= s.countsFrom) {
          acc.days++;
          acc.sumOnSymptomDays += n;
        }
      } else if (s.type === "yes-no") {
        if (v === true) acc.days++;
      } else {
        const n = /** @type {number} */ (v);
        acc.total += n;
        acc.max = acc.max === null ? n : Math.max(acc.max, n);
        if (n > 0) acc.days++;
      }
    }
    /** @type {Set<string>} */
    const kindsToday = new Set();
    for (const m of diary.medications) {
      const doses = entry.medications?.[m.id];
      if (!doses) continue;
      medications[m.id].days++;
      medications[m.id].doses += doses;
      kindsToday.add(m.kind);
    }
    for (const k of kindsToday) kindDays[k] = (kindDays[k] ?? 0) + 1;
    for (const m of diary.measures) {
      const v = entry.measures?.[m.id];
      if (v !== undefined) measureValues[m.id].push({ day, value: v });
    }
  }

  /** @type {Record<string, any>} */
  const symptomResults = {};
  for (const s of diary.symptoms) {
    const a = symptoms[s.id];
    if (s.type === "scale") {
      symptomResults[s.id] = {
        type: "scale",
        answered: a.answered,
        days: a.days,
        rate: ratio(a.days, a.answered),
        mean: a.answered ? round(a.sum / a.answered, 2) : null,
        meanOnSymptomDays: a.days ? round(a.sumOnSymptomDays / a.days, 2) : null,
        max: a.max,
        /** how many days had each score, from the lowest: counts[0] is scale[0] */
        counts: a.counts,
      };
    } else if (s.type === "yes-no") {
      symptomResults[s.id] = { type: "yes-no", answered: a.answered, days: a.days, rate: ratio(a.days, a.answered) };
    } else {
      symptomResults[s.id] = {
        type: "count",
        answered: a.answered,
        days: a.days,
        rate: ratio(a.days, a.answered),
        total: a.total,
        meanPerDay: a.answered ? round(a.total / a.answered, 2) : null,
        max: a.max,
      };
    }
  }

  /** @type {Record<string, any>} */
  const measureResults = {};
  for (const m of diary.measures) {
    const list = measureValues[m.id];
    if (!list.length) {
      measureResults[m.id] = { count: 0, mean: null, median: null, min: null, max: null, first: null, last: null };
      continue;
    }
    const values = list.map((x) => x.value).sort((a, b) => a - b);
    const mid = Math.floor(values.length / 2);
    const median = values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
    measureResults[m.id] = {
      count: list.length,
      mean: round(values.reduce((a, b) => a + b, 0) / values.length, m.decimals + 1),
      median: round(median, m.decimals + 1),
      min: values[0],
      max: values[values.length - 1],
      first: list[0],
      last: list[list.length - 1],
    };
  }

  const total = days.length;
  const coverage = round(filled / total);
  const symptomRate = ratio(symptomDayCount, answered);
  /** @type {{ code: string, message: string }[]} */
  const warnings = [];
  if (coverage < minCoverage) {
    warnings.push({ code: "LOW_COVERAGE", message: `Only ${filled} of ${total} days were filled in (${Math.round(coverage * 100)}%)` });
  }
  if (answered < minDays) warnings.push({ code: "FEW_DAYS", message: `Symptoms were answered on ${answered} days; at least ${minDays} are needed` });
  if (filled > complete) warnings.push({ code: "PARTIAL_ENTRIES", message: `${filled - complete} filled-in days didn't answer every symptom` });

  /** @type {null | { days: number, limit: number, per: number, scaled: number | null, reached: boolean | null }} */
  let medicationLimit = null;
  if (options.medicationLimit) {
    const rule = options.medicationLimit;
    if (!Number.isInteger(rule.days) || rule.days < 1) throw new DiaryError("medicationLimit.days must be a whole number ≥ 1");
    const per = rule.per ?? 30;
    const ids = new Set(diary.medications.filter((m) => (rule.ids ? rule.ids.includes(m.id) : true) && (rule.kinds ? rule.kinds.includes(m.kind) : true)).map((m) => m.id));
    let medDays = 0;
    for (const { entry } of days) if (entry?.medications && Object.keys(entry.medications).some((id) => ids.has(id))) medDays++;
    const scaled = filled ? round((medDays / filled) * per, 1) : null;
    medicationLimit = { days: medDays, limit: rule.days, per, scaled, reached: scaled === null ? null : scaled >= rule.days };
  }

  return {
    from,
    to,
    days: total,
    filled,
    complete,
    coverage,
    answered,
    enoughData: coverage >= minCoverage && answered >= minDays,
    warnings,
    symptomDays: {
      count: symptomDayCount,
      of: answered,
      rate: symptomRate,
      /** symptom days scaled to 30 days, from the days that were answered */
      per30Days: symptomRate === null ? null : round(symptomRate * 30, 1),
    },
    symptoms: symptomResults,
    medications: medications,
    /** days with at least one medicine of each kind */
    medicationDaysByKind: kindDays,
    medicationLimit,
    measures: measureResults,
    streaks: streaksOf(days.map((d) => d.day), dayStates),
  };
}

/**
 * The longest runs of symptom-free and symptom days, and the run at the end
 * of the period. A day that wasn't answered ends a run — it's unknown.
 * @param {string[]} dayList
 * @param {(boolean | null)[]} states
 */
function streaksOf(dayList, states) {
  /** @typedef {{ length: number, from: string, to: string } | null} Run */
  /** @type {Run} */
  let longestFree = null;
  /** @type {Run} */
  let longestSymptom = null;
  /** @type {{ state: boolean | null, start: number }} */
  let run = { state: null, start: 0 };
  /** @param {number} end exclusive */
  const close = (end) => {
    if (run.state === null) return;
    const r = { length: end - run.start, from: dayList[run.start], to: dayList[end - 1] };
    if (run.state === false && (!longestFree || r.length > longestFree.length)) longestFree = r;
    if (run.state === true && (!longestSymptom || r.length > longestSymptom.length)) longestSymptom = r;
  };
  for (let i = 0; i < states.length; i++) {
    if (states[i] !== run.state) {
      close(i);
      run = { state: states[i], start: i };
    }
  }
  close(states.length);
  const last = states.length - 1;
  const current = last >= 0 && states[last] !== null ? { symptoms: /** @type {boolean} */ (states[last]), length: states.length - run.start, from: dayList[run.start], to: dayList[last] } : null;
  /** @typedef {{ length: number, from: string, to: string } | null} Streak */
  return {
    longestSymptomFree: /** @type {Streak} */ (longestFree),
    longestWithSymptoms: /** @type {Streak} */ (longestSymptom),
    current,
  };
}

/**
 * One summary per calendar month between from and to (months at the edges
 * are cut to the period). Ready for a bar chart.
 * @param {Log} log
 * @param {Omit<SummaryOptions, "from" | "to"> & { from: string, to: string }} options
 */
export function monthly(log, options) {
  checkRange(options.from, options.to);
  const out = [];
  for (let month = monthOf(options.from); month <= monthOf(options.to); month = addMonths(month, 1)) {
    const r = monthRange(month);
    const from = compareDays(r.first, options.from) < 0 ? options.from : r.first;
    const to = compareDays(r.last, options.to) > 0 ? options.to : r.last;
    out.push({ month, ...summarize(log, { ...options, from, to }) });
  }
  return out;
}

/**
 * A moving window over the days, for a smooth line in a chart: the share of
 * answered days with symptoms in the `window` days up to each day, or null
 * where fewer than `minDays` of them were answered.
 * @param {Log} log
 * @param {{ from: string, to: string, window?: number, minDays?: number, symptom?: string }} options
 *   symptom: follow one scale or count symptom's mean instead of symptom days
 */
export function rolling(log, options) {
  checkRange(options.from, options.to);
  const window = options.window ?? 7;
  const minDays = options.minDays ?? Math.ceil(window / 2);
  if (!Number.isInteger(window) || window < 1 || window > 366) throw new DiaryError("window must be 1–366 days");
  const diary = log.diary;
  const symptom = options.symptom ? diary.symptoms.find((s) => s.id === options.symptom) : null;
  if (options.symptom && (!symptom || symptom.type === "yes-no")) {
    throw new DiaryError(`rolling can follow a scale or count symptom; "${options.symptom}" isn't one`);
  }
  const all = log.days(addDays(options.from, -(window - 1)), options.to);
  /** @type {(number | null)[]} */
  const values = all.map(({ entry }) => {
    if (symptom) {
      const v = entry?.symptoms?.[symptom.id];
      return v === undefined ? null : /** @type {number} */ (v);
    }
    const s = diary.isSymptomDay(entry);
    return s === null ? null : s ? 1 : 0;
  });
  const out = [];
  for (let i = window - 1; i < all.length; i++) {
    let n = 0;
    let sum = 0;
    for (let j = i - window + 1; j <= i; j++) {
      const v = values[j];
      if (v === null) continue;
      n++;
      sum += v;
    }
    out.push({ day: all[i].day, value: n >= minDays ? round(sum / n, symptom ? 2 : 4) : null, answered: n });
  }
  return out;
}


/**
 * This month (or any period) against the months before it: is it better,
 * worse or about the same? Uses symptom days per 30 days so months of
 * different lengths and coverage compare fairly.
 * @param {Log} log
 * @param {{ month: string, to?: string, against?: number, tolerance?: number } & Omit<SummaryOptions, "from" | "to">} options
 *   against: how many months before to compare with (default 3);
 *   tolerance: a change smaller than this many symptom days per 30 days counts as "same" (default 2);
 *   to: stop counting on this day — for the month you're in, pass today, so the
 *   days still to come aren't counted as not filled in
 */
export function trend(log, options) {
  if (!isMonth(options.month)) throw new DiaryError(`month must be "YYYY-MM", got ${JSON.stringify(options.month)}`);
  const against = options.against ?? 3;
  const tolerance = options.tolerance ?? 2;
  if (!Number.isInteger(against) || against < 1 || against > 24) throw new DiaryError("against must be 1–24 months");
  const whole = rangeOfMonths(options.month, options.month);
  if (options.to !== undefined && (!isDay(options.to) || compareDays(options.to, whole.from) < 0)) {
    throw new DiaryError(`to must be a day in or after ${options.month}, got ${JSON.stringify(options.to)}`);
  }
  const end = options.to !== undefined && compareDays(options.to, whole.to) < 0 ? options.to : whole.to;
  const current = summarize(log, { ...options, from: whole.from, to: end });
  const baseline = summarize(log, { ...options, ...rangeOfMonths(addMonths(options.month, -against), addMonths(options.month, -1)) });
  const a = current.symptomDays.per30Days;
  const b = baseline.symptomDays.per30Days;
  const known = current.enoughData && baseline.enoughData && a !== null && b !== null;
  const change = known ? round(/** @type {number} */ (a) - /** @type {number} */ (b), 1) : null;
  return {
    month: options.month,
    against,
    current: { from: current.from, to: current.to, per30Days: a, enoughData: current.enoughData },
    baseline: { from: baseline.from, to: baseline.to, per30Days: b, enoughData: baseline.enoughData },
    change,
    /** fewer symptom days is "better" */
    direction: change === null ? "unknown" : Math.abs(change) < tolerance ? "same" : change < 0 ? "better" : "worse",
  };
}

/** @param {string} first @param {string} last */
const rangeOfMonths = (first, last) => ({ from: monthRange(first).first, to: monthRange(last).last });

/** ln(n!) for n = 0…, grown as needed. */
const logFactorials = [0];
/** @param {number} n */
function logFactorial(n) {
  for (let i = logFactorials.length; i <= n; i++) logFactorials.push(logFactorials[i - 1] + Math.log(i));
  return logFactorials[n];
}

/**
 * Fisher's exact test, two-sided, for a 2×2 table:
 *               symptoms  none
 *   with          a        b
 *   without       c        d
 * The chance of a difference at least this large if the trigger made no
 * difference at all.
 * @param {number} a @param {number} b @param {number} c @param {number} d
 */
export function fisherExact(a, b, c, d) {
  const row1 = a + b;
  const col1 = a + c;
  const total = a + b + c + d;
  if (row1 === 0 || c + d === 0 || col1 === 0 || b + d === 0) return 1;
  const base = logFactorial(row1) + logFactorial(c + d) + logFactorial(col1) + logFactorial(b + d) - logFactorial(total);
  /** @param {number} x */
  const logP = (x) => base - logFactorial(x) - logFactorial(row1 - x) - logFactorial(col1 - x) - logFactorial(total - row1 - col1 + x);
  const observed = logP(a);
  let p = 0;
  for (let x = Math.max(0, col1 - (c + d)); x <= Math.min(row1, col1); x++) {
    const lp = logP(x);
    if (lp <= observed + 1e-9) p += Math.exp(lp);
  }
  return Math.min(1, p);
}

/**
 * How often each trigger shows up with symptoms, compared with days without
 * it. With lag 1, a trigger is compared with the next day's symptoms
 * (alcohol in the evening, headache the day after).
 *
 * This is a pattern in what was recorded, not a cause. Each trigger says
 * whether it has enough days on both sides to say anything at all, and
 * pValue (Fisher's exact test) says how easily the difference could be
 * chance: below 0.05, chance alone is unlikely. With many triggers, one
 * will now and then pass by luck — treat it as something to look at.
 * @param {Log} log
 * @param {{ from: string, to: string, lag?: 0 | 1, minDays?: number }} options
 *   minDays: answered days needed both with and without the trigger (default 5)
 */
export function triggers(log, options) {
  checkRange(options.from, options.to);
  const lag = options.lag ?? 0;
  if (lag !== 0 && lag !== 1) throw new DiaryError("lag must be 0 (same day) or 1 (next day)");
  const minDays = options.minDays ?? 5;
  const diary = log.diary;
  const days = log.days(options.from, addDays(options.to, lag));
  const out = diary.triggers.map((t) => {
    let withT = 0;
    let withTSymptoms = 0;
    let without = 0;
    let withoutSymptoms = 0;
    for (let i = 0; i + lag < days.length; i++) {
      const triggerDay = days[i].entry;
      if (!triggerDay) continue; // unknown whether the trigger happened
      const outcome = diary.isSymptomDay(days[i + lag].entry);
      if (outcome === null) continue;
      if (triggerDay.triggers?.includes(t.id)) {
        withT++;
        if (outcome) withTSymptoms++;
      } else {
        without++;
        if (outcome) withoutSymptoms++;
      }
    }
    const rateWith = ratio(withTSymptoms, withT);
    const rateWithout = ratio(withoutSymptoms, without);
    const enoughData = withT >= minDays && without >= minDays;
    return {
      id: t.id,
      ...(t.label ? { label: t.label } : {}),
      daysWith: withT,
      symptomDaysWith: withTSymptoms,
      rateWith,
      daysWithout: without,
      symptomDaysWithout: withoutSymptoms,
      rateWithout,
      /** how much more often symptoms followed the trigger, in percentage points */
      difference: rateWith !== null && rateWithout !== null ? round(rateWith - rateWithout) : null,
      /** Fisher's exact test: how likely a difference this big is by chance alone */
      pValue: round(fisherExact(withTSymptoms, withT - withTSymptoms, withoutSymptoms, without - withoutSymptoms)),
      enoughData,
    };
  });
  // Strongest patterns with enough data first, then the rest.
  return out.sort((a, b) => Number(b.enoughData) - Number(a.enoughData) || (b.difference ?? -2) - (a.difference ?? -2) || a.id.localeCompare(b.id));
}
