# symptomkit

**The hard parts of a symptom diary app, done once.** Days that are right
across time zones, clock changes and late nights; diary definitions for any
condition; entries checked with every problem listed; and a log that knows a
good day from a day nobody filled in.

```bash
npm install symptomkit
```

No dependencies · ESM · TypeScript types included · Node, browsers, Expo / React Native

**[Live demo](https://janegil-staff.github.io/symptomkit/examples/demo/)** ·
**Guides:** [Getting started](docs/getting-started.md) ·
[Days and time zones](docs/days.md) · [Honest statistics](docs/statistics.md) ·
[The doctor report](docs/report.md) · [FHIR](docs/fhir.md) ·
[In your apps](docs/apps.md)

symptomkit **describes and summarises** what a patient records. It doesn't
diagnose, advise or score licensed questionnaires.

## Try the demo

**[Open it in your browser](https://janegil-staff.github.io/symptomkit/examples/demo/)** — or from a copy of this repository:

```bash
npm install
npm run demo        # → http://localhost:3500
```

A whole symptom diary in one page, with nothing sent anywhere:

- **Three diaries, one library:** headache, COPD and endometriosis — switch
  between them at the top.
- **An entry form built from the definition**, with mistakes shown next to the
  field they're in (try 25 hours of sleep).
- **A calendar** coloured by severity, with the days nobody filled in hatched.
- **The numbers:** symptom days, a 7-day average line, last month against the
  three before, medication, and trigger patterns with Fisher's test.
- **The doctor report** in any of the 35 languages, ready to print.
- **FHIR export and import** — export, clear the diary, import, and it's all back.

"Fill with 4 months of sample data" makes a believable diary in which some
triggers really cause symptoms and others are noise: the real ones come out
as patterns, the noise doesn't.

## Why

Every symptom diary — headache, COPD, endometriosis, IBS, eczema — solves the
same problems again:

- **Which day is it?** A migraine noted at 01:30 belongs to the evening
  before. On the night the clocks change, "add 24 hours" lands on the wrong
  hour. A patient who flies to New York writes at 22:00 local time, which is
  already tomorrow at home.
- **Missing isn't zero.** A day nobody filled in is not a symptom-free day.
  Counting gaps as good days makes every statistic look better than it was —
  exactly the wrong way round for a doctor.
- **Messy input.** Pain 9 on a 0–3 scale, a medicine that isn't in the list,
  a trigger ticked twice. A form wants *every* problem at once, each next to
  its field.

## A diary in 20 lines

```js
// diary.js
import { defineDiary, createLog } from "symptomkit";

export const headache = defineDiary({
  id: "headache",
  dayStartsAt: "04:00", // before 04:00 still counts as the day before
  symptoms: [
    { id: "pain", type: "scale", scale: [0, 3] },
    { id: "nausea", type: "yes-no" },
  ],
  medications: [{ id: "triptan", kind: "acute", maxDoses: 3 }],
  triggers: ["sleep", "stress", "alcohol", "weather"],
});

const log = createLog(headache);
const day = headache.dayFor(new Date(), { timeZone: "Europe/Oslo" });
log.update(day, { symptoms: { pain: 2, nausea: true }, medications: { triptan: 1 } });

log.coverage("2026-12-01", "2026-12-31");
// → { days: 31, filled: 27, complete: 25, partial: 2, missing: ["2026-12-06", …] }

localStorage.setItem("diary", JSON.stringify(log)); // load with createLog(headache, saved)
```

The same definition style fits other conditions:

```js
// copd.js — scales where 1 is "a little" and only 2+ counts, plus measurements
defineDiary({
  id: "copd",
  symptoms: [{ id: "breathless", scale: [0, 4], countsFrom: 2 }, { id: "cough", scale: [0, 4], countsFrom: 2 }],
  medications: [{ id: "salbutamol", kind: "rescue", maxDoses: 12 }],
  measures: [
    { id: "peak-flow", min: 50, max: 900, unit: "L/min" },
    { id: "temperature", min: 34, max: 43, decimals: 1, unit: "°C" },
  ],
});
```

## Days

Days are plain `"YYYY-MM-DD"` strings — they sort, they go into JSON and
databases as they are, and the arithmetic on them is exact calendar maths, so
a clock change can never shift a day.

```js
import { dayOf, addDays, eachDay, monthRange, weekdayOf } from "symptomkit";

dayOf("2026-12-10T00:30:00Z", { timeZone: "Europe/Oslo", dayStartsAt: "04:00" }); // "2026-12-09"
dayOf(Date.now(), { offsetMinutes: 60 }); // a fixed offset, if there's no time-zone data

addDays("2024-02-28", 1); // "2024-02-29"
eachDay("2026-12-30", "2027-01-02"); // ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]
monthRange("2026-02"); // { first: "2026-02-01", last: "2026-02-28", days: 28 }
weekdayOf("2026-12-09"); // 3 (Wednesday; Monday is 1)
```

**Which clock?** Use the clock where the entry was written — `timeZone` from
the device (`Intl.DateTimeFormat().resolvedOptions().timeZone`, or
`getCalendars()[0].timeZone` in Expo). Engines without time-zone data (some
older Hermes builds) can pass `offsetMinutes: -new Date().getTimezoneOffset()`
instead. Moments given as strings must include their zone (`…Z` or `…+01:00`);
anything else means different things on different machines, so it's refused.

| | |
|---|---|
| `dayOf(instant, { timeZone \| offsetMinutes, dayStartsAt })` | the diary day for a moment |
| `today({ timeZone \| offsetMinutes, dayStartsAt, now? })` | today's diary day |
| `localTime(instant, zone)` | `{ day, minutes }` — the local date and minutes after midnight |
| `isDay`, `isMonth`, `isTimeZone`, `isLeapYear` | checks |
| `addDays`, `daysBetween`, `compareDays`, `eachDay`, `weekdayOf` | day arithmetic |
| `monthOf`, `monthRange`, `addMonths` | months as `"YYYY-MM"` |
| `daySerial`, `dayFromSerial` | days ⇄ whole numbers (handy for arrays and charts) |

## Diaries and entries

```js
const problems = headache.check({ day: "2026-12-09", symptoms: { pain: 9 }, triggers: ["moon"] });
// [{ path: "symptoms.pain", code: "OUT_OF_RANGE", message: "pain is scored 0–3, got 9" },
//  { path: "triggers[0]", code: "UNKNOWN_TRIGGER", message: "this diary has no trigger \"moon\"" }]
```

Codes are stable, so your UI can translate them; messages are for developers.

| | |
|---|---|
| `defineDiary(config)` | `id`, `version`, `dayStartsAt`, `symptoms`, `medications`, `triggers`, `measures`, `maxNoteLength` — every problem in the definition is listed in one `DiaryError` |
| `diary.check(entry)` | a list of problems (empty = fine) |
| `diary.entry(input)` | a tidy copy, or a `DiaryError` with `problems` |
| `diary.isSymptomDay(entry)` | `true`, `false`, or `null` when no symptom was answered |
| `diary.completeness(entry)` | `"complete"`, `"partial"` or `"empty"` |
| `diary.dayFor(instant, zone)` | `dayOf` with the diary's `dayStartsAt` |

**Symptoms** are `scale` (`scale: [min, max]`, optional `countsFrom` — the
lowest score that makes it a symptom day), `yes-no`, or `count` (attacks,
episodes; `max`). **Medications** have a `kind` (`acute`, `preventive`,
`rescue`, `other`) and a `maxDoses` per day, and can have an `atc` code or a
`class` (triptan, nsaid, …) for [counting medication overuse](docs/medication-overuse.md). **Measures** are numbers in a
range with a number of `decimals` (peak flow, SpO₂, temperature, sleep hours).

An **entry** is one day:

```js
{
  day: "2026-12-09",
  symptoms: { pain: 2, nausea: true },  // a symptom left out = not answered
  medications: { triptan: 1 },          // doses taken
  triggers: ["sleep", "weather"],
  measures: { "peak-flow": 310 },
  note: "Started after lunch",
}
```

## The log

| | |
|---|---|
| `createLog(diary, saved?)` | a log, empty or from `JSON.parse(JSON.stringify(log))` or a list of entries |
| `log.set(entry)` | write a day (replaces it) |
| `log.update(day, changes)` | add to a day bit by bit; `null` clears a value |
| `log.get(day)`, `log.has(day)`, `log.remove(day)` | |
| `log.entries(from?, to?)` | entries in day order |
| `log.days(from, to)` | every day, with its entry or `null` for a gap |
| `log.coverage(from, to)` | `{ days, filled, complete, partial, missing }` |
| `log.first`, `log.last`, `log.size` | |

Loading refuses a log from another diary, or from a *newer* version of this
one (an older log loads fine). Entries you get out are copies, so changing
them can't change the log behind your back.

## Statistics

Computed only from days that were filled in. Every result says how much data
is behind it, and gaps are never counted as good days.

```js
// report.js
import { summarize, monthly, rolling, trend, triggers } from "symptomkit";

const s = summarize(log, {
  from: "2026-11-01",
  to: "2026-11-30",
  medicationLimit: { kinds: ["acute"], days: 10, per: 30 }, // your app's rule, not ours
});
s.symptomDays;    // { count: 9, of: 26, rate: 0.3462, per30Days: 10.4 }
s.enoughData;     // true — at least 70 % of days filled in and 7 answered
s.warnings;       // [{ code: "PARTIAL_ENTRIES", message: "2 filled-in days didn't answer every symptom" }]
s.symptoms.pain;  // { answered, days, rate, mean, meanOnSymptomDays, max, counts: [17, 4, 3, 2] }
s.medications;    // { triptan: { kind: "acute", days: 5, doses: 6 }, … }
s.medicationLimit; // { days: 7, limit: 10, per: 30, scaled: 8.1, reached: false }
s.streaks;        // { longestSymptomFree: { length: 6, from, to }, longestWithSymptoms, current }
```

| | |
|---|---|
| `summarize(log, { from, to, minCoverage?, minDays?, medicationLimit? })` | coverage, symptom days (count, rate, per 30 days), each symptom, medications, medication days by kind, measures (mean, median, min, max, first, last), streaks, warnings |
| `monthly(log, { from, to, … })` | `summarize` for each calendar month, the edge months cut to the period — ready for a bar chart |
| `rolling(log, { from, to, window?, minDays?, symptom? })` | a moving average per day for a line chart: the share of symptom days, or one symptom's mean score |
| `trend(log, { month, to?, against?, tolerance? })` | a month against the months before it: `"better"`, `"worse"`, `"same"` or `"unknown"` — pass `to: today` for the month you're in |
| `triggers(log, { from, to, lag?, minDays? })` | per trigger: how often symptoms came with it and without it, the difference, and a `pValue` |
| `fisherExact(a, b, c, d)` | Fisher's exact test (two-sided) for a 2×2 table |

**Symptom days per 30 days** are scaled from the days that were answered, so
a month with gaps is neither flattered nor punished — and `enoughData` says
whether it's worth showing at all. A scale symptom counts from `countsFrom`
(1 by default on a 0–3 scale; 2 on a COPD 0–4 scale, where 1 is "a little").

**Streaks** are broken by unanswered days: a week with a gap in the middle is
two shorter streaks, because nobody knows about the day in between.

**Triggers** compare days with the trigger to days without it. `lag: 1`
compares a trigger with the *next* day's symptoms — wine in the evening,
headache the morning after. A trigger needs `minDays` (5) answered days on
both sides before `enoughData` is true. This is a pattern in what was
recorded, worth talking about with a doctor, not proof of a cause.

**Trend** compares symptom days per 30 days with the `against` (3) months
before. A change smaller than `tolerance` (2 days per 30) is `"same"`; with
too little data on either side it's `"unknown"`, never a guess.

## Medication overuse

Medication days per calendar month next to the ICHD-3 limits for
medication-overuse headache: triptans, ergotamine, opioids and combination
painkillers on 10 days, paracetamol and NSAIDs on 15, all non-opioid
painkillers together, several classes together — and for how many months in
a row. Give medications an ATC code and symptomkit knows their class.

```js
// overuse.js
import { defineDiary, medicationOveruse } from "symptomkit";

const headache = defineDiary({
  id: "headache",
  symptoms: [{ id: "pain", type: "scale", scale: [0, 3] }],
  medications: [{ id: "sumatriptan", kind: "acute", atc: "N02CC01" }, { id: "ibuprofen", kind: "acute", atc: "M01AE01" }],
});

const r = medicationOveruse(log, { month: "2026-11", months: 6 });
r.rules[0]; // { id: "triptan", ichd: "8.2.2", limit: 10, days: [4, 8, 11, 12, 10, 13],
            //   reached: [false, false, true, true, true, true], monthsInARow: 4, moreThanThreeMonths: true }
```

It counts and compares; it doesn't diagnose. A month below a limit with too
few days recorded is `null` — unclear — never "fine". The doctor report shows
the same as a table. See [the guide](docs/medication-overuse.md).

## The doctor report

One self-contained HTML page — no scripts, nothing loaded from elsewhere —
to show in the app, print, or save as a PDF with the browser's print dialog.

```js
// share-report.js
import { buildReport, renderReport } from "symptomkit";

const report = buildReport(log, { from: "2026-09-01", to: "2026-11-30" }); // plain data
const html = renderReport(report, {
  locale: "nb",
  patient: "Kari Nordmann",
  labels: { pain: "Hodepine", nausea: "Kvalme", triptan: "Sumatriptan", sleep: "Dårlig søvn" },
});
```

It has the key figures, a calendar coloured by severity with the gaps
hatched, symptom days per month as a chart and a table, symptoms,
medicines that were taken, measurements, trigger patterns, the patient's
notes, and a line saying it isn't a diagnosis. When too few days were filled
in, it says so at the top.

| | |
|---|---|
| `buildReport(log, { from, to, calendarSymptom?, triggerLag?, triggerMaxP? })` | the content as plain JSON-safe data — up to 24 months |
| `renderReport(report, { locale?, labels?, strings?, title?, patient?, created? })` | the HTML page |
| `reportStrings(locale, overrides?)`, `matchLocale(locale)`, `REPORT_LOCALES` | the report's own words |

**35 languages:** ar, bg, bs, ca, cs, da, de, el, en, es, et, fi, fr, he, hr,
hu, is, it, ja, lt, lv, mk, nb, nl, pl, pt, pt-BR, ro, ru, sk, sl, sr
(Cyrillic), sv, tr, uk. Arabic and Hebrew are laid out right to left. Dates
and numbers come from the browser's `Intl`, so `7,4` and `1. sep. 2026` in
Norwegian, `2026年9月` in Japanese. `"no"` and `"nn"` use Norwegian Bokmål;
other regions fall back to their language, anything unknown to English.
Symptom, medicine and trigger names are yours, through `labels`. Every word
of the report itself can be replaced through `strings`.

> The translations were written carefully, but not by native medical
> translators. Have them checked before patients see them.

**Only trustworthy trigger patterns.** A trigger is shown only when it has
enough days on both sides, came with *more* symptoms, and Fisher's exact
test says the difference is unlikely to be chance (`pValue` below
`triggerMaxP`, 0.05). In testing, a trigger that had no real effect showed
45 % against 21 % on 11 days — a difference that looks convincing and is
chance (p = 0.13). It's left out. `triggers()` still returns every trigger
with its `pValue`, for apps that want to show more.

**Safe with anything a patient types.** Notes, labels and names are escaped:
a note containing `<script>` is printed as text.

## FHIR

HL7 FHIR R4 is the format health-record systems exchange data in. `toFhir`
turns a diary into a Bundle; `fromFhir` reads it back.

```js
// export-fhir.js
import { toFhir, fromFhir } from "symptomkit";

const bundle = toFhir(log, {
  subject: { reference: "Patient/123" },
  baseUrl: "https://example.no/fhir", // where your questionnaires' URLs live
  codes: {
    "peak-flow": { system: "http://loinc.org", code: "19935-6", display: "Peak expiratory flow", unit: "L/min" },
    spo2: { system: "http://loinc.org", code: "59408-5", display: "Oxygen saturation by pulse oximetry", unit: "%" },
  },
});

const { entries, problems, skipped } = fromFhir(copd, bundle, { baseUrl: "https://example.no/fhir" });
```

| Resource | What it holds |
|---|---|
| `Questionnaire` | the diary definition: symptoms with their ranges, medicines, triggers as codes, measures with units, the note |
| `QuestionnaireResponse` | one per filled-in day — `completed` when every symptom was answered, otherwise `in-progress` |
| `Observation` | optional: one per value for each item you give a code (LOINC, SNOMED CT…), with UCUM units, linked to its response |

Resource ids are name-based UUIDs (version 5) made from the diary and the
day, so the same diary exported twice gives the same ids, and a system
receiving it can update instead of duplicating.

`fromFhir` checks every response against the diary. A response with a value
out of range, an item the diary doesn't have, or from a newer version of the
questionnaire is refused whole and listed in `problems`, never half-imported.
Responses for other questionnaires, or marked `entered-in-error`, are
`skipped`.

**How it's tested:** every exported resource is validated against HL7's
official FHIR R4 JSON schema, and a diary makes the round trip — export,
JSON, import — without losing anything. The schema can't check everything
(it lets `valueInteger: 37.5` through), so the tests also walk the export to
check that integers are whole numbers. For production use with a specific
FHIR profile (for example a national one), run your bundles through the
[official HL7 FHIR validator](https://hl7.org/fhir/R4/validation.html) as well.

| | |
|---|---|
| `toFhir(log, { from?, to?, subject?, baseUrl?, labels?, codes?, includeQuestionnaire?, now? })` | a `Bundle` of type `collection` |
| `toQuestionnaire(diary, { baseUrl?, labels? })` | just the `Questionnaire` |
| `fromFhir(diary, bundleOrResources, { baseUrl? })` | `{ entries, problems, skipped }` |
| `uuidV5(name, namespace?)` | the name-based UUIDs used for ids |

## What's included

- Days, time zones, diary definitions, entries and the log
- Statistics: symptom days, severity, streaks, medication days, measures,
  monthly, rolling, trends and triggers — with "not enough data" when there isn't
- Medication days against the ICHD-3 limits for medication overuse, with
  medication classes from ATC codes
- A doctor report: a printable page in 35 languages
- Export and import as FHIR R4 (Questionnaire, QuestionnaireResponse, Observation)
- A live demo with three diaries, and guides

## License

MIT © Jan Egil Staff Øvretveit (Qup DA)
