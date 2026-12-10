// test/report-overuse.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  defineDiary,
  createLog,
  buildReport,
  renderReport,
  STRINGS,
  REPORT_LOCALES,
  addDays,
  monthRange,
  addMonths,
} from "../src/index.js";

const withClasses = defineDiary({
  id: "headache",
  symptoms: [{ id: "pain", type: "scale", scale: [0, 3] }],
  medications: [
    { id: "suma", kind: "acute", atc: "N02CC01", label: "Sumatriptan <50 mg>" },
    { id: "ibux", kind: "acute", atc: "M01AE01", label: "Ibux" },
    { id: "para", kind: "acute", atc: "N02BE01", label: "Paracet" },
    { id: "prop", kind: "preventive" },
  ],
});
const withoutClasses = defineDiary({
  id: "headache",
  symptoms: [{ id: "pain", type: "scale", scale: [0, 3] }],
  medications: [{ id: "suma", kind: "acute" }],
});

/** Months of entries: triptan days, ibuprofen days, days recorded */
function fill(/** @type {any} */ diary, /** @type {string} */ firstMonth, /** @type {number[][]} */ plan) {
  const log = createLog(diary);
  plan.forEach(([suma, ibux, recorded], k) => {
    const { first, days } = monthRange(addMonths(firstMonth, k));
    for (let x = 0; x < (recorded ?? days); x++) {
      /** @type {Record<string, number>} */
      const medications = {};
      if (x < suma) medications.suma = 1;
      else if (x < suma + ibux) medications.ibux = 1;
      log.set({ day: addDays(first, x), symptoms: { pain: x < 16 ? 2 : 0 }, medications });
    }
  });
  return log;
}

test("a diary whose medications have classes gets the medication-days section", () => {
  const log = fill(withClasses, "2026-07", [
    [11, 2],
    [12, 3],
    [12, 2, 10],
    [13, 4],
    [11, 5],
  ]);
  const report = buildReport(log, { from: "2026-09-01", to: "2026-11-30" });
  assert.ok(report.overuse);
  assert.equal(report.overuse.months.length, 4); // at least four months, to see "more than 3 months"
  const html = renderReport(report);
  assert.match(html, /Medication days per month and ICHD-3 limits/);
  assert.match(html, /ICHD-3 8\.2\.2 · Sumatriptan &lt;50 mg&gt;/); // the app's label, escaped
  assert.ok(!html.includes("<50 mg>"));
  // triptan reached in all four months, and 4 months in a row is highlighted
  const triptanRow = /** @type {string} */ (html.split("<tr>").find((r) => r.includes("Triptans")));
  assert.equal((triptanRow.match(/class="hit"/g) ?? []).length, 5);
  // the month with only 10 days recorded is unclear where below a limit
  assert.match(html, /<td class="unclear"><bdi dir="ltr">\d+\?<\/bdi><\/td>/);
  assert.match(html, /\? Below the limit, but too few days filled in to tell\./);
  // it survives JSON, like the rest of the report
  assert.equal(renderReport(JSON.parse(JSON.stringify(report)), { created: 0 }), renderReport(report, { created: 0 }));
});

test("no classes, no section — and reports saved before 1.1 still render", () => {
  const log = fill(withoutClasses, "2026-09", [
    [11, 0],
    [12, 0],
    [12, 0],
  ]);
  const report = buildReport(log, { from: "2026-09-01", to: "2026-11-30" });
  assert.equal(report.overuse, null);
  assert.ok(!renderReport(report).includes("ICHD-3"));

  const fromBefore = /** @type {any} */ (
    buildReport(
      fill(withClasses, "2026-09", [
        [11, 0],
        [12, 0],
        [12, 0],
      ]),
      { from: "2026-09-01", to: "2026-11-30" },
    )
  );
  delete fromBefore.overuse; // as a report built by symptomkit 1.0
  const html = renderReport(fromBefore);
  assert.ok(!html.includes("ICHD-3"));
  assert.match(html, /<\/html>\s*$/);
});

test("at most the last six months are shown, and at most twelve are counted", () => {
  const log = fill(
    withClasses,
    "2025-12",
    Array.from({ length: 12 }, () => [11, 0]),
  );
  const report = buildReport(log, { from: "2025-12-01", to: "2026-11-30" });
  assert.equal(report.overuse?.months.length, 12);
  const triptan = report.overuse?.rules.find((r) => r.id === "triptan");
  assert.equal(triptan?.monthsInARow, 12);
  const html = renderReport(report, { locale: "en" });
  const header = /** @type {string} */ (html.split("Medication days per month and ICHD-3 limits")[1].split("</thead>")[0]);
  assert.equal((header.match(/<th>/g) ?? []).length, 2 + 6 + 1); // medicine, limit, six months, months in a row
  assert.match(header, /Jun.*Jul.*Aug.*Sep.*Oct.*Nov/s);
});

test("every language has the section in its own words; Arabic and Hebrew keep numbers left to right", () => {
  const report = buildReport(
    fill(withClasses, "2026-08", [
      [11, 2],
      [12, 3],
      [12, 2, 10],
      [13, 4],
    ]),
    { from: "2026-09-01", to: "2026-11-30" },
  );
  for (const locale of REPORT_LOCALES) {
    const html = renderReport(report, { locale });
    const t = STRINGS[locale];
    const esc = (/** @type {string} */ s) =>
      s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    for (const key of ["overuse", "limit", "inARow", "triptan", "nsaid", "paracetamol", "nonOpioid", "multiple", "overuseNote", "unclear"])
      assert.ok(html.includes(esc(t[/** @type {keyof typeof t} */ (key)])), `${locale}: ${key}`);
  }
  const ar = renderReport(report, { locale: "ar" });
  assert.match(ar, /dir="rtl"/);
  assert.match(ar, /<bdi dir="ltr">≥ 10<\/bdi>/);
});
