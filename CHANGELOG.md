# Changelog

## 1.1.0 — 2026-12-10

Nothing changes for existing diaries, logs or reports.

- Medications can have an `atc` code and a `class` (`ergotamine`,
  `triptan`, `paracetamol`, `nsaid`, `other-non-opioid`, `opioid`,
  `combination`, `other`); the class comes from the ATC code when it isn't
  given. `classFromAtc`, `isAtc` and `MED_CLASSES` are exported.
- `medicationOveruse(log, { month, months, minCoverage })`: medication days
  per calendar month against the ICHD-3 limits for medication-overuse
  headache (section 8.2) — each class, all non-opioid painkillers together,
  several classes together, and headache days — with the months in a row
  each limit was reached. Months below a limit with too few days recorded
  are unclear (`null`), never "below". It counts; it doesn't diagnose.
- The doctor report shows the same as a table, in all 35 languages, when
  the diary's medications have classes. Reports saved with 1.0 still render.
- The FHIR Questionnaire carries a medication's ATC code.
- A new guide, *Medication overuse*, and ATC codes in the demo's headache diary.

## 1.0.0 — 2026-12-09

The API is stable: from here, breaking changes only in a new major version.

- Guides: getting started, days and time zones, honest statistics, the
  doctor report, FHIR, and using symptomkit in Expo, a Node API and Next.js.
- A documentation site built from them (`npm run site`), with the live demo,
  published on GitHub Pages. The build fails on links to missing files.
- CI on Linux, macOS and Windows, plus a browser check of the site and the
  demo. A release workflow publishes to npm with provenance on a version tag.
- Fix: the published type files referred to `Symptom`, `Medication`,
  `Trigger` and `Measure` without importing them, so TypeScript projects got
  errors. `npm run types` now also compiles the finished type files.

## 0.5.0 — unreleased

- A browser demo (`npm run demo`): headache, COPD and endometriosis diaries,
  an entry form built from the definition with errors by each field, a
  calendar, statistics, trigger patterns, the doctor report in 35 languages,
  and FHIR export and import — all in the browser, saved in localStorage.
- `trend()` takes `to`, so the month you're in can be compared without the
  days still to come counting as not filled in.

## 0.4.0 — unreleased

- `toFhir`: the diary as an HL7 FHIR R4 Bundle — a Questionnaire from the
  definition, a QuestionnaireResponse per day (`completed` or
  `in-progress`), and Observations with UCUM units for the items you give a
  code. Ids are stable name-based UUIDs (`uuidV5`).
- `fromFhir`: reads QuestionnaireResponses back into checked entries;
  responses with problems are refused whole and reported.
- `toQuestionnaire` on its own.
- Every exported resource is checked against HL7's official FHIR R4 JSON
  schema in the tests.

## 0.3.0 — unreleased

- `buildReport` and `renderReport`: a self-contained, printable doctor
  report — key figures, a severity calendar with gaps hatched, a monthly
  chart and table, symptoms, medicines, measurements, trigger patterns and
  notes — in 35 languages, right to left for Arabic and Hebrew, with dates
  and numbers formatted by `Intl`. Labels and every word can be overridden.
  Everything the patient typed is escaped.
- `triggers()` gives each trigger a `pValue` from Fisher's exact test
  (`fisherExact`, also exported). The report shows only triggers with
  enough data, more symptoms, and p below `triggerMaxP` (0.05).

## 0.2.0 — unreleased

- `summarize`: coverage, symptom days (count, rate, per 30 days from answered
  days only), each symptom (mean, mean on symptom days, max, score counts),
  medications and medication days by kind, an optional app-defined
  `medicationLimit`, measures (mean, median, min, max, first, last), streaks
  broken by unanswered days, and warnings (`LOW_COVERAGE`, `FEW_DAYS`,
  `PARTIAL_ENTRIES`) with an `enoughData` flag.
- `monthly`, `rolling` (symptom-day share or a symptom's mean), `trend`
  (better / worse / same / unknown) and `triggers` (same day or next day,
  with enough data required on both sides).

## 0.1.0 — unreleased

- Days as `"YYYY-MM-DD"` strings with exact calendar arithmetic: `addDays`,
  `daysBetween`, `eachDay`, `weekdayOf`, months.
- `dayOf` / `today`: the diary day for a moment in an IANA time zone or at a
  fixed offset, with `dayStartsAt` for late nights; right across clock
  changes, half-hour zones and the date line.
- `defineDiary`: symptoms (scale, yes-no, count), medications, triggers,
  measures; every problem in a definition reported at once.
- Entries checked with stable codes and paths; `isSymptomDay` returns
  `null` when nothing was answered.
- `createLog`: one entry per day, `update` to add bit by bit, `days` and
  `coverage` that show the gaps, JSON save and load.
