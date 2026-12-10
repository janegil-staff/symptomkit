// examples/demo/diaries.js
//
// Three diaries for the demo — the same library, three conditions — and a
// generator of realistic sample data, seeded so it's the same every time.
// Runs in the browser and in Node (test/demo.test.js).

import { defineDiary, eachDay, addDays } from "symptomkit";

export const DIARIES = {
  headache: {
    name: "Headache",
    diary: defineDiary({
      id: "headache",
      dayStartsAt: "04:00",
      symptoms: [
        { id: "pain", type: "scale", scale: [0, 3], label: "Headache" },
        { id: "nausea", type: "yes-no", label: "Nausea" },
        { id: "aura", type: "yes-no", label: "Aura" },
      ],
      medications: [
        { id: "triptan", kind: "acute", maxDoses: 3, label: "Sumatriptan", atc: "N02CC01" },
        { id: "paracetamol", kind: "acute", maxDoses: 8, label: "Paracetamol", atc: "N02BE01" },
        { id: "propranolol", kind: "preventive", maxDoses: 2, label: "Propranolol" },
      ],
      triggers: [
        { id: "sleep", label: "Poor sleep" },
        { id: "stress", label: "Stress" },
        { id: "alcohol", label: "Alcohol" },
        { id: "screen", label: "Long screen time" },
      ],
      measures: [{ id: "sleep-hours", min: 0, max: 16, decimals: 1, unit: "h", label: "Sleep" }],
    }),
    scaleWords: ["None", "Mild", "Moderate", "Severe"],
  },
  copd: {
    name: "COPD",
    diary: defineDiary({
      id: "copd",
      symptoms: [
        { id: "breathless", scale: [0, 4], countsFrom: 2, label: "Breathlessness" },
        { id: "cough", scale: [0, 4], countsFrom: 2, label: "Cough" },
        { id: "sputum", type: "yes-no", label: "Coloured sputum" },
      ],
      medications: [
        { id: "salbutamol", kind: "rescue", maxDoses: 12, label: "Salbutamol" },
        { id: "tiotropium", kind: "preventive", maxDoses: 1, label: "Tiotropium" },
      ],
      triggers: [
        { id: "cold", label: "Cold air" },
        { id: "infection", label: "Cold or flu" },
        { id: "pollen", label: "Pollen" },
      ],
      measures: [
        { id: "peak-flow", min: 50, max: 900, unit: "L/min", label: "Peak flow" },
        { id: "spo2", min: 70, max: 100, unit: "%", label: "Oxygen saturation" },
      ],
    }),
    scaleWords: ["None", "A little", "Some", "Quite a lot", "Very much"],
  },
  endometriosis: {
    name: "Endometriosis",
    diary: defineDiary({
      id: "endometriosis",
      symptoms: [
        { id: "pelvic-pain", type: "scale", scale: [0, 10], countsFrom: 4, label: "Pelvic pain" },
        { id: "bleeding", type: "scale", scale: [0, 3], label: "Bleeding" },
        { id: "pain-episodes", type: "count", max: 20, label: "Pain episodes" },
        { id: "fatigue", type: "yes-no", label: "Fatigue" },
      ],
      medications: [
        { id: "ibuprofen", kind: "acute", maxDoses: 6, label: "Ibuprofen" },
        { id: "hormonal", kind: "preventive", maxDoses: 1, label: "Hormonal treatment" },
      ],
      triggers: [
        { id: "period", label: "Period" },
        { id: "exercise", label: "Hard exercise" },
        { id: "stress", label: "Stress" },
      ],
    }),
    scaleWords: null,
  },
};

/** A small seeded random generator (mulberry32). @param {number} seed */
function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * About four months of believable entries ending on `today`, with forgotten
 * days, triggers that really do matter, and a treatment that starts helping
 * halfway through.
 * @param {keyof typeof DIARIES} kind
 * @param {string} today
 * @param {number} [seed]
 */
export function sampleEntries(kind, today, seed = 42) {
  const rnd = random(seed);
  const days = eachDay(addDays(today, -129), today);
  const entries = [];
  for (const [i, day] of days.entries()) {
    if (rnd() < 0.07) continue; // forgot to fill in
    const late = i / days.length; // 0 → 1 over the period
    if (kind === "headache") {
      const sleep = rnd() < 0.22;
      const stress = rnd() < 0.18;
      const alcohol = rnd() < 0.1;
      const screen = rnd() < 0.3;
      const risk = 0.1 + (sleep ? 0.5 : 0) + (stress ? 0.4 : 0) - (late > 0.6 ? 0.06 : 0);
      const pain = rnd() < risk ? 1 + Math.floor(rnd() * 3) : 0;
      const e = {
        day,
        symptoms: { pain, nausea: pain >= 2 && rnd() < 0.6, aura: pain === 3 && rnd() < 0.35 },
        measures: { "sleep-hours": Math.round((sleep ? 4.5 + rnd() * 1.5 : 6.5 + rnd() * 2) * 10) / 10 },
      };
      const meds = {};
      if (pain >= 2) meds.triptan = 1;
      else if (pain === 1 && rnd() < 0.7) meds.paracetamol = 2;
      if (late > 0.45) meds.propranolol = 1;
      if (Object.keys(meds).length) e.medications = meds;
      const triggers = [sleep && "sleep", stress && "stress", alcohol && "alcohol", screen && "screen"].filter(Boolean);
      if (triggers.length) e.triggers = triggers;
      if (pain === 3 && rnd() < 0.3) e.note = "Had to lie down in a dark room.";
      entries.push(e);
    } else if (kind === "copd") {
      const cold = rnd() < 0.3;
      const infection = i > 80 && i < 92;
      const pollen = rnd() < 0.08;
      const base = infection ? 2.6 : cold ? 1.6 : 0.9;
      const clamp = (/** @type {number} */ v) => Math.max(0, Math.min(4, Math.round(v)));
      const breathless = clamp(base + (rnd() - 0.5) * 1.6);
      const cough = clamp(base - 0.3 + (rnd() - 0.5) * 1.8);
      const e = {
        day,
        symptoms: { breathless, cough, sputum: infection && rnd() < 0.7 },
        medications: { tiotropium: 1, ...(breathless >= 2 ? { salbutamol: breathless + Math.floor(rnd() * 3) } : {}) },
        measures: { "peak-flow": Math.round(340 - breathless * 22 - rnd() * 15), spo2: Math.round(95 - breathless * 0.9 - rnd()) },
      };
      const triggers = [cold && "cold", infection && "infection", pollen && "pollen"].filter(Boolean);
      if (triggers.length) e.triggers = triggers;
      if (i === 81) e.note = "Started with a cold from the grandchildren.";
      entries.push(e);
    } else {
      const cycleDay = (i + 9) % 28;
      const period = cycleDay < 5;
      const exercise = rnd() < 0.15;
      const stress = rnd() < 0.15;
      const treated = late > 0.5;
      const painBase = (period ? 6.5 : 1.5) + (exercise ? 1.5 : 0) + (stress ? 1 : 0) - (treated ? 1.5 : 0);
      const pain = Math.max(0, Math.min(10, Math.round(painBase + (rnd() - 0.5) * 3)));
      const e = {
        day,
        symptoms: {
          "pelvic-pain": pain,
          bleeding: period ? 1 + Math.floor(rnd() * 3) : 0,
          "pain-episodes": pain >= 4 ? 1 + Math.floor(rnd() * 3) : 0,
          fatigue: pain >= 5 || rnd() < 0.15,
        },
      };
      const meds = {};
      if (pain >= 4) meds.ibuprofen = 1 + Math.floor(rnd() * 3);
      if (treated) meds.hormonal = 1;
      if (Object.keys(meds).length) e.medications = meds;
      const triggers = [period && "period", exercise && "exercise", stress && "stress"].filter(Boolean);
      if (triggers.length) e.triggers = triggers;
      entries.push(e);
    }
  }
  return entries;
}

/** Labels by id, for reports and FHIR, from a definition. @param {any} diary */
export function labelsOf(diary) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const x of [...diary.symptoms, ...diary.medications, ...diary.triggers, ...diary.measures]) if (x.label) out[x.id] = x.label;
  return out;
}
