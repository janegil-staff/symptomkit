// src/medclass.js
//
// Medication classes for counting medication days against the ICHD-3 limits
// for medication overuse (section 8.2), and working out the class from an
// ATC code.
//
//   classFromAtc("N02CC01")  // "triptan"      (sumatriptan)
//   classFromAtc("M01AE01")  // "nsaid"        (ibuprofen)
//   classFromAtc("N02BE51")  // "combination"  (paracetamol in a combination)
//   classFromAtc("N02CD01")  // undefined      (erenumab: not one of ICHD-3's classes)
//
// The classes follow ICHD-3's subtypes: ergotamine (8.2.1), triptans (8.2.2),
// the non-opioid analgesics — paracetamol, NSAIDs including acetylsalicylic
// acid, and others (8.2.3) — opioids (8.2.4), combination analgesics (8.2.5),
// and other medication (8.2.8).

/** The classes, in ICHD-3's order. */
export const MED_CLASSES = /** @type {const} */ (["ergotamine", "triptan", "paracetamol", "nsaid", "other-non-opioid", "opioid", "combination", "other"]);

/** @typedef {typeof MED_CLASSES[number]} MedClass */

/** An ATC code at any level: "N", "N02", "N02C", "N02CC" or "N02CC01". */
const ATC_RE = /^[A-Z](\d\d([A-Z]([A-Z](\d\d)?)?)?)?$/;

/** @param {unknown} code @returns {code is string} */
export const isAtc = (code) => typeof code === "string" && ATC_RE.test(code);

/**
 * Prefix → class, longest prefix first. A full code ending in 50–99 is a
 * combination product by WHO's ATC convention (e.g. N02BE51 paracetamol,
 * combinations), so those are checked before this list.
 * @type {Array<[string, MedClass]>}
 */
const PREFIXES = [
  ["N02BE", "paracetamol"], // anilides: paracetamol, propacetamol
  ["N02BA", "nsaid"], // salicylic acid and derivatives, incl. acetylsalicylic acid
  ["N02BB", "other-non-opioid"], // pyrazolones, e.g. metamizole
  ["N02BG", "other-non-opioid"], // other analgesics and antipyretics
  ["N02AJ", "combination"], // opioids in combination with non-opioid analgesics
  ["N02CA", "ergotamine"], // ergot alkaloids
  ["N02CC", "triptan"], // selective serotonin (5HT1) agonists
  ["M01A", "nsaid"], // anti-inflammatory and antirheumatic products, non-steroids
  ["N02A", "opioid"], // opioids
];

/**
 * The medication class for an ATC code, or undefined when the code isn't one
 * of ICHD-3's classes (or is too general to tell, like "N02B").
 * @param {string} code
 * @returns {MedClass | undefined}
 */
export function classFromAtc(code) {
  if (!isAtc(code)) return undefined;
  const hit = PREFIXES.find(([prefix]) => code.startsWith(prefix));
  if (!hit) return undefined;
  if (code.length === 7 && Number(code.slice(5)) >= 50) return "combination";
  return hit[1];
}
