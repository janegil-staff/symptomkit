// test/day.test.js
//
// Days and clocks: leap years, month ends, clock changes, travel, and the
// late-night entry that belongs to yesterday.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isDay, addDays, daysBetween, eachDay, weekdayOf, monthRange, addMonths, daySerial, dayFromSerial,
  dayOf, localTime, today, toMillis, isTimeZone, compareDays, parseTime, DiaryError,
} from "../src/index.js";

test("valid and invalid days", () => {
  for (const d of ["2026-12-09", "2024-02-29", "2000-02-29", "1999-12-31", "0001-01-01", "9999-12-31"]) assert.equal(isDay(d), true, d);
  for (const d of ["2026-02-29", "2100-02-29", "1900-02-29", "2026-04-31", "2026-13-01", "2026-00-10", "2026-1-5", "26-01-05", "2026-01-05T00:00", "", null, 20260105]) {
    assert.equal(isDay(d), false, String(d));
  }
});

test("day arithmetic matches the calendar over 250 years", () => {
  // Compare with UTC dates, which have no clock changes.
  let d = "1900-01-01";
  let utc = Date.UTC(1900, 0, 1);
  for (let i = 0; i < 365 * 250; i += 37) {
    const expected = new Date(utc + i * 86_400_000).toISOString().slice(0, 10);
    assert.equal(addDays(d, i), expected);
    assert.equal(daysBetween(d, expected), i);
    assert.equal(weekdayOf(expected), ((new Date(utc + i * 86_400_000).getUTCDay() + 6) % 7) + 1, expected);
  }
  assert.equal(daySerial("1970-01-01"), 0);
  assert.equal(dayFromSerial(-1), "1969-12-31");
  assert.equal(weekdayOf("2026-12-09"), 3); // a Wednesday
});

test("leap days and month ends", () => {
  assert.equal(addDays("2024-02-28", 1), "2024-02-29");
  assert.equal(addDays("2026-02-28", 1), "2026-03-01");
  assert.equal(addDays("2100-02-28", 1), "2100-03-01");
  assert.equal(addDays("2000-02-28", 1), "2000-02-29");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2027-01-01", -1), "2026-12-31");
  assert.deepEqual(monthRange("2024-02"), { first: "2024-02-01", last: "2024-02-29", days: 29 });
  assert.deepEqual(monthRange("2026-02"), { first: "2026-02-01", last: "2026-02-28", days: 28 });
  assert.equal(addMonths("2026-11", 3), "2027-02");
  assert.equal(addMonths("2026-01", -1), "2025-12");
  assert.deepEqual(eachDay("2026-12-30", "2027-01-02"), ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  assert.deepEqual(eachDay("2026-12-02", "2026-12-01"), []);
  assert.equal(compareDays("2026-01-02", "2025-12-31"), 1);
});

test("bad input gets a clear error", () => {
  assert.throws(() => addDays("2026-02-30", 1), (e) => e instanceof DiaryError && /2026-02-30/.test(e.message));
  assert.throws(() => addDays("2026-02-01", 1.5), /whole number/);
  assert.throws(() => monthRange("2026-13"), /not a month/);
  assert.throws(() => toMillis("2026-12-09T10:00:00"), /zone/);
  assert.throws(() => toMillis(new Date("nope")), /invalid/);
  assert.throws(() => localTime(0, {}), /which clock/);
  assert.throws(() => localTime(0, { timeZone: "Mars/Olympus" }), /Unknown time zone/);
  assert.throws(() => localTime(0, { offsetMinutes: 2000 }), /offsetMinutes/);
  assert.equal(isTimeZone("Europe/Oslo"), true);
  assert.equal(isTimeZone("Europe/Atlantis"), false);
  assert.equal(parseTime("04:00"), 240);
  assert.equal(parseTime("24:00"), null);
});

test("late-night entries belong to the day before", () => {
  const oslo = { timeZone: "Europe/Oslo", dayStartsAt: "04:00" };
  // Winter: Oslo is UTC+1.
  assert.equal(dayOf("2026-12-09T22:30:00Z", oslo), "2026-12-09"); // 23:30 local
  assert.equal(dayOf("2026-12-10T00:30:00Z", oslo), "2026-12-09"); // 01:30 local — still the 9th
  assert.equal(dayOf("2026-12-10T02:59:00Z", oslo), "2026-12-09"); // 03:59
  assert.equal(dayOf("2026-12-10T03:00:00Z", oslo), "2026-12-10"); // 04:00 — a new day
  // Without dayStartsAt the day starts at midnight.
  assert.equal(dayOf("2026-12-10T00:30:00Z", { timeZone: "Europe/Oslo" }), "2026-12-10");
});

test("clock changes: the spring night is an hour short, the autumn night an hour long", () => {
  const oslo = { timeZone: "Europe/Oslo", dayStartsAt: "04:00" };
  // 29 March 2026: 02:00 → 03:00. 02:00 UTC is 04:00 summer time.
  assert.equal(dayOf("2026-03-29T00:59:00Z", oslo), "2026-03-28"); // 01:59 winter time
  assert.equal(dayOf("2026-03-29T01:00:00Z", oslo), "2026-03-28"); // 03:00 summer time
  assert.equal(dayOf("2026-03-29T01:59:00Z", oslo), "2026-03-28"); // 03:59
  assert.equal(dayOf("2026-03-29T02:00:00Z", oslo), "2026-03-29"); // 04:00 — new day
  // 25 October 2026: 03:00 → 02:00; 02:30 happens twice.
  assert.equal(localTime("2026-10-25T00:30:00Z", oslo).minutes, 150); // 02:30 summer time
  assert.equal(localTime("2026-10-25T01:30:00Z", oslo).minutes, 150); // 02:30 winter time
  assert.equal(dayOf("2026-10-25T02:59:00Z", oslo), "2026-10-24"); // 03:59
  assert.equal(dayOf("2026-10-25T03:00:00Z", oslo), "2026-10-25"); // 04:00
  // A naïve "add 24 hours" goes wrong across the change; days don't.
  const evening = "2026-03-28T20:00:00Z"; // 21:00 on the 28th
  const nextEvening = new Date(toMillis(evening) + 24 * 3600_000); // 22:00 on the 29th, not 21:00
  assert.equal(localTime(nextEvening, oslo).minutes, 22 * 60);
  assert.equal(dayOf(nextEvening, oslo), addDays(dayOf(evening, oslo), 1));
});

test("zones across the world, half-hour offsets and the date line", () => {
  const moment = "2026-12-09T20:00:00Z";
  assert.equal(dayOf(moment, { timeZone: "America/Los_Angeles" }), "2026-12-09"); // 12:00
  assert.equal(dayOf(moment, { timeZone: "Asia/Kolkata" }), "2026-12-10"); // 01:30 next day
  assert.equal(dayOf(moment, { timeZone: "Asia/Kolkata", dayStartsAt: "04:00" }), "2026-12-09");
  assert.equal(dayOf(moment, { timeZone: "Pacific/Auckland" }), "2026-12-10"); // 09:00
  assert.equal(dayOf(moment, { timeZone: "Pacific/Kiritimati" }), "2026-12-10"); // UTC+14
  assert.equal(dayOf(moment, { timeZone: "Pacific/Pago_Pago" }), "2026-12-09"); // UTC−11
  assert.deepEqual(localTime(moment, { timeZone: "Asia/Kathmandu" }), { day: "2026-12-10", minutes: 1 * 60 + 45 }); // +5:45
});

test("a fixed offset gives the same day as the zone it came from", () => {
  for (const [instant, zone, offset] of [
    ["2026-12-10T00:30:00Z", "Europe/Oslo", 60],
    ["2026-07-10T00:30:00Z", "Europe/Oslo", 120],
    ["2026-12-09T20:00:00Z", "Asia/Kolkata", 330],
    ["2026-12-09T05:00:00Z", "America/New_York", -300],
  ]) {
    for (const dayStartsAt of ["00:00", "04:00"]) {
      assert.equal(dayOf(instant, { offsetMinutes: offset, dayStartsAt }), dayOf(instant, { timeZone: zone, dayStartsAt }), `${zone} ${instant}`);
    }
  }
});

test("a traveller's week: each entry uses the clock where it was written", () => {
  const entries = [
    ["2026-12-01T21:00:00Z", "Europe/Oslo"], // 22:00 Oslo, 1st
    ["2026-12-02T23:30:00Z", "Europe/Oslo"], // 00:30 Oslo on the 3rd → counts as the 2nd
    ["2026-12-04T03:00:00Z", "America/New_York"], // 22:00 NY on the 3rd
    ["2026-12-05T02:00:00Z", "America/New_York"], // 21:00 NY on the 4th
  ].map(([t, timeZone]) => dayOf(t, { timeZone, dayStartsAt: "04:00" }));
  assert.deepEqual(entries, ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]);
});

test("today() uses the clock you give it", () => {
  const now = Date.parse("2026-12-10T01:00:00Z");
  assert.equal(today({ timeZone: "Europe/Oslo", dayStartsAt: "04:00", now }), "2026-12-09");
  assert.equal(today({ timeZone: "Europe/Oslo", now }), "2026-12-10");
});
