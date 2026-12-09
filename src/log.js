// src/log.js
//
// A diary's entries, one per day. The log knows the difference between a
// day with no symptoms and a day nobody filled in — the second is a gap, and
// counting it as a good day would make every statistic look better than it
// was.
//
//   const log = createLog(headache);
//   log.set({ day: "2026-12-08", symptoms: { pain: 0, nausea: false } });
//   log.update("2026-12-09", { medications: { triptan: 1 } }); // add to the day
//   log.days("2026-12-07", "2026-12-09");
//   // → [{ day: "2026-12-07", entry: null }, { day: "2026-12-08", entry: {…} }, …]
//   localStorage.setItem("diary", JSON.stringify(log)); // and createLog(headache, saved) to load

import { DiaryError, isPlainObject } from "./errors.js";
import { isDay, eachDay, compareDays } from "./day.js";

export const LOG_FORMAT = "symptomkit-log";
export const LOG_VERSION = 1;

/**
 * @typedef {import("./diary.js").Entry} Entry
 * @typedef {import("./diary.js").Diary} Diary
 * @typedef {{ format: "symptomkit-log", version: 1, diary: { id: string, version: number }, entries: Entry[] }} SavedLog
 */

/** A deep copy of an entry (plain data only). @param {Entry} e @returns {Entry} */
const copy = (e) => JSON.parse(JSON.stringify(e));

/**
 * @param {Diary} diary
 * @param {SavedLog | Entry[]} [saved] a log from JSON.stringify(log), or a list of entries
 */
export function createLog(diary, saved) {
  /** @type {Map<string, Entry>} */
  const byDay = new Map();
  /** @type {string[] | null} */
  let sortedDays = null; // rebuilt lazily after changes

  if (saved !== undefined) {
    let entries;
    if (Array.isArray(saved)) entries = saved;
    else if (isPlainObject(saved) && saved.format === LOG_FORMAT) {
      if (saved.version !== LOG_VERSION) throw new DiaryError(`Unknown log version ${saved.version}`);
      if (saved.diary?.id !== diary.id) throw new DiaryError(`This log belongs to the diary "${saved.diary?.id}", not "${diary.id}"`);
      if (saved.diary.version > diary.version) {
        throw new DiaryError(`This log was written with version ${saved.diary.version} of "${diary.id}"; this definition is version ${diary.version}`);
      }
      entries = saved.entries;
    } else throw new DiaryError(`Not a ${LOG_FORMAT}: pass the result of JSON.parse(JSON.stringify(log)), or a list of entries`);
    if (!Array.isArray(entries)) throw new DiaryError("entries must be a list");
    /** @type {import("./errors.js").Problem[]} */
    const all = [];
    entries.forEach((/** @type {unknown} */ raw, /** @type {number} */ i) => {
      const list = diary.check(raw);
      for (const p of list) all.push({ ...p, path: `entries[${i}]${p.path ? `.${p.path}` : ""}` });
      if (list.length) return;
      const e = diary.entry(raw);
      if (byDay.has(e.day)) all.push({ path: `entries[${i}].day`, code: "DUPLICATE_DAY", message: `${e.day} appears twice` });
      byDay.set(e.day, e);
    });
    if (all.length) throw new DiaryError("The saved log has problems:", all);
  }

  const days = () => (sortedDays ??= [...byDay.keys()].sort(compareDays));

  /** @param {string} day */
  const needDay = (day) => {
    if (!isDay(day)) throw new DiaryError(`"${day}" is not a valid YYYY-MM-DD day`);
  };

  const log = {
    get diary() {
      return diary;
    },
    /** How many days have an entry. */
    get size() {
      return byDay.size;
    },
    /** The first day with an entry, or null. */
    get first() {
      return days()[0] ?? null;
    },
    /** The last day with an entry, or null. */
    get last() {
      return days().at(-1) ?? null;
    },

    /**
     * Write a day (replacing anything already there). Returns the tidy entry.
     * @param {Entry} input
     */
    set(input) {
      const e = diary.entry(input);
      byDay.set(e.day, e);
      sortedDays = null;
      return copy(e);
    },

    /**
     * Add to a day: symptoms, medications and measures are merged by id,
     * triggers and note replaced if given. Use null to clear a value:
     * update(day, { symptoms: { nausea: null } }).
     * @param {string} day
     * @param {{ symptoms?: Record<string, number | boolean | null>, medications?: Record<string, number | null>, triggers?: string[], measures?: Record<string, number | null>, note?: string | null }} changes
     */
    update(day, changes) {
      needDay(day);
      if (!isPlainObject(changes)) throw new DiaryError("update needs an object of changes");
      const current = byDay.get(day) ?? { day };
      /** @type {Record<string, any>} */
      const next = copy(current);
      for (const key of /** @type {const} */ (["symptoms", "medications", "measures"])) {
        const change = changes[key];
        if (change === undefined) continue;
        if (!isPlainObject(change)) throw new DiaryError(`${key} must be an object`);
        const merged = { ...(next[key] ?? {}) };
        for (const [id, v] of Object.entries(change)) {
          if (v === null) delete merged[id];
          else merged[id] = v;
        }
        next[key] = merged;
      }
      if (changes.triggers !== undefined) next.triggers = changes.triggers;
      if (changes.note !== undefined) {
        if (changes.note === null) delete next.note;
        else next.note = changes.note;
      }
      for (const key of Object.keys(changes)) {
        if (!["symptoms", "medications", "measures", "triggers", "note"].includes(key)) throw new DiaryError(`update can't change "${key}"`);
      }
      return log.set(/** @type {Entry} */ (next));
    },

    /** @param {string} day @returns {Entry | null} */
    get(day) {
      needDay(day);
      const e = byDay.get(day);
      return e ? copy(e) : null;
    },
    /** @param {string} day */
    has: (day) => byDay.has(day),
    /** @param {string} day @returns {boolean} true if there was an entry */
    remove(day) {
      const had = byDay.delete(day);
      if (had) sortedDays = null;
      return had;
    },

    /**
     * Entries in day order, optionally only from…to (both included).
     * @param {string} [from]
     * @param {string} [to]
     * @returns {Entry[]}
     */
    entries(from, to) {
      if (from !== undefined) needDay(from);
      if (to !== undefined) needDay(to);
      return days()
        .filter((d) => (from === undefined || compareDays(d, from) >= 0) && (to === undefined || compareDays(d, to) <= 0))
        .map((d) => copy(/** @type {Entry} */ (byDay.get(d))));
    },

    /**
     * Every day from…to, with its entry or null for a day nobody filled in.
     * @param {string} from
     * @param {string} to
     * @returns {{ day: string, entry: Entry | null }[]}
     */
    days(from, to) {
      return eachDay(from, to).map((day) => {
        const e = byDay.get(day);
        return { day, entry: e ? copy(e) : null };
      });
    },

    /**
     * How well a period is covered: days in it, days filled in, the gaps,
     * and how many entries answered every symptom.
     * @param {string} from
     * @param {string} to
     */
    coverage(from, to) {
      const all = eachDay(from, to);
      /** @type {string[]} */
      const missing = [];
      let complete = 0;
      let partial = 0;
      for (const day of all) {
        const e = byDay.get(day);
        if (!e) missing.push(day);
        else if (diary.completeness(e) === "complete") complete++;
        else partial++;
      }
      return { days: all.length, filled: all.length - missing.length, complete, partial, missing };
    },

    /** The log as plain data — JSON.stringify(log) uses this. @returns {SavedLog} */
    toJSON() {
      return {
        format: LOG_FORMAT,
        version: LOG_VERSION,
        diary: { id: diary.id, version: diary.version },
        entries: days().map((d) => copy(/** @type {Entry} */ (byDay.get(d)))),
      };
    },
  };
  return log;
}
