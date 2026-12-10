// src/fhir.js
//
// The diary in HL7 FHIR R4, the format health-record systems speak:
//
//   Questionnaire            the diary definition: one per diary and version
//   QuestionnaireResponse    one per filled-in day, linked to the Questionnaire
//   Observation              optional, for items you give a code (LOINC, SNOMED CT)
//
// all in a Bundle of type "collection". fromFhir reads the
// QuestionnaireResponses back into entries, so a diary can move between
// apps, or be restored from a backup, without losing anything.
//
//   const bundle = toFhir(log, {
//     subject: { reference: "Patient/123" },
//     codes: { "peak-flow": { system: "http://loinc.org", code: "19935-6", display: "Peak expiratory flow", unit: "L/min" } },
//   });
//   const { entries, problems } = fromFhir(copd, bundle);
//
// Resource ids are UUIDs made from the diary and the day (version 5), so
// exporting the same diary twice gives the same ids.

import { DiaryError, isPlainObject } from "./errors.js";
import { isDay, compareDays } from "./day.js";

/** @typedef {import("./diary.js").Diary} Diary */
/** @typedef {import("./diary.js").Entry} Entry */
/** @typedef {ReturnType<typeof import("./log.js").createLog>} Log */

const UCUM = "http://unitsofmeasure.org";
const EXT_MIN = "http://hl7.org/fhir/StructureDefinition/minValue";
const EXT_MAX = "http://hl7.org/fhir/StructureDefinition/maxValue";
const EXT_UNIT = "http://hl7.org/fhir/StructureDefinition/questionnaire-unit";

// ---------------------------------------------------------------- UUID v5

/** SHA-1 of bytes (for name-based UUIDs). @param {Uint8Array} bytes */
function sha1(bytes) {
  const ml = bytes.length * 8;
  const withOne = bytes.length + 1;
  const total = Math.ceil((withOne + 8) / 64) * 64;
  const msg = new Uint8Array(total);
  msg.set(bytes);
  msg[bytes.length] = 0x80;
  const view = new DataView(msg.buffer);
  view.setUint32(total - 8, Math.floor(ml / 2 ** 32));
  view.setUint32(total - 4, ml >>> 0);
  let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0;
  const w = new Uint32Array(80);
  const rotl = (/** @type {number} */ x, /** @type {number} */ n) => (x << n) | (x >>> (32 - n));
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 80; i++) w[i] = rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let i = 0; i < 80; i++) {
      const [f, k] = i < 20 ? [(b & c) | (~b & d), 0x5a827999] : i < 40 ? [b ^ c ^ d, 0x6ed9eba1] : i < 60 ? [(b & c) | (b & d) | (c & d), 0x8f1bbcdc] : [b ^ c ^ d, 0xca62c1d6];
      const t = (rotl(a, 5) + f + e + k + w[i]) >>> 0;
      e = d;
      d = c;
      c = rotl(b, 30) >>> 0;
      b = a;
      a = t;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
  }
  const out = new Uint8Array(20);
  const ov = new DataView(out.buffer);
  [h0, h1, h2, h3, h4].forEach((h, i) => ov.setUint32(i * 4, h));
  return out;
}

/** UTF-8 bytes, without relying on TextEncoder (older Hermes). @param {string} s */
function utf8(s) {
  /** @type {number[]} */
  const out = [];
  for (const ch of s) {
    const c = /** @type {number} */ (ch.codePointAt(0));
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return Uint8Array.from(out);
}

/** The RFC 4122 URL namespace. */
const NS_URL = "6ba7b811-9dad-11d1-80b4-00c04fd430c8";

/**
 * A name-based (version 5) UUID: the same name always gives the same UUID.
 * @param {string} name
 * @param {string} [namespace] a UUID (default: the URL namespace)
 */
export function uuidV5(name, namespace = NS_URL) {
  const ns = namespace.replace(/-/g, "");
  if (!/^[0-9a-f]{32}$/i.test(ns)) throw new DiaryError(`"${namespace}" is not a UUID`);
  const nsBytes = Uint8Array.from(ns.match(/../g)?.map((h) => parseInt(h, 16)) ?? []);
  const nameBytes = utf8(name);
  const all = new Uint8Array(16 + nameBytes.length);
  all.set(nsBytes);
  all.set(nameBytes, 16);
  const h = sha1(all).slice(0, 16);
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const hex = Array.from(h, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// ---------------------------------------------------------------- export

/**
 * @typedef {object} FhirCode
 * @property {string} system e.g. "http://loinc.org" or "http://snomed.info/sct"
 * @property {string} code
 * @property {string} [display]
 * @property {string} [unit] a UCUM unit for measures, e.g. "L/min", "%", "Cel"
 */

/**
 * @typedef {object} FhirOptions
 * @property {string} [from] first day to include (default: the log's first)
 * @property {string} [to] last day (default: the log's last)
 * @property {{ reference?: string, identifier?: { system?: string, value: string }, display?: string }} [subject]
 *   who the diary is about, e.g. { reference: "Patient/123" }
 * @property {string} [baseUrl] where your diaries' canonical URLs live (default "urn:symptomkit")
 * @property {Record<string, string>} [labels] names for symptoms, medicines, triggers and measures
 * @property {Record<string, FhirCode>} [codes] items that should also become Observations
 * @property {boolean} [includeQuestionnaire] put the Questionnaire in the bundle (default true)
 * @property {Date | number} [now] the bundle's timestamp (default now)
 */

/**
 * The diary's definition as a FHIR Questionnaire.
 * @param {Diary} diary
 * @param {Pick<FhirOptions, "baseUrl" | "labels">} [options]
 */
export function toQuestionnaire(diary, options = {}) {
  const base = options.baseUrl ?? "urn:symptomkit";
  const label = (/** @type {{ id: string, label?: string }} */ x) => options.labels?.[x.id] ?? x.label ?? x.id;
  /** @type {any[]} */
  const items = [{ linkId: "day", text: "Day", type: "date", required: true }];
  items.push({
    linkId: "symptoms",
    text: "Symptoms",
    type: "group",
    item: diary.symptoms.map((s) => {
      if (s.type === "yes-no") return { linkId: `symptoms.${s.id}`, text: label(s), type: "boolean" };
      const [min, max] = s.type === "scale" ? s.scale : [0, s.max];
      return {
        linkId: `symptoms.${s.id}`,
        text: label(s),
        type: "integer",
        extension: [
          { url: EXT_MIN, valueInteger: min },
          { url: EXT_MAX, valueInteger: max },
        ],
      };
    }),
  });
  if (diary.medications.length) {
    items.push({
      linkId: "medications",
      text: "Medication (doses)",
      type: "group",
      item: diary.medications.map((m) => ({
        linkId: `medications.${m.id}`,
        text: label(m),
        // the WHO ATC code, when the diary gives one
        ...(m.atc ? { code: [{ system: "http://www.whocc.no/atc", code: m.atc }] } : {}),
        type: "integer",
        extension: [
          { url: EXT_MIN, valueInteger: 1 },
          { url: EXT_MAX, valueInteger: m.maxDoses },
        ],
      })),
    });
  }
  if (diary.triggers.length) {
    items.push({
      linkId: "triggers",
      text: "Triggers",
      type: "choice",
      repeats: true,
      answerOption: diary.triggers.map((t) => ({ valueCoding: { system: `${base}/CodeSystem/${diary.id}-triggers`, code: t.id, display: label(t) } })),
    });
  }
  if (diary.measures.length) {
    items.push({
      linkId: "measures",
      text: "Measurements",
      type: "group",
      item: diary.measures.map((m) => {
        const type = m.decimals > 0 ? "decimal" : "integer";
        const v = type === "decimal" ? "valueDecimal" : "valueInteger";
        /** @type {any[]} */
        const extension = [
          { url: EXT_MIN, [v]: m.min },
          { url: EXT_MAX, [v]: m.max },
        ];
        if (m.unit) extension.push({ url: EXT_UNIT, valueCoding: { display: m.unit } });
        return { linkId: `measures.${m.id}`, text: label(m), type, extension };
      }),
    });
  }
  items.push({ linkId: "note", text: "Note", type: "text", maxLength: diary.maxNoteLength });

  return {
    resourceType: "Questionnaire",
    id: uuidV5(`${base}/Questionnaire/${diary.id}|${diary.version}`),
    url: `${base}/Questionnaire/${diary.id}`,
    version: String(diary.version),
    name: diary.id.replace(/[^A-Za-z0-9]/g, "_").replace(/^[^A-Za-z]/, "D"),
    title: diary.id,
    status: "active",
    subjectType: ["Patient"],
    item: items,
  };
}

/**
 * The log as a FHIR R4 Bundle.
 * @param {Log} log
 * @param {FhirOptions} [options]
 */
export function toFhir(log, options = {}) {
  const diary = log.diary;
  const base = options.baseUrl ?? "urn:symptomkit";
  const questionnaire = toQuestionnaire(diary, options);
  const canonical = `${questionnaire.url}|${questionnaire.version}`;
  const subject = options.subject ? checkSubject(options.subject) : undefined;
  const codes = options.codes ?? {};
  const knownIds = new Set([...diary.symptoms, ...diary.medications, ...diary.measures].map((x) => x.id));
  for (const [id, c] of Object.entries(codes)) {
    if (!knownIds.has(id)) throw new DiaryError(`codes.${id}: this diary has no symptom, medication or measure "${id}"`);
    if (!c || typeof c.system !== "string" || typeof c.code !== "string") throw new DiaryError(`codes.${id} needs a system and a code`);
  }
  const from = options.from ?? log.first;
  const to = options.to ?? log.last;
  const entries = from && to ? log.entries(from, to) : [];
  const label = (/** @type {{ id: string, label?: string }} */ x) => options.labels?.[x.id] ?? x.label ?? x.id;

  /** @type {any[]} */
  const resources = [];
  if (options.includeQuestionnaire ?? true) resources.push(questionnaire);

  for (const e of entries) {
    const id = uuidV5(`${base}/QuestionnaireResponse/${diary.id}/${e.day}`);
    /** @type {any[]} */
    const items = [{ linkId: "day", answer: [{ valueDate: e.day }] }];
    const symptomItems = diary.symptoms
      .filter((s) => e.symptoms?.[s.id] !== undefined)
      .map((s) => {
        const v = /** @type {number | boolean} */ (e.symptoms?.[s.id]);
        return { linkId: `symptoms.${s.id}`, answer: [s.type === "yes-no" ? { valueBoolean: v } : { valueInteger: v }] };
      });
    if (symptomItems.length) items.push({ linkId: "symptoms", item: symptomItems });
    const medItems = diary.medications
      .filter((m) => e.medications?.[m.id] !== undefined)
      .map((m) => ({ linkId: `medications.${m.id}`, answer: [{ valueInteger: e.medications?.[m.id] }] }));
    if (medItems.length) items.push({ linkId: "medications", item: medItems });
    if (e.triggers?.length) {
      items.push({
        linkId: "triggers",
        answer: e.triggers.map((t) => {
          const def = /** @type {{ id: string, label?: string }} */ (diary.triggers.find((x) => x.id === t));
          return { valueCoding: { system: `${base}/CodeSystem/${diary.id}-triggers`, code: t, display: label(def) } };
        }),
      });
    }
    const measureItems = diary.measures
      .filter((m) => e.measures?.[m.id] !== undefined)
      .map((m) => {
        const v = /** @type {number} */ (e.measures?.[m.id]);
        return { linkId: `measures.${m.id}`, answer: [m.decimals > 0 ? { valueDecimal: v } : { valueInteger: v }] };
      });
    if (measureItems.length) items.push({ linkId: "measures", item: measureItems });
    if (e.note) items.push({ linkId: "note", answer: [{ valueString: e.note }] });

    resources.push({
      resourceType: "QuestionnaireResponse",
      id,
      questionnaire: canonical,
      status: diary.completeness(e) === "complete" ? "completed" : "in-progress",
      ...(subject ? { subject } : {}),
      authored: e.day,
      item: items,
    });

    // Observations for the items you coded.
    for (const [itemId, code] of Object.entries(codes)) {
      const symptom = diary.symptoms.find((s) => s.id === itemId);
      const measure = diary.measures.find((m) => m.id === itemId);
      const med = diary.medications.find((m) => m.id === itemId);
      const raw = symptom ? e.symptoms?.[itemId] : measure ? e.measures?.[itemId] : med ? e.medications?.[itemId] : undefined;
      if (raw === undefined) continue;
      /** @type {any} */
      let value;
      if (typeof raw === "boolean") value = { valueBoolean: raw };
      else if (measure) {
        value = { valueQuantity: { value: raw, ...(code.unit ?? measure.unit ? { unit: code.unit ?? measure.unit } : {}), ...(code.unit ? { system: UCUM, code: code.unit } : {}) } };
      } else value = { valueInteger: raw };
      resources.push({
        resourceType: "Observation",
        id: uuidV5(`${base}/Observation/${diary.id}/${e.day}/${itemId}`),
        status: "final",
        code: { coding: [{ system: code.system, code: code.code, ...(code.display ? { display: code.display } : {}) }], text: label(symptom ?? measure ?? /** @type {any} */ (med)) },
        ...(subject ? { subject } : {}),
        effectiveDateTime: e.day,
        derivedFrom: [{ reference: `urn:uuid:${id}` }],
        ...value,
      });
    }
  }

  const now = options.now ?? Date.now();
  return {
    resourceType: "Bundle",
    id: uuidV5(`${base}/Bundle/${diary.id}/${from ?? ""}/${to ?? ""}`),
    type: "collection",
    timestamp: new Date(now).toISOString(),
    entry: resources.map((r) => ({ fullUrl: `urn:uuid:${r.id}`, resource: r })),
  };
}

/** @param {any} subject */
function checkSubject(subject) {
  if (!isPlainObject(subject) || !(typeof subject.reference === "string" || isPlainObject(subject.identifier))) {
    throw new DiaryError('subject must be a FHIR Reference: { reference: "Patient/123" } or { identifier: { system, value } }');
  }
  return JSON.parse(JSON.stringify(subject));
}

// ---------------------------------------------------------------- import

/**
 * Entries from a FHIR Bundle (or a list of resources, or one
 * QuestionnaireResponse) made by toFhir — or by any system that fills in the
 * same Questionnaire. Every entry is checked against the diary; responses
 * for other questionnaires are skipped.
 * @param {Diary} diary
 * @param {unknown} input
 * @param {{ baseUrl?: string }} [options]
 * @returns {{ entries: Entry[], problems: import("./errors.js").Problem[], skipped: number }}
 */
export function fromFhir(diary, input, options = {}) {
  const base = options.baseUrl ?? "urn:symptomkit";
  const url = `${base}/Questionnaire/${diary.id}`;
  /** @type {any[]} */
  let resources;
  const i = /** @type {any} */ (input);
  if (Array.isArray(i)) resources = i;
  else if (isPlainObject(i) && i.resourceType === "Bundle") resources = (Array.isArray(i.entry) ? i.entry : []).map((/** @type {any} */ x) => x?.resource);
  else if (isPlainObject(i) && i.resourceType === "QuestionnaireResponse") resources = [i];
  else throw new DiaryError("fromFhir needs a FHIR Bundle, a list of resources or a QuestionnaireResponse");

  /** @type {import("./errors.js").Problem[]} */
  const problems = [];
  /** @type {Map<string, Entry>} */
  const byDay = new Map();
  let skipped = 0;

  resources.forEach((r, index) => {
    if (!isPlainObject(r) || r.resourceType !== "QuestionnaireResponse") return;
    const path = `QuestionnaireResponse[${index}]`;
    const [qUrl, qVersion] = String(r.questionnaire ?? "").split("|");
    if (qUrl !== url) {
      skipped++;
      return;
    }
    if (qVersion && Number(qVersion) > diary.version) {
      problems.push({ path, code: "NEWER_VERSION", message: `answered with version ${qVersion} of "${diary.id}"; this definition is version ${diary.version}` });
      return;
    }
    if (r.status === "entered-in-error" || r.status === "stopped") {
      skipped++;
      return;
    }
    const items = flatten(r.item);
    const first = (/** @type {string} */ linkId) => items.get(linkId)?.[0];
    const day = first("day")?.valueDate ?? (typeof r.authored === "string" ? r.authored.slice(0, 10) : undefined);
    if (!isDay(day)) {
      problems.push({ path: `${path}.day`, code: "BAD_DAY", message: `no valid day in the response (got ${JSON.stringify(day)})` });
      return;
    }
    /** @type {any} */
    const entry = { day };
    /** @type {Record<string, any>} */
    const symptoms = {};
    /** @type {Record<string, any>} */
    const medications = {};
    /** @type {Record<string, any>} */
    const measures = {};
    let unknown = false;
    for (const [linkId, answers] of items) {
      const a = answers[0];
      const value = a?.valueInteger ?? a?.valueDecimal ?? a?.valueBoolean ?? a?.valueString ?? a?.valueDate;
      if (linkId.startsWith("symptoms.")) symptoms[linkId.slice(9)] = value;
      else if (linkId.startsWith("medications.")) medications[linkId.slice(12)] = value;
      else if (linkId.startsWith("measures.")) measures[linkId.slice(9)] = value;
      else if (linkId === "triggers") entry.triggers = answers.map((x) => x?.valueCoding?.code);
      else if (linkId === "note") entry.note = value;
      else if (linkId !== "day") {
        // Probably another version of the questionnaire: refuse the response rather than drop data.
        problems.push({ path: `${path}.item`, code: "UNKNOWN_ITEM", message: `this diary has no item "${linkId}"` });
        unknown = true;
      }
    }
    if (unknown) return;
    if (Object.keys(symptoms).length) entry.symptoms = symptoms;
    if (Object.keys(medications).length) entry.medications = medications;
    if (Object.keys(measures).length) entry.measures = measures;
    const list = diary.check(entry);
    if (list.length) {
      for (const p of list) problems.push({ ...p, path: `${path}.${p.path}` });
      return;
    }
    if (byDay.has(day)) {
      problems.push({ path: `${path}.day`, code: "DUPLICATE_DAY", message: `${day} appears twice; keeping the first` });
      return;
    }
    byDay.set(day, diary.entry(entry));
  });

  const entries = [...byDay.values()].sort((a, b) => compareDays(a.day, b.day));
  return { entries, problems, skipped };
}

/** Every answered item, by linkId, from nested groups. @param {any} items */
function flatten(items) {
  /** @type {Map<string, any[]>} */
  const out = new Map();
  const walk = (/** @type {any} */ list) => {
    if (!Array.isArray(list)) return;
    for (const it of list) {
      if (!isPlainObject(it) || typeof it.linkId !== "string") continue;
      if (Array.isArray(it.answer) && it.answer.length) out.set(it.linkId, it.answer);
      walk(it.item);
    }
  };
  walk(items);
  return out;
}

