# The doctor report

```js
// share-report.js
import { buildReport, renderReport } from "symptomkit";

const report = buildReport(log, { from: "2026-09-01", to: "2026-11-30" });
const html = renderReport(report, {
  locale: "nb",
  patient: "Kari Nordmann",
  labels: { pain: "Hodepine", nausea: "Kvalme", triptan: "Sumatriptan", sleep: "Dårlig søvn" },
});
```

`buildReport` returns plain data, so you can test it, store it or send it to
a server. `renderReport` turns it into one self-contained HTML page, with no
scripts and nothing loaded from elsewhere.

## What's in it

- Key figures: days filled in, symptom days, per 30 days, the longest runs.
- A calendar coloured by severity of the `calendarSymptom` (the first scale
  symptom by default), with the gaps hatched.
- Symptom days per month, as a chart and a table.
- Symptoms, the medicines that were taken, and measurements.
- Medication days per month against the ICHD-3 limits, when the diary's
  medications have classes — see [medication overuse](medication-overuse.md).
- Trigger patterns that pass Fisher's test.
- The patient's notes, and a line saying it isn't a diagnosis.

## Languages

ar, bg, bs, ca, cs, da, de, el, en, es, et, fi, fr, he, hr, hu, is, it, ja, lt,
lv, mk, nb, nl, pl, pt, pt-BR, ro, ru, sk, sl, sr (Cyrillic), sv, tr, uk.

- Arabic and Hebrew are laid out right to left. A note in another script
  keeps its own direction.
- Dates and numbers come from the browser's `Intl`: `7,4` and `1. sep. 2026`
  in Norwegian, `2026年9月` in Japanese.
- `"no"` and `"nn"` use Bokmål. Regions fall back to their language
  (`de-AT` → `de`), and anything unknown to English.
- Names of symptoms, medicines and triggers are yours, through `labels`.
  Every word of the report itself can be replaced through `strings`.

```js
// custom-words.js
renderReport(report, { locale: "nb", strings: { title: "Hodepinedagboken" } });
```

> The translations weren't written by native medical translators. Have them
> checked before patients see them.

## PDF

**In a browser:** open the HTML in a window or an `<iframe srcdoc>`, then
`print()`. The page is laid out for A4 and keeps its colours when printed.

**In Expo:**

```js
// app/share-report.js
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";

const { uri } = await Print.printToFileAsync({ html });
await Sharing.shareAsync(uri, { mimeType: "application/pdf" });
```

**On a server**, with Playwright (or Puppeteer):

```js
// api/pdf.js
import { chromium } from "playwright";

const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent(html);
const pdf = await page.pdf({ format: "A4", printBackground: true });
await browser.close();
```

## Safe with what patients type

Notes, labels and names are escaped: a note containing `<script>` is printed
as text. If you add your own HTML around the report, escape there too.
