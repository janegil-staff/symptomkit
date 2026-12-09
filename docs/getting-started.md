# Getting started

symptomkit does the parts every symptom diary needs and most get subtly
wrong: which day an entry belongs to, checking what was entered, telling a
good day from a missing one, honest statistics, a report for the doctor, and
FHIR for health-record systems. Your app keeps its own screens and storage.

## Install

```bash
npm install symptomkit
```

ES modules, no dependencies, TypeScript types included. Runs in browsers,
Node 18+, Expo / React Native and Next.js.

## 1. Describe the diary

A diary definition is plain data: the symptoms and how they're scored, the
medicines, possible triggers and anything measured.

```js
// src/diary.js
import { defineDiary } from "symptomkit";

export const headache = defineDiary({
  id: "headache",
  dayStartsAt: "04:00", // an entry at 01:30 still belongs to the evening before
  symptoms: [
    { id: "pain", type: "scale", scale: [0, 3], label: "Headache" },
    { id: "nausea", type: "yes-no", label: "Nausea" },
  ],
  medications: [
    { id: "triptan", kind: "acute", maxDoses: 3, label: "Sumatriptan" },
    { id: "propranolol", kind: "preventive", label: "Propranolol" },
  ],
  triggers: [{ id: "sleep", label: "Poor sleep" }, { id: "stress", label: "Stress" }],
  measures: [{ id: "sleep-hours", min: 0, max: 16, decimals: 1, unit: "h", label: "Sleep" }],
});
```

If anything in the definition is wrong, `defineDiary` throws one
`DiaryError` that lists every problem.

## 2. Keep entries in a log

An entry is one day. A symptom that's left out means "not answered", which is
different from "no symptoms".

```js
// src/save-today.js
import { createLog } from "symptomkit";
import { headache } from "./diary.js";

const log = createLog(headache);
const day = headache.dayFor(new Date(), { timeZone: "Europe/Oslo" });

log.update(day, { symptoms: { pain: 2, nausea: true }, medications: { triptan: 1 } });
log.update(day, { measures: { "sleep-hours": 5.5 } }); // later the same day

const saved = JSON.stringify(log); // store it anywhere
const again = createLog(headache, JSON.parse(saved));
```

To check a form before saving, `headache.check(entry)` returns every problem
with a `path` (`"symptoms.pain"`) and a `code` (`"OUT_OF_RANGE"`), so you can
show each one next to its field in your own words.

## 3. Show the numbers

```js
// src/summary.js
import { summarize, trend } from "symptomkit";

const s = summarize(log, { from: "2026-11-10", to: "2026-12-09" });
s.symptomDays; // { count, of, rate, per30Days }
s.enoughData; // false when too many days are missing — say so instead of showing numbers

trend(log, { month: "2026-12", to: "2026-12-09" }).direction; // "better" | "worse" | "same" | "unknown"
```

## 4. Give the doctor a report

```js
// src/report.js
import { buildReport, renderReport } from "symptomkit";

const html = renderReport(buildReport(log, { from: "2026-09-01", to: "2026-12-09" }), {
  locale: "nb",
  labels: { pain: "Hodepine", nausea: "Kvalme" },
});
```

## Where next

- [Days and time zones](days.md): which day an entry belongs to.
- [Honest statistics](statistics.md): what the numbers mean and when to trust them.
- [The doctor report](report.md): languages, labels, PDF.
- [FHIR](fhir.md): export to and import from health-record systems.
- [In your apps](apps.md): Expo, a Node API and Next.js together.
- The [live demo](../examples/demo/) shows all of it in the browser.
