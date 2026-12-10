// src/diary.js
//
// defineDiary describes one kind of diary — which symptoms, how they're
// scored, which medicines and triggers, what can be measured — and checks
// entries against it. Any condition fits: headache, COPD and endometriosis
// are just different definitions.
//
//   const headache = defineDiary({
//     id: "headache",
//     dayStartsAt: "04:00",
//     symptoms: [{ id: "pain", type: "scale", scale: [0, 3] }, { id: "nausea", type: "yes-no" }],
//     medications: [{ id: "triptan", kind: "acute" }],
//     triggers: ["sleep", "stress", "alcohol"],
//   });
//
//   headache.entry({ day: "2026-12-09", symptoms: { pain: 2, nausea: false }, medications: { triptan: 1 } });

import { DiaryError, problems, isPlainObject } from "./errors.js";
import { isDay, parseTime, dayOf } from "./day.js";
import { MED_CLASSES, classFromAtc, isAtc } from "./medclass.js";

const ID_RE = /^[a-z][a-z0-9_-]{0,39}$/i;
const ENTRY_KEYS = new Set(["day", "symptoms", "medications", "triggers", "measures", "note"]);
const MED_KINDS = ["acute", "preventive", "rescue", "other"];

/**
 * @typedef {{ id: string, type: "scale", scale: [number, number], countsFrom: number, label?: string }
 *   | { id: string, type: "yes-no", label?: string }
 *   | { id: string, type: "count", max: number, label?: string }} Symptom
 *   countsFrom: the lowest score that makes it a symptom day (default: one above the minimum)
 * @typedef {{ id: string, kind: "acute" | "preventive" | "rescue" | "other", maxDoses: number, label?: string, atc?: string, class?: import("./medclass.js").MedClass }} Medication
 *   atc: the ATC code, if given. class: for counting medication days against the ICHD-3 limits —
 *   given, or worked out from atc; left out when neither says.
 * @typedef {{ id: string, label?: string }} Trigger
 * @typedef {{ id: string, min: number, max: number, decimals: number, unit?: string, label?: string }} Measure
 *
 * @typedef {{ id: string, type?: "scale" | "yes-no" | "count", scale?: [number, number], countsFrom?: number, max?: number, label?: string }} SymptomConfig
 *
 * @typedef {object} DiaryConfig
 * @property {string} id
 * @property {number} [version] bump it when you change the definition (default 1)
 * @property {string} [dayStartsAt] "HH:MM" — entries before this count as the day before (default "00:00")
 * @property {SymptomConfig[]} symptoms
 * @property {Array<Partial<Medication> & { id: string }>} [medications]
 * @property {Array<string | Trigger>} [triggers]
 * @property {Array<Partial<Measure> & { id: string, min: number, max: number }>} [measures]
 * @property {number} [maxNoteLength] default 2000 characters
 *
 * @typedef {{ id: string, version: number, dayStartsAt: string, symptoms: Symptom[], medications: Medication[], triggers: Trigger[], measures: Measure[], maxNoteLength: number }} DiaryDefinition
 *   the definition as plain data (diary.toJSON())
 *
 * @typedef {object} Entry one day in the diary
 * @property {string} day "YYYY-MM-DD"
 * @property {Record<string, number | boolean>} [symptoms] a missing symptom = not answered (not "none")
 * @property {Record<string, number>} [medications] doses taken, by medication id
 * @property {string[]} [triggers]
 * @property {Record<string, number>} [measures]
 * @property {string} [note]
 */

/**
 * @param {DiaryConfig} config
 */
export function defineDiary(config) {
  const p = problems();
  if (!isPlainObject(config)) throw new DiaryError("defineDiary needs a definition object");

  const checkId = (/** @type {unknown} */ id, /** @type {string} */ path) => {
    if (typeof id !== "string" || !ID_RE.test(id)) p.add(path, "BAD_ID", `${JSON.stringify(id)} isn't a valid id: a letter, then letters, digits, - or _ (max 40)`);
  };
  checkId(config.id, "id");
  const version = config.version ?? 1;
  if (!Number.isInteger(version) || version < 1) p.add("version", "BAD_VERSION", "version must be a whole number ≥ 1");
  const dayStartsAt = config.dayStartsAt ?? "00:00";
  const startMinutes = parseTime(dayStartsAt);
  if (startMinutes === null) p.add("dayStartsAt", "BAD_TIME", `dayStartsAt must be "HH:MM", got ${JSON.stringify(dayStartsAt)}`);
  else if (startMinutes > 12 * 60) p.add("dayStartsAt", "BAD_TIME", "dayStartsAt can be at most 12:00 — later than that, the day would mostly be the next one");
  const maxNoteLength = config.maxNoteLength ?? 2000;
  if (!Number.isInteger(maxNoteLength) || maxNoteLength < 0) p.add("maxNoteLength", "BAD_NUMBER", "maxNoteLength must be a whole number ≥ 0");

  /** @type {Set<string>} */
  const seen = new Set();
  /** @param {string} id @param {string} path */
  const unique = (id, path) => {
    if (seen.has(id)) p.add(path, "DUPLICATE_ID", `"${id}" is used twice — symptom, medication, trigger and measure ids must all differ`);
    seen.add(id);
  };

  /** @type {Symptom[]} */
  const symptoms = [];
  if (!Array.isArray(config.symptoms) || config.symptoms.length === 0) p.add("symptoms", "REQUIRED", "a diary needs at least one symptom");
  else {
    config.symptoms.forEach((s, i) => {
      const path = `symptoms[${i}]`;
      if (!isPlainObject(s)) return p.add(path, "BAD_SYMPTOM", "each symptom is an object like { id, type }");
      checkId(s.id, `${path}.id`);
      unique(s.id, `${path}.id`);
      const type = s.type ?? (s.scale ? "scale" : undefined);
      const label = typeof s.label === "string" ? { label: s.label } : {};
      if (type === "scale") {
        const sc = s.scale;
        if (!Array.isArray(sc) || sc.length !== 2 || !Number.isInteger(sc[0]) || !Number.isInteger(sc[1]) || sc[0] >= sc[1] || sc[1] - sc[0] > 100) {
          return p.add(`${path}.scale`, "BAD_SCALE", "scale must be [min, max]: whole numbers, min < max, at most 100 apart");
        }
        const countsFrom = s.countsFrom ?? sc[0] + 1;
        if (!Number.isInteger(countsFrom) || countsFrom <= sc[0] || countsFrom > sc[1]) {
          return p.add(`${path}.countsFrom`, "BAD_THRESHOLD", `countsFrom must be a whole number above ${sc[0]} and at most ${sc[1]}`);
        }
        symptoms.push({ id: s.id, type, scale: [sc[0], sc[1]], countsFrom, ...label });
      } else if (type === "yes-no") {
        symptoms.push({ id: s.id, type, ...label });
      } else if (type === "count") {
        const max = s.max ?? 100;
        if (!Number.isInteger(max) || max < 1) return p.add(`${path}.max`, "BAD_NUMBER", "max must be a whole number ≥ 1");
        symptoms.push({ id: s.id, type, max, ...label });
      } else {
        p.add(`${path}.type`, "BAD_TYPE", `type must be "scale", "yes-no" or "count", got ${JSON.stringify(s.type)}`);
      }
    });
  }

  /** @type {Medication[]} */
  const medications = [];
  if (config.medications !== undefined && !Array.isArray(config.medications)) p.add("medications", "BAD_LIST", "medications must be a list");
  (config.medications ?? []).forEach((m, i) => {
    const path = `medications[${i}]`;
    if (!isPlainObject(m)) return p.add(path, "BAD_MEDICATION", "each medication is an object like { id, kind }");
    checkId(m.id, `${path}.id`);
    unique(m.id, `${path}.id`);
    const kind = m.kind ?? "other";
    if (!MED_KINDS.includes(kind)) p.add(`${path}.kind`, "BAD_KIND", `kind must be one of ${MED_KINDS.join(", ")}`);
    const maxDoses = m.maxDoses ?? 20;
    if (!Number.isInteger(maxDoses) || maxDoses < 1) p.add(`${path}.maxDoses`, "BAD_NUMBER", "maxDoses must be a whole number ≥ 1");
    if (m.atc !== undefined && !isAtc(m.atc)) p.add(`${path}.atc`, "BAD_ATC", `atc must be an ATC code like "N02CC01", got ${JSON.stringify(m.atc)}`);
    if (m.class !== undefined && !MED_CLASSES.includes(/** @type {any} */ (m.class)))
      p.add(`${path}.class`, "BAD_CLASS", `class must be one of ${MED_CLASSES.join(", ")}`);
    // A class given by hand wins over the one from the ATC code
    const medClass = MED_CLASSES.includes(/** @type {any} */ (m.class)) ? m.class : isAtc(m.atc) ? classFromAtc(m.atc) : undefined;
    medications.push({
      id: m.id,
      kind: /** @type {Medication["kind"]} */ (kind),
      maxDoses,
      ...(typeof m.label === "string" ? { label: m.label } : {}),
      ...(isAtc(m.atc) ? { atc: m.atc } : {}),
      ...(medClass ? { class: medClass } : {}),
    });
  });

  /** @type {Trigger[]} */
  const triggers = [];
  if (config.triggers !== undefined && !Array.isArray(config.triggers)) p.add("triggers", "BAD_LIST", "triggers must be a list");
  (config.triggers ?? []).forEach((t, i) => {
    const path = `triggers[${i}]`;
    const id = typeof t === "string" ? t : isPlainObject(t) ? t.id : undefined;
    checkId(id, path);
    unique(/** @type {string} */ (id), path);
    triggers.push({ id: /** @type {string} */ (id), ...(isPlainObject(t) && typeof t.label === "string" ? { label: t.label } : {}) });
  });

  /** @type {Measure[]} */
  const measures = [];
  if (config.measures !== undefined && !Array.isArray(config.measures)) p.add("measures", "BAD_LIST", "measures must be a list");
  (config.measures ?? []).forEach((m, i) => {
    const path = `measures[${i}]`;
    if (!isPlainObject(m)) return p.add(path, "BAD_MEASURE", "each measure is an object like { id, min, max }");
    checkId(m.id, `${path}.id`);
    unique(m.id, `${path}.id`);
    const decimals = m.decimals ?? 0;
    if (typeof m.min !== "number" || typeof m.max !== "number" || !Number.isFinite(m.min) || !Number.isFinite(m.max) || m.min >= m.max) {
      p.add(path, "BAD_RANGE", "min and max must be numbers with min < max");
    }
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > 4) p.add(`${path}.decimals`, "BAD_NUMBER", "decimals must be 0–4");
    measures.push({ id: m.id, min: m.min, max: m.max, decimals, ...(typeof m.unit === "string" ? { unit: m.unit } : {}), ...(typeof m.label === "string" ? { label: m.label } : {}) });
  });

  if (!p.ok) throw new DiaryError(`The diary definition${typeof config.id === "string" ? ` "${config.id}"` : ""} has problems:`, p.list);

  const symptomById = new Map(symptoms.map((s) => [s.id, s]));
  const medicationById = new Map(medications.map((m) => [m.id, m]));
  const triggerIds = new Set(triggers.map((t) => t.id));
  const measureById = new Map(measures.map((m) => [m.id, m]));

  /**
   * Every problem with an entry (an empty list means it's fine).
   * @param {unknown} entry
   * @returns {import("./errors.js").Problem[]}
   */
  function check(entry) {
    const q = problems();
    if (!isPlainObject(entry)) {
      q.add("", "BAD_ENTRY", "an entry is an object like { day, symptoms }");
      return q.list;
    }
    for (const key of Object.keys(entry)) if (!ENTRY_KEYS.has(key)) q.add(key, "UNKNOWN_FIELD", `entries have no "${key}" — use ${[...ENTRY_KEYS].join(", ")}`);
    if (!isDay(entry.day)) q.add("day", "BAD_DAY", `day must be a real "YYYY-MM-DD" day, got ${JSON.stringify(entry.day)}`);

    if (entry.symptoms !== undefined) {
      if (!isPlainObject(entry.symptoms)) q.add("symptoms", "BAD_SYMPTOMS", "symptoms is an object: { [symptomId]: value }");
      else {
        for (const [id, value] of Object.entries(entry.symptoms)) {
          const s = symptomById.get(id);
          const path = `symptoms.${id}`;
          if (!s) q.add(path, "UNKNOWN_SYMPTOM", `this diary has no symptom "${id}"`);
          else if (s.type === "yes-no") {
            if (typeof value !== "boolean") q.add(path, "NOT_YES_NO", `${id} is yes/no: true or false`);
          } else if (s.type === "scale") {
            if (!Number.isInteger(value) || /** @type {number} */ (value) < s.scale[0] || /** @type {number} */ (value) > s.scale[1]) {
              q.add(path, "OUT_OF_RANGE", `${id} is scored ${s.scale[0]}–${s.scale[1]}, got ${JSON.stringify(value)}`);
            }
          } else if (!Number.isInteger(value) || /** @type {number} */ (value) < 0 || /** @type {number} */ (value) > s.max) {
            q.add(path, "OUT_OF_RANGE", `${id} is a count from 0 to ${s.max}, got ${JSON.stringify(value)}`);
          }
        }
      }
    }

    if (entry.medications !== undefined) {
      if (!isPlainObject(entry.medications)) q.add("medications", "BAD_MEDICATIONS", "medications is an object: { [medicationId]: doses }");
      else {
        for (const [id, doses] of Object.entries(entry.medications)) {
          const m = medicationById.get(id);
          const path = `medications.${id}`;
          if (!m) q.add(path, "UNKNOWN_MEDICATION", `this diary has no medication "${id}"`);
          else if (!Number.isInteger(doses) || /** @type {number} */ (doses) < 1 || /** @type {number} */ (doses) > m.maxDoses) {
            q.add(path, "OUT_OF_RANGE", `doses of ${id} must be a whole number from 1 to ${m.maxDoses} (leave it out for none), got ${JSON.stringify(doses)}`);
          }
        }
      }
    }

    if (entry.triggers !== undefined) {
      if (!Array.isArray(entry.triggers)) q.add("triggers", "BAD_TRIGGERS", "triggers is a list of trigger ids");
      else {
        const used = new Set();
        entry.triggers.forEach((t, i) => {
          if (typeof t !== "string" || !triggerIds.has(t)) q.add(`triggers[${i}]`, "UNKNOWN_TRIGGER", `this diary has no trigger ${JSON.stringify(t)}`);
          else if (used.has(t)) q.add(`triggers[${i}]`, "DUPLICATE_TRIGGER", `"${t}" is listed twice`);
          used.add(t);
        });
      }
    }

    if (entry.measures !== undefined) {
      if (!isPlainObject(entry.measures)) q.add("measures", "BAD_MEASURES", "measures is an object: { [measureId]: number }");
      else {
        for (const [id, value] of Object.entries(entry.measures)) {
          const m = measureById.get(id);
          const path = `measures.${id}`;
          if (!m) q.add(path, "UNKNOWN_MEASURE", `this diary has no measure "${id}"`);
          else if (typeof value !== "number" || !Number.isFinite(value) || value < m.min || value > m.max) {
            q.add(path, "OUT_OF_RANGE", `${id} must be between ${m.min} and ${m.max}${m.unit ? ` ${m.unit}` : ""}, got ${JSON.stringify(value)}`);
          } else if (Math.round(value * 10 ** m.decimals) / 10 ** m.decimals !== value) {
            q.add(path, "TOO_PRECISE", `${id} has at most ${m.decimals} decimal${m.decimals === 1 ? "" : "s"}, got ${value}`);
          }
        }
      }
    }

    if (entry.note !== undefined) {
      if (typeof entry.note !== "string") q.add("note", "BAD_NOTE", "note is text");
      else if (entry.note.length > maxNoteLength) q.add("note", "TOO_LONG", `note is ${entry.note.length} characters; the limit is ${maxNoteLength}`);
    }
    return q.list;
  }

  /**
   * A checked, tidy copy of an entry: empty sections dropped, keys sorted,
   * triggers in the diary's order. Throws a DiaryError listing every problem.
   * @param {unknown} input
   * @returns {Entry}
   */
  function entry(input) {
    const list = check(input);
    if (list.length) throw new DiaryError(`That entry for ${JSON.stringify(/** @type {any} */ (input)?.day)} has problems:`, list);
    const e = /** @type {Entry} */ (input);
    /** @type {Entry} */
    const out = { day: e.day };
    const sorted = (/** @type {Record<string, any>} */ obj, /** @type {string[]} */ order) => {
      /** @type {Record<string, any>} */
      const o = {};
      for (const id of order) if (obj[id] !== undefined) o[id] = obj[id];
      return o;
    };
    if (e.symptoms && Object.keys(e.symptoms).length) out.symptoms = sorted(e.symptoms, symptoms.map((s) => s.id));
    if (e.medications && Object.keys(e.medications).length) out.medications = sorted(e.medications, medications.map((m) => m.id));
    if (e.triggers && e.triggers.length) out.triggers = triggers.map((t) => t.id).filter((id) => e.triggers?.includes(id));
    if (e.measures && Object.keys(e.measures).length) out.measures = sorted(e.measures, measures.map((m) => m.id));
    if (e.note !== undefined && e.note.trim() !== "") out.note = e.note;
    return out;
  }

  /**
   * Was this a symptom day? true, false — or null when no symptom was
   * answered, because "not answered" is not the same as "no symptoms".
   * @param {Entry | null | undefined} e
   */
  function isSymptomDay(e) {
    if (!e?.symptoms) return null;
    let answered = false;
    for (const s of symptoms) {
      const v = e.symptoms[s.id];
      if (v === undefined) continue;
      answered = true;
      if (s.type === "yes-no" ? v === true : s.type === "scale" ? /** @type {number} */ (v) >= s.countsFrom : /** @type {number} */ (v) > 0) return true;
    }
    return answered ? false : null;
  }

  /**
   * How much of the entry was filled in: every symptom answered ("complete"),
   * some ("partial"), or none ("empty" — maybe only a note or medication).
   * @param {Entry | null | undefined} e
   * @returns {"complete" | "partial" | "empty"}
   */
  function completeness(e) {
    const n = symptoms.filter((s) => e?.symptoms?.[s.id] !== undefined).length;
    return n === symptoms.length ? "complete" : n > 0 ? "partial" : "empty";
  }

  const definition = deepFreeze({
    id: config.id,
    version,
    dayStartsAt,
    symptoms,
    medications,
    triggers,
    measures,
    maxNoteLength,
  });

  return Object.freeze({
    ...definition,
    check,
    entry,
    isSymptomDay,
    completeness,
    /**
     * The diary day for a moment, using this diary's dayStartsAt.
     * @param {Date | number | string} instant
     * @param {import("./day.js").ZoneOptions} zone
     */
    dayFor: (instant, zone) => dayOf(instant, { ...zone, dayStartsAt }),
    /**
     * The definition as plain data, e.g. to store next to the entries.
     * @returns {import("./diary.js").DiaryDefinition}
     */
    toJSON: () => JSON.parse(JSON.stringify(definition)),
  });
}

/** @template T @param {T} value @returns {T} */
function deepFreeze(value) {
  if (value && typeof value === "object") {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

/** @typedef {ReturnType<typeof defineDiary>} Diary */
