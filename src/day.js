// src/day.js
//
// Days as "YYYY-MM-DD" strings: sortable, JSON-safe, and free of the
// time-zone traps of JavaScript's Date. Arithmetic on them is exact integer
// maths on the calendar, so adding a day never lands on 23:00 the day before
// because a clock changed.
//
//   dayOf("2026-03-29T00:30:00Z", { timeZone: "Europe/Oslo", dayStartsAt: "04:00" })
//   // → "2026-03-28": 01:30 in Oslo is still the night of the 28th
//
//   addDays("2024-02-28", 1)   // "2024-02-29"
//   eachDay("2026-12-30", "2027-01-02")   // 4 days

import { DiaryError } from "./errors.js";

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_RE = /^(\d{4})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Days since 1970-01-01 for a calendar date (proleptic Gregorian). */
function toSerial(/** @type {number} */ y, /** @type {number} */ m, /** @type {number} */ d) {
  y -= m <= 2 ? 1 : 0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/** The calendar date for days since 1970-01-01. */
function fromSerial(/** @type {number} */ z) {
  z += 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp + (mp < 10 ? 3 : -9);
  return { year: yoe + era * 400 + (m <= 2 ? 1 : 0), month: m, day: d };
}

const pad = (/** @type {number} */ n, /** @type {number} */ w = 2) => String(n).padStart(w, "0");
const format = (/** @type {number} */ y, /** @type {number} */ m, /** @type {number} */ d) => `${pad(y, 4)}-${pad(m)}-${pad(d)}`;

/** @param {number} year */
export const isLeapYear = (year) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/** @param {number} year @param {number} month 1–12 */
const monthLength = (year, month) => [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];

/**
 * Is this a real day like "2026-02-28" (not "2026-02-30", not "2026-2-8")?
 * @param {unknown} value
 * @returns {value is string}
 */
export function isDay(value) {
  if (typeof value !== "string") return false;
  const m = DAY_RE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return y >= 1 && mo >= 1 && mo <= 12 && d >= 1 && d <= monthLength(y, mo);
}

/** @param {string} day */
function parse(day) {
  if (!isDay(day)) throw new DiaryError(`"${day}" is not a day — use "YYYY-MM-DD"`, [{ path: "", code: "BAD_DAY", message: `"${day}" is not a valid YYYY-MM-DD day` }]);
  return toSerial(Number(day.slice(0, 4)), Number(day.slice(5, 7)), Number(day.slice(8, 10)));
}

/**
 * Days since 1970-01-01 ("1970-01-01" → 0). Handy as an array index.
 * @param {string} day
 */
export const daySerial = (day) => parse(day);

/**
 * The day for a serial number from daySerial().
 * @param {number} serial
 */
export function dayFromSerial(serial) {
  const { year, month, day } = fromSerial(serial);
  return format(year, month, day);
}

/**
 * @param {string} day
 * @param {number} n days to add (negative goes back)
 */
export function addDays(day, n) {
  if (!Number.isInteger(n)) throw new DiaryError(`addDays needs a whole number of days, got ${n}`);
  return dayFromSerial(parse(day) + n);
}

/**
 * How many days from `from` to `to` (negative if `to` is earlier).
 * daysBetween("2026-12-01", "2026-12-31") === 30
 * @param {string} from
 * @param {string} to
 */
export const daysBetween = (from, to) => parse(to) - parse(from);

/** -1, 0 or 1, for sorting. @param {string} a @param {string} b */
export const compareDays = (a, b) => Math.sign(parse(a) - parse(b));

/**
 * Every day from `from` to `to`, both included.
 * @param {string} from
 * @param {string} to
 * @returns {string[]}
 */
export function eachDay(from, to) {
  const a = parse(from);
  const b = parse(to);
  if (b < a) return [];
  if (b - a > 366 * 200) throw new DiaryError(`${from} to ${to} is more than 200 years`);
  const out = [];
  for (let s = a; s <= b; s++) out.push(dayFromSerial(s));
  return out;
}

/**
 * ISO weekday: 1 = Monday … 7 = Sunday.
 * @param {string} day
 */
export const weekdayOf = (day) => (((parse(day) + 3) % 7) + 7) % 7 + 1;

/** "2026-12-09" → "2026-12". @param {string} day */
export function monthOf(day) {
  parse(day);
  return day.slice(0, 7);
}

/** @param {unknown} value @returns {value is string} */
export function isMonth(value) {
  if (typeof value !== "string") return false;
  const m = MONTH_RE.exec(value);
  return !!m && Number(m[1]) >= 1 && Number(m[2]) >= 1 && Number(m[2]) <= 12;
}

/**
 * The first and last day of a month, and how many days it has.
 * @param {string} month "YYYY-MM"
 */
export function monthRange(month) {
  if (!isMonth(month)) throw new DiaryError(`"${month}" is not a month — use "YYYY-MM"`);
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  const days = monthLength(y, m);
  return { first: `${month}-01`, last: `${month}-${pad(days)}`, days };
}

/**
 * @param {string} month "YYYY-MM"
 * @param {number} n months to add
 */
export function addMonths(month, n) {
  if (!isMonth(month)) throw new DiaryError(`"${month}" is not a month — use "YYYY-MM"`);
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n;
  return `${pad(Math.floor(index / 12), 4)}-${pad((index % 12) + 1)}`;
}

/**
 * Minutes after midnight for "HH:MM".
 * @param {unknown} value
 * @returns {number | null} null if it isn't a valid "HH:MM"
 */
export function parseTime(value) {
  if (typeof value !== "string") return null;
  const m = TIME_RE.exec(value);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** @type {Map<string, Intl.DateTimeFormat>} */
const formatters = new Map();

/**
 * Is this an IANA time zone this JavaScript engine knows ("Europe/Oslo")?
 * @param {unknown} timeZone
 */
export function isTimeZone(timeZone) {
  if (typeof timeZone !== "string" || timeZone.length === 0) return false;
  try {
    formatterFor(timeZone);
    return true;
  } catch {
    return false;
  }
}

/** @param {string} timeZone */
function formatterFor(timeZone) {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
    formatters.set(timeZone, f);
  }
  return f;
}

/**
 * A moment in time, as milliseconds since 1970. Accepts a Date, a number of
 * milliseconds, or an ISO string *with* a time zone ("…Z" or "…+01:00") —
 * a string without one means different things on different machines.
 * @param {Date | number | string} instant
 */
export function toMillis(instant) {
  if (instant instanceof Date) {
    const t = instant.getTime();
    if (Number.isNaN(t)) throw new DiaryError("That Date is invalid");
    return t;
  }
  if (typeof instant === "number") {
    if (!Number.isFinite(instant)) throw new DiaryError(`${instant} is not a moment in time`);
    return instant;
  }
  if (typeof instant === "string") {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(instant)) {
      throw new DiaryError(`"${instant}" needs a full date, time and zone, like "2026-12-09T21:30:00+01:00" or "…Z"`);
    }
    const t = Date.parse(instant);
    if (Number.isNaN(t)) throw new DiaryError(`"${instant}" is not a valid moment`);
    return t;
  }
  throw new DiaryError("A moment must be a Date, milliseconds or an ISO string");
}

/**
 * @typedef {object} ZoneOptions
 * @property {string} [timeZone] an IANA zone like "Europe/Oslo" (follows its clock changes)
 * @property {number} [offsetMinutes] or a fixed UTC offset in minutes, e.g. 60 for UTC+1 —
 *   what a phone reports for "now" (expo-localization) when it can't give a zone
 */

/**
 * The local calendar date and time of a moment, in a zone.
 * @param {Date | number | string} instant
 * @param {ZoneOptions} zone
 * @returns {{ day: string, minutes: number }} minutes after local midnight
 */
export function localTime(instant, zone) {
  const ms = toMillis(instant);
  if (zone.timeZone !== undefined) {
    if (!isTimeZone(zone.timeZone)) {
      throw new DiaryError(`Unknown time zone "${zone.timeZone}" — or this JavaScript engine has no time-zone data; pass { offsetMinutes: -new Date().getTimezoneOffset() } instead`);
    }
    /** @type {Record<string, number>} */
    const p = {};
    for (const part of formatterFor(zone.timeZone).formatToParts(new Date(ms))) {
      if (part.type !== "literal") p[part.type] = Number(part.value);
    }
    return { day: format(p.year, p.month, p.day), minutes: (p.hour % 24) * 60 + p.minute };
  }
  if (zone.offsetMinutes !== undefined) {
    const off = zone.offsetMinutes;
    if (!Number.isInteger(off) || Math.abs(off) > 14 * 60) throw new DiaryError(`offsetMinutes must be a whole number between -840 and 840, got ${off}`);
    const local = ms + off * 60_000;
    const serial = Math.floor(local / 86_400_000);
    const minutes = Math.floor((local - serial * 86_400_000) / 60_000);
    return { day: dayFromSerial(serial), minutes };
  }
  throw new DiaryError("Say which clock to use: { timeZone: \"Europe/Oslo\" } or { offsetMinutes: 60 }");
}

/**
 * The diary day a moment belongs to. With dayStartsAt "04:00", anything
 * before 04:00 local time still counts as the day before — a headache noted
 * at 01:30 belongs to the evening it started in.
 * @param {Date | number | string} instant
 * @param {ZoneOptions & { dayStartsAt?: string }} options
 */
export function dayOf(instant, options) {
  const start = parseTime(options.dayStartsAt ?? "00:00");
  if (start === null) throw new DiaryError(`dayStartsAt must be "HH:MM", got ${JSON.stringify(options.dayStartsAt)}`);
  const { day, minutes } = localTime(instant, options);
  return minutes < start ? addDays(day, -1) : day;
}

/**
 * Today's diary day.
 * @param {ZoneOptions & { dayStartsAt?: string, now?: Date | number }} options
 */
export const today = (options) => dayOf(options.now ?? Date.now(), options);
