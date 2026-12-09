// test/report.test.js
//
// The doctor report: its data, its HTML in 35 languages, right-to-left,
// safety against HTML in notes, and only trustworthy trigger patterns.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  defineDiary, createLog, buildReport, renderReport, reportStrings, matchLocale, fisherExact, triggers,
  STRINGS, REPORT_LOCALES, eachDay, DiaryError,
} from "../src/index.js";

const headache = defineDiary({
  id: "headache",
  symptoms: [{ id: "pain", type: "scale", scale: [0, 3] }, { id: "nausea", type: "yes-no" }],
  medications: [{ id: "triptan", kind: "acute" }, { id: "propranolol", kind: "preventive" }],
  triggers: ["sleep", "alcohol"],
  measures: [{ id: "sleep-hours", min: 0, max: 16, decimals: 1, unit: "h" }],
});

/** 90 days: poor sleep really brings headaches; alcohol is noise. */
function sampleLog() {
  const log = createLog(headache);
  for (const [i, day] of eachDay("2026-09-01", "2026-11-29").entries()) {
    if (i % 11 === 4) continue; // forgotten days
    const badSleep = i % 4 === 0;
    const wine = i % 7 === 3;
    const pain = badSleep ? (i % 8 === 0 ? 3 : 2) : i % 9 === 5 ? 1 : 0;
    log.set({
      day,
      symptoms: { pain, nausea: pain === 3 },
      medications: pain >= 2 ? { triptan: 1 } : i > 40 ? { propranolol: 1 } : {},
      triggers: [...(badSleep ? ["sleep"] : []), ...(wine ? ["alcohol"] : [])],
      measures: { "sleep-hours": badSleep ? 5.5 : 7.5 },
      ...(i === 10 ? { note: `<script>alert("x")</script> & "quotes"` } : {}),
    });
  }
  return log;
}

test("the report's data adds up with the statistics", () => {
  const log = sampleLog();
  const r = buildReport(log, { from: "2026-09-01", to: "2026-11-29" });
  assert.equal(r.format, "symptomkit-report");
  assert.equal(r.calendar.symptom, "pain");
  assert.equal(r.calendar.levels, 3); // scores 1, 2, 3 on a 0–3 scale
  assert.deepEqual(r.calendar.months.map((m) => [m.month, m.firstWeekday, m.days.length]), [
    ["2026-09", 2, 30], // 1 September 2026 is a Tuesday
    ["2026-10", 4, 31],
    ["2026-11", 7, 30],
  ]);
  const days = r.calendar.months.flatMap((m) => m.days);
  const count = (state) => days.filter((d) => d.state === state).length;
  assert.equal(count("outside"), 1); // 30 November is after the period
  assert.equal(count("missing"), r.summary.days - r.summary.filled);
  assert.equal(count("symptom"), r.summary.symptomDays.count);
  assert.equal(count("none") + count("symptom"), r.summary.answered);
  assert.ok(days.filter((d) => d.state === "symptom").every((d) => d.level >= 1 && d.level <= 3));
  assert.equal(r.months.reduce((n, m) => n + m.symptomDays, 0), r.summary.symptomDays.count);
  assert.equal(r.notes.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(r)), r, "plain JSON-safe data");
});

test("triggers: a real pattern passes the test, noise doesn't", () => {
  const r = buildReport(sampleLog(), { from: "2026-09-01", to: "2026-11-29" });
  const sleep = r.triggers.find((t) => t.id === "sleep");
  const alcohol = r.triggers.find((t) => t.id === "alcohol");
  assert.ok(sleep.enoughData && sleep.pValue < 0.001, `sleep p=${sleep.pValue}`);
  assert.ok(alcohol.enoughData && alcohol.pValue > 0.05, `alcohol p=${alcohol.pValue}`);
  const html = renderReport(r, { labels: { sleep: "Poor sleep", alcohol: "Alcohol" } });
  assert.match(html, /Poor sleep/);
  assert.doesNotMatch(html, /Alcohol/, "a chance pattern isn't shown to the doctor");
  // Even with no threshold at all, a trigger that came with *fewer* symptoms isn't listed as a trigger.
  assert.ok(alcohol.difference < 0);
  const loose = buildReport(sampleLog(), { from: "2026-09-01", to: "2026-11-29", triggerMaxP: 1.01 });
  assert.doesNotMatch(renderReport(loose, { labels: { alcohol: "Alcohol" } }), /Alcohol/);
  // The threshold is the app's choice: a strict one can hide even a strong pattern.
  const strict = buildReport(sampleLog(), { from: "2026-09-01", to: "2026-11-29", triggerMaxP: 0 });
  assert.doesNotMatch(renderReport(strict, { labels: { sleep: "Poor sleep" } }), /Poor sleep/);
});

test("Fisher's exact test matches known results", () => {
  assert.equal(fisherExact(3, 1, 1, 3).toFixed(4), "0.4857"); // the tea-tasting lady
  assert.equal(fisherExact(1, 9, 11, 3).toFixed(6), "0.002759");
  assert.equal(fisherExact(10, 0, 0, 10).toExponential(3), "1.083e-5");
  assert.equal(fisherExact(0, 0, 4, 6), 1); // nothing to compare
  assert.equal(fisherExact(5, 5, 5, 5), 1);
  const log = sampleLog();
  for (const t of triggers(log, { from: "2026-09-01", to: "2026-11-29" })) assert.ok(t.pValue >= 0 && t.pValue <= 1);
});

test("the HTML: numbers, labels, a page that stands alone", () => {
  const r = buildReport(sampleLog(), { from: "2026-09-01", to: "2026-11-29" });
  const html = renderReport(r, {
    locale: "en",
    patient: "Kari Nordmann",
    created: Date.UTC(2026, 11, 9),
    labels: { pain: "Headache", triptan: "Sumatriptan", "sleep-hours": "Sleep" },
  });
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /<html lang="en" dir="ltr">/);
  assert.match(html, /Kari Nordmann/);
  assert.match(html, /Sep 1, 2026 – Nov 29, 2026/);
  assert.match(html, /Headache/);
  assert.match(html, /Sumatriptan/);
  assert.match(html, /Sleep <small>h<\/small>/);
  assert.match(html, new RegExp(`<span class="v">${r.summary.symptomDays.count}</span>`));
  assert.match(html, /It is not a diagnosis/);
  assert.doesNotMatch(html, /<script/i, "no scripts");
  assert.doesNotMatch(html, /(src|href)="?https?:/i, "nothing loaded from elsewhere");
  // Medicines nobody took aren't listed.
  assert.doesNotMatch(renderReport(buildReport(sampleLog(), { from: "2026-09-01", to: "2026-09-30" })), /propranolol/);
});

test("HTML in a note is shown as text, never run", () => {
  const html = renderReport(buildReport(sampleLog(), { from: "2026-09-01", to: "2026-11-29" }));
  assert.match(html, /&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt; &amp; &quot;quotes&quot;/);
  const evil = renderReport(buildReport(sampleLog(), { from: "2026-09-01", to: "2026-09-30" }), {
    patient: `"><img src=x onerror=alert(1)>`,
    labels: { pain: "<b>pain</b>" },
    title: "</title><script>",
  });
  assert.doesNotMatch(evil, /<img|<b>pain|<\/title><script>/);
});

test("all 35 languages have every word", () => {
  assert.equal(REPORT_LOCALES.length, 35);
  const keys = Object.keys(STRINGS.en).sort();
  for (const locale of REPORT_LOCALES) {
    assert.deepEqual(Object.keys(STRINGS[locale]).sort(), keys, `${locale} has the same words`);
    for (const k of keys) assert.ok(STRINGS[locale][k].trim().length > 0, `${locale}.${k}`);
  }
  // Each language renders without throwing.
  const r = buildReport(sampleLog(), { from: "2026-11-01", to: "2026-11-29" });
  for (const locale of REPORT_LOCALES) assert.match(renderReport(r, { locale }), new RegExp(`<html lang="${locale}"`));
});

test("languages: matching, right to left, local number and date formats", () => {
  assert.equal(matchLocale("no"), "nb");
  assert.equal(matchLocale("nn-NO"), "nb");
  assert.equal(matchLocale("de-AT"), "de");
  assert.equal(matchLocale("pt-br"), "pt-BR");
  assert.equal(matchLocale("pt-PT"), "pt");
  assert.equal(matchLocale("xx"), "en");
  const r = buildReport(sampleLog(), { from: "2026-09-01", to: "2026-11-29" });
  const ar = renderReport(r, { locale: "ar" });
  assert.match(ar, /<html lang="ar" dir="rtl">/);
  assert.match(renderReport(r, { locale: "he" }), /dir="rtl"/);
  const nb = renderReport(r, { locale: "nb", created: Date.UTC(2026, 11, 9) });
  assert.match(nb, /Symptomdagbok/);
  assert.match(nb, /1\. sep\. 2026/);
  assert.match(nb, /\d+,\d/, "decimal comma");
  assert.match(renderReport(r, { locale: "ja" }), /2026年9月/);
  assert.match(renderReport(r, { locale: "sr" }), /Дневник симптома/);
  // Override any word.
  assert.match(renderReport(r, { locale: "nb", strings: { title: "Hodepinedagboken" } }), /<h1>Hodepinedagboken<\/h1>/);
  assert.equal(reportStrings("nb", { notes: "Kommentarer" }).notes, "Kommentarer");
});

test("too little data: the report says so up front", () => {
  const log = sampleLog();
  const thin = renderReport(buildReport(log, { from: "2026-08-01", to: "2026-09-10" }));
  assert.match(thin, /Too few days were filled in/);
  assert.doesNotMatch(renderReport(buildReport(log, { from: "2026-09-01", to: "2026-11-29" })), /Too few days/);
});

test("limits and mistakes", () => {
  const log = sampleLog();
  assert.throws(() => buildReport(log, { from: "2024-01-01", to: "2026-11-29" }), /at most 24 months/);
  assert.throws(() => buildReport(log, { from: "2026-09-01", to: "2026-11-29", calendarSymptom: "nausea" }), /scale symptom/);
  assert.throws(() => renderReport({ hello: 1 }), (e) => e instanceof DiaryError);
  // A diary without a scale symptom still gets a calendar, one colour for symptom days.
  const simple = defineDiary({ id: "itch", symptoms: [{ id: "itch", type: "yes-no" }] });
  const s = createLog(simple, [{ day: "2026-12-01", symptoms: { itch: true } }]);
  const r = buildReport(s, { from: "2026-12-01", to: "2026-12-07" });
  assert.equal(r.calendar.symptom, null);
  assert.equal(r.calendar.months[0].days[0].level, 1);
  assert.match(renderReport(r), /class="d symptom"/);
});
