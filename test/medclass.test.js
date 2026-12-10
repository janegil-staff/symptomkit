// test/medclass.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { MED_CLASSES, classFromAtc, isAtc, defineDiary, toQuestionnaire, DiaryError } from "../src/index.js";

const require = createRequire(import.meta.url);
const SchemaValidator = require("@asymmetrik/fhir-json-schema-validator");
const schema = new SchemaValidator();

test("ATC codes map to ICHD-3's medication classes", () => {
  const cases = {
    N02CC01: "triptan", // sumatriptan
    N02CC03: "triptan", // zolmitriptan
    N02CA02: "ergotamine",
    N02CA52: "combination", // ergotamine, combinations
    N02BE01: "paracetamol",
    N02BE51: "combination", // paracetamol, combinations excl. psycholeptics
    N02BE71: "combination", // paracetamol, combinations with psycholeptics
    N02BA01: "nsaid", // acetylsalicylic acid
    N02BA51: "combination",
    M01AE01: "nsaid", // ibuprofen
    M01AE02: "nsaid", // naproxen
    M01AB05: "nsaid", // diclofenac
    M01AB55: "combination",
    N02BB02: "other-non-opioid", // metamizole
    N02AA05: "opioid", // oxycodone
    N02AX02: "opioid", // tramadol
    N02AJ06: "combination", // codeine and paracetamol
    N02AA59: "combination", // codeine, combinations excl. psycholeptics
    N02A: "opioid", // a whole group is fine when the group has one class
    M01A: "nsaid",
    N02CC: "triptan",
  };
  for (const [code, cls] of Object.entries(cases)) assert.equal(classFromAtc(code), cls, code);
  // not one of ICHD-3's classes, too general, or not an ATC code
  for (const code of ["N02CD01", "N02CD06", "N02CX01", "N02B", "N02", "N", "C07AA05", "n02cc01", "N02CC1", "N02CC001", "", "triptan"])
    assert.equal(classFromAtc(code), undefined, code);
  assert.equal(isAtc("N02CC01"), true);
  assert.equal(isAtc("N02CC1"), false);
  assert.equal(isAtc(/** @type {any} */ (42)), false);
  assert.deepEqual([...MED_CLASSES], ["ergotamine", "triptan", "paracetamol", "nsaid", "other-non-opioid", "opioid", "combination", "other"]);
});

test("a medication's class comes from its ATC code, or is given; a given class wins", () => {
  const d = defineDiary({
    id: "headache",
    symptoms: [{ id: "pain", type: "scale", scale: [0, 3] }],
    medications: [
      { id: "sumatriptan", kind: "acute", atc: "N02CC01" },
      { id: "ibux", kind: "acute", atc: "M01AE01" },
      { id: "paralgin", kind: "acute", atc: "N02AJ06" },
      { id: "home-mix", kind: "acute", class: "combination" },
      { id: "odd", kind: "acute", atc: "N02BE01", class: "other" },
      { id: "erenumab", kind: "preventive", atc: "N02CD01" },
      { id: "propranolol", kind: "preventive" },
    ],
  });
  assert.deepEqual(
    d.toJSON().medications.map((/** @type {any} */ m) => [m.id, m.atc, m.class]),
    [
      ["sumatriptan", "N02CC01", "triptan"],
      ["ibux", "M01AE01", "nsaid"],
      ["paralgin", "N02AJ06", "combination"],
      ["home-mix", undefined, "combination"],
      ["odd", "N02BE01", "other"],
      ["erenumab", "N02CD01", undefined],
      ["propranolol", undefined, undefined],
    ]
  );
  // the definition survives JSON
  const again = defineDiary(JSON.parse(JSON.stringify(d.toJSON())));
  assert.deepEqual(again.toJSON(), d.toJSON());
});

test("a diary without ATC codes or classes is exactly as before", () => {
  const config = {
    id: "copd",
    symptoms: [{ id: "breath", type: "scale", scale: [0, 4] }],
    medications: [{ id: "salbutamol", kind: "rescue", maxDoses: 12 }, { id: "tiotropium", kind: "preventive", label: "Spiriva" }],
  };
  assert.deepEqual(defineDiary(config).toJSON().medications, [
    { id: "salbutamol", kind: "rescue", maxDoses: 12 },
    { id: "tiotropium", kind: "preventive", maxDoses: 20, label: "Spiriva" },
  ]);
});

test("bad ATC codes and classes are reported with the others", () => {
  try {
    defineDiary({
      id: "x",
      symptoms: [{ id: "pain", type: "yes-no" }],
      medications: [
        { id: "a", atc: "n02cc01" },
        { id: "b", class: /** @type {any} */ ("painkiller") },
        { id: "c", atc: /** @type {any} */ (42), kind: /** @type {any} */ ("sometimes") },
      ],
    });
    assert.fail("expected a DiaryError");
  } catch (e) {
    assert.ok(e instanceof DiaryError);
    assert.deepEqual(
      e.problems.map((/** @type {any} */ p) => `${p.path} ${p.code}`),
      ["medications[0].atc BAD_ATC", "medications[1].class BAD_CLASS", "medications[2].kind BAD_KIND", "medications[2].atc BAD_ATC"]
    );
  }
});

test("the FHIR Questionnaire carries the ATC codes, and still passes the FHIR R4 schema", () => {
  const d = defineDiary({
    id: "headache",
    symptoms: [{ id: "pain", type: "scale", scale: [0, 3] }],
    medications: [
      { id: "sumatriptan", kind: "acute", atc: "N02CC01" },
      { id: "home-mix", kind: "acute", class: "combination" },
    ],
  });
  const q = toQuestionnaire(d);
  assert.deepEqual(schema.validate(q), []);
  const meds = /** @type {any} */ (q).item.find((/** @type {any} */ i) => i.linkId === "medications").item;
  assert.deepEqual(meds[0].code, [{ system: "http://www.whocc.no/atc", code: "N02CC01" }]);
  assert.equal(meds[1].code, undefined);
});
