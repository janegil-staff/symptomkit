// test/diary.test.js
//
// Diary definitions, entries and the log — for headache, COPD and
// endometriosis, to make sure one design fits different conditions.

import { test } from "node:test";
import assert from "node:assert/strict";
import { defineDiary, createLog, DiaryError, LOG_FORMAT } from "../src/index.js";

const headache = defineDiary({
  id: "headache",
  dayStartsAt: "04:00",
  symptoms: [
    { id: "pain", type: "scale", scale: [0, 3] },
    { id: "nausea", type: "yes-no" },
    { id: "aura", type: "yes-no" },
  ],
  medications: [
    { id: "triptan", kind: "acute", maxDoses: 3 },
    { id: "paracetamol", kind: "acute" },
    { id: "propranolol", kind: "preventive" },
  ],
  triggers: ["sleep", "stress", "alcohol", { id: "weather", label: "Change in weather" }],
});

const copd = defineDiary({
  id: "copd",
  symptoms: [
    { id: "breathless", scale: [0, 4], countsFrom: 2 }, // type inferred from scale
    { id: "cough", type: "scale", scale: [0, 4], countsFrom: 2 },
    { id: "sputum-colour", type: "yes-no" },
  ],
  medications: [{ id: "salbutamol", kind: "rescue", maxDoses: 12 }],
  measures: [
    { id: "peak-flow", min: 50, max: 900, unit: "L/min" },
    { id: "spo2", min: 50, max: 100, unit: "%" },
    { id: "temperature", min: 34, max: 43, decimals: 1, unit: "°C" },
  ],
});

const endo = defineDiary({
  id: "endometriosis",
  symptoms: [
    { id: "pelvic-pain", type: "scale", scale: [0, 10], countsFrom: 4 },
    { id: "bleeding", type: "scale", scale: [0, 4] },
    { id: "pain-episodes", type: "count", max: 20 },
  ],
  medications: [{ id: "ibuprofen", kind: "acute" }],
});

test("a definition is checked, with every problem listed", () => {
  assert.throws(
    () =>
      defineDiary({
        id: "1bad",
        dayStartsAt: "25:00",
        symptoms: [
          { id: "pain", type: "scale", scale: [3, 1] },
          { id: "pain", type: "yes-no" },
          { id: "x", type: "colour" },
          { id: "y", type: "scale", scale: [0, 3], countsFrom: 0 },
        ],
        medications: [{ id: "m", kind: "magic" }],
        measures: [{ id: "z", min: 5, max: 1 }],
      }),
    (e) => {
      assert.ok(e instanceof DiaryError);
      assert.deepEqual(
        e.problems.map((p) => `${p.path} ${p.code}`),
        [
          "id BAD_ID",
          "dayStartsAt BAD_TIME",
          "symptoms[0].scale BAD_SCALE",
          "symptoms[1].id DUPLICATE_ID",
          "symptoms[2].type BAD_TYPE",
          "symptoms[3].countsFrom BAD_THRESHOLD",
          "medications[0].kind BAD_KIND",
          "measures[0] BAD_RANGE",
        ],
      );
      return true;
    },
  );
  assert.throws(() => defineDiary({ id: "empty", symptoms: [] }), /at least one symptom/);
  assert.throws(() => defineDiary({ id: "a", symptoms: [{ id: "pain", type: "yes-no" }], triggers: ["pain"] }), /used twice/);
  assert.throws(() => defineDiary({ id: "late", dayStartsAt: "18:00", symptoms: [{ id: "p", type: "yes-no" }] }), /at most 12:00/);
});

test("a definition is frozen plain data", () => {
  assert.equal(headache.id, "headache");
  assert.equal(headache.version, 1);
  assert.deepEqual(headache.symptoms[0], { id: "pain", type: "scale", scale: [0, 3], countsFrom: 1 });
  assert.deepEqual(copd.symptoms[0], { id: "breathless", type: "scale", scale: [0, 4], countsFrom: 2 });
  assert.deepEqual(headache.triggers[3], { id: "weather", label: "Change in weather" });
  assert.throws(() => (headache.symptoms[0].countsFrom = 0), TypeError);
  assert.deepEqual(JSON.parse(JSON.stringify(headache)).medications[0], { id: "triptan", kind: "acute", maxDoses: 3 });
});

test("good entries come back tidy", () => {
  assert.deepEqual(
    headache.entry({
      day: "2026-12-09",
      triggers: ["weather", "sleep"],
      medications: { paracetamol: 2, triptan: 1 },
      symptoms: { nausea: true, pain: 2 },
      note: "  ",
    }),
    {
      day: "2026-12-09",
      symptoms: { pain: 2, nausea: true }, // the diary's order
      medications: { triptan: 1, paracetamol: 2 },
      triggers: ["sleep", "weather"],
      // a blank note is dropped
    },
  );
  assert.deepEqual(copd.entry({ day: "2026-12-09", measures: { "peak-flow": 310, temperature: 37.8 } }).measures, { "peak-flow": 310, temperature: 37.8 });
});

test("bad entries list every problem, ready to show next to the fields", () => {
  const list = headache.check({
    day: "2026-02-30",
    symptoms: { pain: 4, nausea: "yes", tinnitus: true },
    medications: { triptan: 4, aspirin: 1, paracetamol: 0 },
    triggers: ["sleep", "sleep", "moon"],
    note: 42,
    mood: "grumpy",
  });
  assert.deepEqual(
    list.map((p) => `${p.path} ${p.code}`),
    [
      "mood UNKNOWN_FIELD",
      "day BAD_DAY",
      "symptoms.pain OUT_OF_RANGE",
      "symptoms.nausea NOT_YES_NO",
      "symptoms.tinnitus UNKNOWN_SYMPTOM",
      "medications.triptan OUT_OF_RANGE",
      "medications.aspirin UNKNOWN_MEDICATION",
      "medications.paracetamol OUT_OF_RANGE",
      "triggers[1] DUPLICATE_TRIGGER",
      "triggers[2] UNKNOWN_TRIGGER",
      "note BAD_NOTE",
    ],
  );
  assert.equal(copd.check({ day: "2026-12-09", measures: { temperature: 37.85 } })[0].code, "TOO_PRECISE");
  assert.equal(copd.check({ day: "2026-12-09", measures: { spo2: 101 } })[0].code, "OUT_OF_RANGE");
  assert.equal(endo.check({ day: "2026-12-09", symptoms: { "pain-episodes": 2.5 } })[0].code, "OUT_OF_RANGE");
  assert.throws(() => headache.entry({ day: "2026-12-09", symptoms: { pain: 9 } }), (e) => e instanceof DiaryError && e.problems[0].code === "OUT_OF_RANGE");
  assert.deepEqual(headache.check({ day: "2026-12-09" }), []); // an entry may hold only a day
});

test("symptom day: yes, no — or unknown when nothing was answered", () => {
  assert.equal(headache.isSymptomDay({ day: "2026-12-09", symptoms: { pain: 1 } }), true);
  assert.equal(headache.isSymptomDay({ day: "2026-12-09", symptoms: { pain: 0, nausea: true } }), true);
  assert.equal(headache.isSymptomDay({ day: "2026-12-09", symptoms: { pain: 0, nausea: false } }), false);
  assert.equal(headache.isSymptomDay({ day: "2026-12-09", medications: { triptan: 1 } }), null);
  assert.equal(headache.isSymptomDay(null), null);
  // countsFrom: on a 0–4 scale, 1 is "a little" and doesn't count as a COPD symptom day.
  assert.equal(copd.isSymptomDay({ day: "2026-12-09", symptoms: { breathless: 1, cough: 1 } }), false);
  assert.equal(copd.isSymptomDay({ day: "2026-12-09", symptoms: { breathless: 2 } }), true);
  assert.equal(endo.isSymptomDay({ day: "2026-12-09", symptoms: { "pelvic-pain": 3, "pain-episodes": 1 } }), true);
  assert.equal(headache.completeness({ day: "2026-12-09", symptoms: { pain: 0, nausea: false, aura: false } }), "complete");
  assert.equal(headache.completeness({ day: "2026-12-09", symptoms: { pain: 0 } }), "partial");
  assert.equal(headache.completeness({ day: "2026-12-09", note: "forgot" }), "empty");
});

test("dayFor uses the diary's own dayStartsAt", () => {
  assert.equal(headache.dayFor("2026-12-10T00:30:00Z", { timeZone: "Europe/Oslo" }), "2026-12-09");
  assert.equal(copd.dayFor("2026-12-10T00:30:00Z", { timeZone: "Europe/Oslo" }), "2026-12-10");
});

test("the log tells a missing day from a good day", () => {
  const log = createLog(headache);
  log.set({ day: "2026-12-01", symptoms: { pain: 0, nausea: false, aura: false } });
  log.set({ day: "2026-12-03", symptoms: { pain: 3, nausea: true, aura: false }, medications: { triptan: 1 } });
  log.set({ day: "2026-12-04", symptoms: { pain: 1 } });
  assert.deepEqual(
    log.days("2026-12-01", "2026-12-04").map(({ day, entry }) => [day, entry ? headache.isSymptomDay(entry) : "not filled in"]),
    [["2026-12-01", false], ["2026-12-02", "not filled in"], ["2026-12-03", true], ["2026-12-04", true]],
  );
  assert.deepEqual(log.coverage("2026-11-30", "2026-12-05"), {
    days: 6,
    filled: 3,
    complete: 2,
    partial: 1,
    missing: ["2026-11-30", "2026-12-02", "2026-12-05"],
  });
  assert.equal(log.size, 3);
  assert.equal(log.first, "2026-12-01");
  assert.equal(log.last, "2026-12-04");
});

test("update merges a day bit by bit — morning, afternoon, evening", () => {
  const log = createLog(copd);
  log.update("2026-12-09", { measures: { "peak-flow": 320 } });
  log.update("2026-12-09", { symptoms: { breathless: 2 }, medications: { salbutamol: 2 } });
  log.update("2026-12-09", { measures: { spo2: 94 }, medications: { salbutamol: 4 }, note: "Windy walk" });
  assert.deepEqual(log.get("2026-12-09"), {
    day: "2026-12-09",
    symptoms: { breathless: 2 },
    medications: { salbutamol: 4 },
    measures: { "peak-flow": 320, spo2: 94 },
    note: "Windy walk",
  });
  log.update("2026-12-09", { measures: { spo2: null }, note: null });
  assert.deepEqual(log.get("2026-12-09")?.measures, { "peak-flow": 320 });
  assert.equal(log.get("2026-12-09")?.note, undefined);
  // A bad change leaves the day as it was.
  assert.throws(() => log.update("2026-12-09", { symptoms: { breathless: 9 } }), DiaryError);
  assert.equal(log.get("2026-12-09")?.symptoms?.breathless, 2);
  assert.throws(() => log.update("2026-12-09", { day: "2026-12-10" }), /can't change "day"/);
});

test("entries you get out are copies — changing them changes nothing", () => {
  const log = createLog(headache);
  log.set({ day: "2026-12-09", symptoms: { pain: 2 } });
  const e = log.get("2026-12-09");
  e.symptoms.pain = 3;
  log.entries()[0].symptoms.pain = 3;
  assert.equal(log.get("2026-12-09")?.symptoms?.pain, 2);
});

test("save and load through JSON", () => {
  const log = createLog(endo);
  log.set({ day: "2026-12-02", symptoms: { "pelvic-pain": 6, bleeding: 2 }, medications: { ibuprofen: 2 } });
  log.set({ day: "2026-11-30", symptoms: { "pelvic-pain": 1 }, note: "Æ, ø og å 👍" });
  const json = JSON.stringify(log);
  const saved = JSON.parse(json);
  assert.equal(saved.format, LOG_FORMAT);
  assert.deepEqual(saved.diary, { id: "endometriosis", version: 1 });
  assert.deepEqual(saved.entries.map((e) => e.day), ["2026-11-30", "2026-12-02"]);
  const again = createLog(endo, saved);
  assert.deepEqual(JSON.stringify(again), json);
  assert.deepEqual(createLog(endo, saved.entries).entries(), again.entries());
});

test("loading refuses another diary's log, newer versions and bad entries", () => {
  const saved = JSON.parse(JSON.stringify(createLog(headache, [{ day: "2026-12-09", symptoms: { pain: 1 } }])));
  assert.throws(() => createLog(copd, saved), /belongs to the diary "headache"/);
  const v2 = defineDiary({ id: "headache", version: 2, symptoms: [{ id: "pain", scale: [0, 3] }] });
  const fromV2 = JSON.parse(JSON.stringify(createLog(v2)));
  assert.throws(() => createLog(headache, fromV2), /version 2/);
  assert.doesNotThrow(() => createLog(v2, saved)); // an older log loads in a newer definition
  assert.throws(
    () => createLog(headache, [{ day: "2026-12-09", symptoms: { pain: 7 } }, { day: "2026-12-09" }, { day: "2026-12-10" }, { day: "2026-12-10" }]),
    (e) => e.problems.map((p) => `${p.path} ${p.code}`).join(",") === "entries[0].symptoms.pain OUT_OF_RANGE,entries[3].day DUPLICATE_DAY",
  );
  assert.throws(() => createLog(headache, { hello: 1 }), /Not a symptomkit-log/);
});

test("a long log stays quick", () => {
  const log = createLog(headache);
  const start = performance.now();
  let day = "2016-01-01";
  for (let i = 0; i < 3653; i++) {
    log.set({ day, symptoms: { pain: i % 4, nausea: i % 7 === 0 } });
    day = new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10);
  }
  const c = log.coverage("2016-01-01", "2025-12-31");
  assert.equal(c.filled, 3653);
  assert.equal(log.entries("2025-12-01", "2025-12-31").length, 31);
  assert.ok(performance.now() - start < 2000, "ten years of entries in under 2 s");
});
