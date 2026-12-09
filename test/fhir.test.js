// test/fhir.test.js
//
// FHIR R4 export and import: every resource is checked against the
// official FHIR R4 JSON schema (HL7's fhir.schema.json, via
// @asymmetrik/fhir-json-schema-validator), and a diary survives the round trip.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { defineDiary, createLog, toFhir, fromFhir, toQuestionnaire, uuidV5, eachDay, DiaryError } from "../src/index.js";

const require = createRequire(import.meta.url);
const SchemaValidator = require("@asymmetrik/fhir-json-schema-validator");
const schema = new SchemaValidator();
/** @param {any} resource */
const schemaErrors = (resource) => schema.validate(resource);

const copd = defineDiary({
  id: "copd",
  version: 2,
  symptoms: [
    { id: "breathless", scale: [0, 4], countsFrom: 2, label: "Breathlessness" },
    { id: "sputum", type: "yes-no" },
    { id: "attacks", type: "count", max: 10 },
  ],
  medications: [{ id: "salbutamol", kind: "rescue", maxDoses: 12 }],
  triggers: ["cold", { id: "pollen", label: "Pollen" }],
  measures: [
    { id: "peak-flow", min: 50, max: 900, unit: "L/min" },
    { id: "spo2", min: 50, max: 100, unit: "%" },
    { id: "temperature", min: 34, max: 43, decimals: 1, unit: "°C" },
  ],
});

function sampleLog() {
  const log = createLog(copd);
  for (const [i, day] of eachDay("2026-11-01", "2026-11-30").entries()) {
    if (i % 6 === 5) continue;
    log.set({
      day,
      symptoms: i % 9 === 4 ? { breathless: 2 } : { breathless: i % 5, sputum: i % 4 === 0, attacks: i % 3 },
      ...(i % 3 === 0 ? { medications: { salbutamol: 1 + (i % 4) } } : {}),
      ...(i % 4 === 1 ? { triggers: i % 8 === 1 ? ["cold", "pollen"] : ["cold"] } : {}),
      measures: { "peak-flow": 280 + i * 3, ...(i % 2 ? { spo2: 93 + (i % 5) } : {}), ...(i % 7 === 0 ? { temperature: 37.5 + (i % 3) / 10 } : {}) },
      ...(i === 2 ? { note: "Windy walk — æøå 🙂\nSecond line" } : {}),
    });
  }
  return log;
}

const loinc = {
  "peak-flow": { system: "http://loinc.org", code: "19935-6", display: "Maximum expiratory gas flow Respiratory system airway by Peak flow meter", unit: "L/min" },
  spo2: { system: "http://loinc.org", code: "59408-5", display: "Oxygen saturation in Arterial blood by Pulse oximetry", unit: "%" },
  temperature: { system: "http://loinc.org", code: "8310-5", display: "Body temperature", unit: "Cel" },
};

test("UUID v5 matches the standard (checked against Python's uuid5)", () => {
  assert.equal(uuidV5("python.org", "6ba7b810-9dad-11d1-80b4-00c04fd430c8"), "886313e1-3b8a-5372-9b90-0c9aee199e5d");
  assert.equal(uuidV5("urn:symptomkit/QuestionnaireResponse/headache/2026-12-09"), "76e4d9ad-2b77-5d42-9572-7986b19096f2");
  assert.equal(uuidV5("æøå 🙂"), "3c6e72de-f625-5a6c-ac19-ebb056c5ff01");
  assert.throws(() => uuidV5("x", "not-a-uuid"), /not a UUID/);
});

test("the Questionnaire describes the diary and passes the FHIR R4 schema", () => {
  const q = toQuestionnaire(copd, { labels: { salbutamol: "Ventoline" } });
  assert.deepEqual(schemaErrors(q), []);
  assert.equal(q.url, "urn:symptomkit/Questionnaire/copd");
  assert.equal(q.version, "2");
  assert.deepEqual(q.item.map((i) => i.linkId), ["day", "symptoms", "medications", "triggers", "measures", "note"]);
  const breathless = q.item[1].item[0];
  assert.equal(breathless.text, "Breathlessness");
  assert.deepEqual(breathless.extension.map((e) => e.valueInteger), [0, 4]);
  assert.equal(q.item[1].item[1].type, "boolean");
  assert.equal(q.item[2].item[0].text, "Ventoline");
  assert.deepEqual(q.item[3].answerOption.map((o) => o.valueCoding.code), ["cold", "pollen"]);
  assert.equal(q.item[4].item[2].type, "decimal");
  assert.equal(q.item[5].maxLength, 2000);
});

test("every resource in the export passes the FHIR R4 schema", () => {
  const bundle = toFhir(sampleLog(), { subject: { reference: "Patient/123" }, codes: loinc, now: Date.UTC(2026, 11, 9) });
  assert.deepEqual(schemaErrors(bundle), [], "the bundle");
  for (const { resource } of bundle.entry) assert.deepEqual(schemaErrors(resource), [], `${resource.resourceType} ${resource.id}`);
  const types = bundle.entry.map((e) => e.resource.resourceType);
  assert.equal(types.filter((t) => t === "Questionnaire").length, 1);
  assert.equal(types.filter((t) => t === "QuestionnaireResponse").length, 25);
  assert.ok(types.filter((t) => t === "Observation").length > 25);
  assert.equal(bundle.timestamp, "2026-12-09T00:00:00.000Z");
  // fullUrls are unique and match the resource ids.
  const urls = bundle.entry.map((e) => e.fullUrl);
  assert.equal(new Set(urls).size, urls.length);
  for (const e of bundle.entry) assert.equal(e.fullUrl, `urn:uuid:${e.resource.id}`);
});

test("integers are whole numbers — something the JSON schema can't check", () => {
  // FHIR's JSON schema describes integers with a text pattern, which JSON Schema
  // ignores for numbers, so valueInteger: 37.5 would pass it. Walk the export instead.
  const bundle = toFhir(sampleLog(), { codes: loinc });
  const bad = [];
  const walk = (value, path) => {
    if (Array.isArray(value)) value.forEach((v, i) => walk(v, `${path}[${i}]`));
    else if (value && typeof value === "object") {
      for (const [k, v] of Object.entries(value)) {
        if (k === "valueInteger" && !Number.isInteger(v)) bad.push(`${path}.${k} = ${v}`);
        if (k === "valueDecimal" && typeof v !== "number") bad.push(`${path}.${k} = ${v}`);
        walk(v, `${path}.${k}`);
      }
    }
  };
  walk(bundle, "bundle");
  assert.deepEqual(bad, []);
  const temps = bundle.entry.filter((e) => e.resource.resourceType === "QuestionnaireResponse").flatMap((e) => e.resource.item).filter((i) => i.linkId === "measures").flatMap((g) => g.item).filter((i) => i.linkId === "measures.temperature");
  assert.ok(temps.length > 0 && temps.every((t) => "valueDecimal" in t.answer[0]));
});

test("a day becomes a QuestionnaireResponse; coded items become Observations", () => {
  const bundle = toFhir(sampleLog(), { from: "2026-11-01", to: "2026-11-01", subject: { reference: "Patient/123" }, codes: loinc });
  const [, qr, ...obs] = bundle.entry.map((e) => e.resource);
  assert.equal(qr.questionnaire, "urn:symptomkit/Questionnaire/copd|2");
  assert.equal(qr.status, "completed");
  assert.equal(qr.authored, "2026-11-01");
  assert.deepEqual(qr.subject, { reference: "Patient/123" });
  assert.deepEqual(qr.item.find((i) => i.linkId === "symptoms").item, [
    { linkId: "symptoms.breathless", answer: [{ valueInteger: 0 }] },
    { linkId: "symptoms.sputum", answer: [{ valueBoolean: true }] },
    { linkId: "symptoms.attacks", answer: [{ valueInteger: 0 }] },
  ]);
  const peak = obs.find((o) => o.code.coding[0].code === "19935-6");
  assert.deepEqual(peak.valueQuantity, { value: 280, unit: "L/min", system: "http://unitsofmeasure.org", code: "L/min" });
  assert.equal(peak.effectiveDateTime, "2026-11-01");
  assert.equal(peak.status, "final");
  assert.deepEqual(peak.derivedFrom, [{ reference: `urn:uuid:${qr.id}` }]);
  // A partly filled day is "in-progress".
  const partial = toFhir(sampleLog(), { from: "2026-11-05", to: "2026-11-05" }).entry[1].resource;
  assert.equal(partial.status, "in-progress");
});

test("the round trip loses nothing", () => {
  const log = sampleLog();
  const bundle = JSON.parse(JSON.stringify(toFhir(log, { codes: loinc })));
  const { entries, problems, skipped } = fromFhir(copd, bundle);
  assert.deepEqual(problems, []);
  assert.equal(skipped, 0);
  assert.deepEqual(entries, log.entries());
  assert.equal(entries.find((e) => e.note)?.note, "Windy walk — æøå 🙂\nSecond line");
  assert.deepEqual(createLog(copd, entries).toJSON(), log.toJSON());
});

test("the same diary exported twice gives the same ids", () => {
  const a = toFhir(sampleLog(), { now: 0 });
  const b = toFhir(sampleLog(), { now: 0 });
  assert.deepEqual(a, b);
  const other = toFhir(sampleLog(), { baseUrl: "https://example.no/fhir", now: 0 });
  assert.notEqual(other.entry[1].resource.id, a.entry[1].resource.id);
  assert.equal(other.entry[0].resource.url, "https://example.no/fhir/Questionnaire/copd");
  assert.deepEqual(fromFhir(copd, other, { baseUrl: "https://example.no/fhir" }).entries.length, 25);
  assert.equal(fromFhir(copd, other).skipped, 25, "another baseUrl is another questionnaire");
});

test("import checks everything and reports problems instead of guessing", () => {
  const bundle = JSON.parse(JSON.stringify(toFhir(sampleLog(), { from: "2026-11-01", to: "2026-11-03" })));
  const [, first, second, third] = bundle.entry.map((e) => e.resource);
  first.item[1].item[0].answer[0].valueInteger = 9; // out of range
  second.item.push({ linkId: "mood", answer: [{ valueString: "fine" }] }); // not in this diary
  third.item[0].answer[0].valueDate = "2026-11-01"; // the same day as the first
  bundle.entry.push({ resource: { resourceType: "QuestionnaireResponse", questionnaire: "urn:other/Questionnaire/x", status: "completed" } });
  bundle.entry.push({ resource: { resourceType: "QuestionnaireResponse", questionnaire: "urn:symptomkit/Questionnaire/copd|9", status: "completed", item: [] } });
  bundle.entry.push({ resource: { resourceType: "QuestionnaireResponse", questionnaire: "urn:symptomkit/Questionnaire/copd", status: "entered-in-error", item: [] } });
  const { entries, problems, skipped } = fromFhir(copd, bundle);
  assert.deepEqual(problems.map((p) => p.code), ["OUT_OF_RANGE", "UNKNOWN_ITEM", "NEWER_VERSION"]);
  assert.equal(problems[0].path, "QuestionnaireResponse[1].symptoms.breathless");
  // The first (out of range) and second (unknown item) are refused whole; the third, now
  // dated 2026-11-01, is kept, since the first 2026-11-01 never made it in.
  assert.deepEqual(entries.map((e) => e.day), ["2026-11-01"]);
  assert.deepEqual(entries[0].symptoms, { breathless: 2, sputum: false, attacks: 2 }); // the third sample day
  assert.equal(skipped, 2); // another questionnaire, and one entered in error
  assert.throws(() => fromFhir(copd, { resourceType: "Patient" }), DiaryError);
});

test("one response, or a list of resources, works too; days fall back to authored", () => {
  const bundle = toFhir(sampleLog(), { from: "2026-11-01", to: "2026-11-02" });
  const qr = structuredClone(bundle.entry[1].resource);
  assert.deepEqual(fromFhir(copd, qr).entries.map((e) => e.day), ["2026-11-01"]);
  assert.equal(fromFhir(copd, bundle.entry.map((e) => e.resource)).entries.length, 2);
  qr.item.shift(); // no "day" item: authored is used
  qr.authored = "2026-11-01T21:30:00+01:00";
  assert.deepEqual(fromFhir(copd, qr).entries.map((e) => e.day), ["2026-11-01"]);
});

test("options are checked", () => {
  assert.throws(() => toFhir(sampleLog(), { subject: "Patient/1" }), /FHIR Reference/);
  assert.throws(() => toFhir(sampleLog(), { codes: { mood: { system: "x", code: "1" } } }), /no symptom, medication or measure "mood"/);
  assert.throws(() => toFhir(sampleLog(), { codes: { spo2: { code: "1" } } }), /system and a code/);
  const empty = toFhir(createLog(copd), { includeQuestionnaire: false });
  assert.deepEqual(empty.entry, []);
  assert.deepEqual(schemaErrors(empty), []);
});
