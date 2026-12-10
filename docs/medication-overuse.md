# Medication overuse

Taking headache medicine too often can itself cause headache. The
International Classification of Headache Disorders (ICHD-3, section 8.2) sets
limits for how many days a month each kind of medicine can be taken before a
doctor should look at it. symptomkit counts those days from the diary and puts
them next to the limits.

> **It counts; it doesn't diagnose.** `medicationOveruse` and the report say
> how many days were recorded and whether a limit was reached. Whether that
> means medication-overuse headache is a doctor's judgement — ICHD-3 itself
> notes that the day limits come from expert opinion, and a diagnosis needs
> more than a count. Don't build features that tell a patient they have it.

## 1. Give medications a class

Add an ATC code, and symptomkit works out the class:

```js
// diary.js
import { defineDiary } from "symptomkit";

export const headache = defineDiary({
  id: "headache",
  symptoms: [{ id: "pain", type: "scale", scale: [0, 3] }],
  medications: [
    { id: "sumatriptan", kind: "acute", atc: "N02CC01" },  // → triptan
    { id: "ibuprofen", kind: "acute", atc: "M01AE01" },    // → nsaid
    { id: "paracetamol", kind: "acute", atc: "N02BE01" },  // → paracetamol
    { id: "paralgin", kind: "acute", atc: "N02AJ06" },     // → combination (codeine + paracetamol)
    { id: "home-mix", kind: "acute", class: "combination" }, // or set the class by hand
    { id: "propranolol", kind: "preventive" },              // no class: not counted
  ],
});
```

| Class | ICHD-3 | ATC codes |
|---|---|---|
| `ergotamine` | 8.2.1 | N02CA |
| `triptan` | 8.2.2 | N02CC |
| `paracetamol` | 8.2.3.1 | N02BE |
| `nsaid` (including acetylsalicylic acid) | 8.2.3.2 | M01A, N02BA |
| `other-non-opioid` | 8.2.3.3 | N02BB, N02BG |
| `opioid` | 8.2.4 | N02A |
| `combination` | 8.2.5 | N02AJ, and any full code ending in 50–99 (WHO's numbers for combinations) |
| `other` | 8.2.8 | — set by hand; counted, but ICHD-3 gives no number of days |

A class set by hand wins over the ATC code. Codes outside these groups — the
CGRP medicines in N02CD, for example — get no class unless you set one.
`classFromAtc(code)` gives the class for any code.

The ATC code also goes into the FHIR Questionnaire, as a coding with the
system `http://www.whocc.no/atc`.

## 2. Count

```js
// overuse.js
import { medicationOveruse } from "symptomkit";

const r = medicationOveruse(log, { month: "2026-11", months: 6 });

r.rules;
// [{ id: "triptan", ichd: "8.2.2", limit: 10,
//    days: [0, 11, 11, 11, 11, 11],
//    reached: [null, true, true, true, true, true],
//    monthsInARow: 5, moreThanThreeMonths: true }, …,
//  { id: "headache", ichd: "8.2 A", limit: 15, … }]
r.reached;  // ["triptan"] — the medication rules reached for more than 3 months
r.months;   // [{ month: "2026-06", days: 30, recorded: 0, coverage: 0, enoughData: false, classDays: {…} }, …]
r.counted;  // { triptan: ["sumatriptan"], nsaid: ["ibuprofen"], … }
```

The rules, from ICHD-3:

| Rule | Days per month |
|---|---|
| Ergotamine, triptans, opioids, combination painkillers — each | 10 |
| Paracetamol, NSAIDs, other non-opioid painkillers — each | 15 |
| All non-opioid painkillers together (they're one class) | 15 |
| Several classes together, when none reaches its own limit | 10 |
| Headache days (the diary's symptom days) | 15 |

Only the rules that can apply to the diary are listed: "several classes
together" needs more than one class, the non-opioid total more than one kind
of non-opioid painkiller.

### How it counts

- **Medication days, not doses.** Two doses, or two triptans, on one day are
  one triptan day.
- **Whole calendar months**, as ICHD-3 counts them — not scaled to 30 days.
- **Only days with an entry.** A day nothing was recorded is never a
  medication day, so counts are what was recorded and never more.
- **Unclear months.** Below a limit, but with fewer than `minCoverage` (70 %)
  of the days recorded, `reached` is `null`: the missing days could have
  reached it. At or above a limit is `true` however many days are missing.
- **More than 3 months** is `monthsInARow > 3`: four calendar months in a
  row, ending with `month`, where the limit was reached. An unclear month
  breaks the run.
- **Several classes together** only counts in a month where no single rule
  was reached, as ICHD-3 says.
- Medications count by class whatever their `kind`.

## 3. In the doctor report

When a diary's medications have classes, `buildReport` adds `overuse`, and
`renderReport` shows it as a table: one row per rule with the medicines that
were counted, the last six months, the limit, and the months in a row.
Numbers at or above a limit are highlighted; unclear months are marked with a
`?`. It counts at least four months, so "more than 3 months" can show even in
a three-month report.

The table is in all 35 report languages. As with the rest of the report, the
translations should be reviewed by native medical translators before patients
see them.
