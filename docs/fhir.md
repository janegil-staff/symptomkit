# FHIR

HL7 FHIR R4 is the format hospitals and health-record systems exchange data
in. `toFhir` turns a diary into a Bundle, and `fromFhir` reads one back.

```js
// export-fhir.js
import { toFhir, fromFhir } from "symptomkit";

const bundle = toFhir(log, {
  subject: { reference: "Patient/123" },
  baseUrl: "https://example.no/fhir",
  codes: {
    "peak-flow": { system: "http://loinc.org", code: "19935-6", display: "Peak expiratory flow", unit: "L/min" },
    spo2: { system: "http://loinc.org", code: "59408-5", display: "Oxygen saturation by pulse oximetry", unit: "%" },
  },
});

const { entries, problems, skipped } = fromFhir(copd, bundle, { baseUrl: "https://example.no/fhir" });
```

## What's in the bundle

| Resource | One per | Holds |
|---|---|---|
| `Questionnaire` | diary and version | the definition: symptoms with min and max, medicines, triggers as codes, measures with units, the note |
| `QuestionnaireResponse` | filled-in day | the answers; `completed` when every symptom was answered, `in-progress` otherwise |
| `Observation` | value you give a code | `valueQuantity` with a UCUM unit (or `valueInteger` / `valueBoolean`), linked to its response with `derivedFrom` |

**Your `baseUrl`.** Questionnaires are identified by a canonical URL:
`${baseUrl}/Questionnaire/${diary.id}`, with the diary's version. Use an
address you control. The default, `urn:symptomkit`, is fine between your own
apps.

**Stable ids.** Each resource's id is a name-based UUID (version 5) made from
the `baseUrl`, the diary and the day. Exporting the same diary twice gives the
same ids, so a receiving system can update instead of duplicating.

**Codes.** Give a code to any symptom, medicine or measure you want as an
Observation. Common LOINC codes for diary measures:

| Measure | LOINC | UCUM unit |
|---|---|---|
| Peak expiratory flow | 19935-6 | `L/min` |
| Oxygen saturation (pulse oximetry) | 59408-5 | `%` |
| Body temperature | 8310-5 | `Cel` |
| Body weight | 29463-7 | `kg` |
| Heart rate | 8867-4 | `/min` |

Check codes against [loinc.org](https://loinc.org) for your use.

## Reading it back

`fromFhir` checks every response against the diary. A response with a value
out of range, an item the diary doesn't have, or from a newer version of the
questionnaire is refused whole and listed in `problems`. It's never
half-imported. Responses for other questionnaires, or marked
`entered-in-error`, are counted in `skipped`.

## How it's checked

Every exported resource is validated in the tests against HL7's official
FHIR R4 JSON schema, and a diary makes the round trip — export, JSON,
import — unchanged. The schema doesn't check everything (it accepts
`valueInteger: 37.5`), so the tests also check that integers are whole.

Before sending to a real system, run your bundles through the
[official HL7 FHIR validator](https://hl7.org/fhir/R4/validation.html) — a
Java tool, also hosted at [validator.fhir.org](https://validator.fhir.org) —
with that system's profile. A national profile may require more than the
base standard, such as identifiers or particular codes.
