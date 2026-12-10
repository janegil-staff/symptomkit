// src/report.js
//
// The page a patient brings to the doctor. buildReport gathers the numbers
// as plain data (store it, send it, test it); renderReport turns them into one
// self-contained HTML page in any of 35 languages — no scripts, no external
// files, ready to show, print or save as PDF with the browser's print dialog.
//
//   const report = buildReport(log, { from: "2026-09-01", to: "2026-11-30" });
//   const html = renderReport(report, {
//     locale: "nb",
//     labels: { pain: "Hodepine", nausea: "Kvalme", triptan: "Triptan" },
//   });
//
// A report describes what was recorded. It doesn't diagnose, and says so.

import { summarize, monthly, triggers as triggerStats } from "./stats.js";
import { medicationOveruse } from "./overuse.js";
import { eachDay, monthOf, monthRange, addMonths, weekdayOf, compareDays, daySerial } from "./day.js";
import { DiaryError } from "./errors.js";
import { STRINGS, RTL, matchLocale } from "./i18n.js";

export const REPORT_FORMAT = "symptomkit-report";
export const REPORT_VERSION = 1;
const MAX_MONTHS = 24;

/** @typedef {ReturnType<typeof import("./log.js").createLog>} Log */

/**
 * @typedef {object} ReportOptions
 * @property {string} from
 * @property {string} to at most 24 months after from
 * @property {string} [calendarSymptom] the scale symptom whose score colours the calendar
 *   (default: the first scale symptom; without one, symptom days are one colour)
 * @property {0 | 1} [triggerLag] compare triggers with the same day (0) or the next (1)
 * @property {number} [triggerMaxP] show a trigger only if its pValue is below this (default 0.05)
 * @property {number} [minCoverage]
 * @property {number} [minDays]
 */

/**
 * The report's content as plain, JSON-safe data.
 * @param {Log} log
 * @param {ReportOptions} options
 */
export function buildReport(log, options) {
  const { from, to } = options;
  const summary = summarize(log, options);
  const months = monthly(log, options);
  if (months.length > MAX_MONTHS) throw new DiaryError(`A report covers at most ${MAX_MONTHS} months; this period has ${months.length}`);
  const diary = log.diary;

  const scaleSymptoms = diary.symptoms.filter((s) => s.type === "scale");
  const calendarSymptom = options.calendarSymptom ? diary.symptoms.find((s) => s.id === options.calendarSymptom) : scaleSymptoms[0];
  if (options.calendarSymptom && (!calendarSymptom || calendarSymptom.type !== "scale")) {
    throw new DiaryError(`calendarSymptom must be a scale symptom of this diary, got "${options.calendarSymptom}"`);
  }
  const levels = calendarSymptom && calendarSymptom.type === "scale" ? calendarSymptom.scale[1] - calendarSymptom.countsFrom + 1 : 1;

  /** @type {Map<string, { state: "missing" | "unknown" | "none" | "symptom", level: number }>} */
  const states = new Map();
  /** @type {{ day: string, text: string }[]} */
  const notes = [];
  for (const { day, entry } of log.days(from, to)) {
    const isSymptom = diary.isSymptomDay(entry);
    let level = 0;
    if (isSymptom && calendarSymptom && calendarSymptom.type === "scale") {
      const v = /** @type {number | undefined} */ (entry?.symptoms?.[calendarSymptom.id]);
      level = v !== undefined && v >= calendarSymptom.countsFrom ? v - calendarSymptom.countsFrom + 1 : 1;
    } else if (isSymptom) level = 1;
    states.set(day, { state: !entry ? "missing" : isSymptom === null ? "unknown" : isSymptom ? "symptom" : "none", level });
    if (entry?.note) notes.push({ day, text: entry.note });
  }

  const calendar = months.map((m) => {
    const { first, last } = monthRange(m.month);
    return {
      month: m.month,
      firstWeekday: weekdayOf(first),
      days: eachDay(first, last).map((day) => {
        const inPeriod = compareDays(day, from) >= 0 && compareDays(day, to) <= 0;
        return inPeriod ? { day, ...states.get(day) } : { day, state: "outside", level: 0 };
      }),
    };
  });

  return {
    format: REPORT_FORMAT,
    version: REPORT_VERSION,
    diary: diary.toJSON(),
    from,
    to,
    summary,
    months: months.map((m) => ({
      month: m.month,
      from: m.from,
      to: m.to,
      days: m.days,
      filled: m.filled,
      symptomDays: m.symptomDays.count,
      per30Days: m.symptomDays.per30Days,
      enoughData: m.enoughData,
      medicationDaysByKind: m.medicationDaysByKind,
    })),
    calendar: { symptom: calendarSymptom?.id ?? null, levels, months: calendar },
    triggers: triggerStats(log, { from, to, lag: options.triggerLag ?? 0 }),
    // Medication days against the ICHD-3 limits, when the diary's medications have classes.
    // At least 4 months back (to see "more than 3 months"), at most 12, whatever the report's period.
    overuse: diary.medications.some((m) => m.class)
      ? medicationOveruse(log, { month: monthOf(to), months: Math.max(4, Math.min(12, months.length)), minCoverage: options.minCoverage })
      : null,
    triggerMaxP: options.triggerMaxP ?? 0.05,
    triggerLag: options.triggerLag ?? 0,
    notes,
  };
}

/** @typedef {ReturnType<typeof buildReport>} Report */

/** @param {unknown} s */
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

/** Colours for severity levels, from light amber to deep red. @param {number} level @param {number} levels */
function levelColour(level, levels) {
  const t = levels <= 1 ? 1 : (level - 1) / (levels - 1);
  const from = [253, 214, 146];
  const to = [192, 41, 43];
  const c = from.map((f, i) => Math.round(f + (to[i] - f) * t));
  return `rgb(${c.join(",")})`;
}

/**
 * The report's words in one language, with your overrides.
 * @param {string} locale
 * @param {Partial<import("./i18n.js").Strings>} [overrides]
 */
export function reportStrings(locale, overrides = {}) {
  return { ...STRINGS.en, ...STRINGS[matchLocale(locale)], ...overrides };
}

/**
 * @typedef {object} RenderOptions
 * @property {string} [locale] e.g. "nb", "pt-BR", "ar" (default "en")
 * @property {Record<string, string>} [labels] names for symptoms, medicines, triggers and measures, by id
 * @property {Partial<import("./i18n.js").Strings>} [strings] replace any of the report's own words
 * @property {string} [title] default: the language's "Symptom diary"
 * @property {string} [patient] a name or reference to print at the top (optional)
 * @property {Date | number} [created] when the report was made (default now)
 */

/**
 * The report as one HTML page.
 * @param {Report} report
 * @param {RenderOptions} [options]
 */
export function renderReport(report, options = {}) {
  if (!report || report.format !== REPORT_FORMAT) throw new DiaryError("renderReport needs the result of buildReport");
  const lang = matchLocale(options.locale ?? "en");
  const intlLocale = options.locale && matchLocale(options.locale) !== "en" ? options.locale : lang;
  const t = reportStrings(lang, options.strings);
  const dir = RTL.has(lang) ? "rtl" : "ltr";
  /** @param {{ id: string, label?: string }} item */
  const label = (item) => options.labels?.[item.id] ?? item.label ?? item.id;

  const utc = (/** @type {string} */ day) => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10) || 1));
  const dateFmt = new Intl.DateTimeFormat(intlLocale, { dateStyle: "medium", timeZone: "UTC" });
  const monthFmt = new Intl.DateTimeFormat(intlLocale, { month: "long", year: "numeric", timeZone: "UTC" });
  const monthShort = new Intl.DateTimeFormat(intlLocale, { month: "short", timeZone: "UTC" });
  const weekdayFmt = new Intl.DateTimeFormat(intlLocale, { weekday: "narrow", timeZone: "UTC" });
  const num = new Intl.NumberFormat(intlLocale, { maximumFractionDigits: 1 });
  const pct = new Intl.NumberFormat(intlLocale, { style: "percent", maximumFractionDigits: 0 });
  const date = (/** @type {string} */ d) => esc(dateFmt.format(utc(d)));
  const n = (/** @type {number | null | undefined} */ v) => (v === null || v === undefined ? "–" : esc(num.format(v)));
  const p = (/** @type {number | null | undefined} */ v) => (v === null || v === undefined ? "–" : esc(pct.format(v)));
  const s = report.summary;

  // ---- key figures
  const figures = [
    [t.daysFilled, `${n(s.filled)} / ${n(s.days)} <small>(${p(s.coverage)})</small>`],
    [t.symptomDays, n(s.symptomDays.count)],
    [t.per30Days, n(s.symptomDays.per30Days)],
    [t.longestFree, n(s.streaks.longestSymptomFree?.length ?? 0)],
    [t.longestWith, n(s.streaks.longestWithSymptoms?.length ?? 0)],
  ];

  // ---- calendar
  // Monday-first weekday initials, from a known Monday (2024-01-01).
  const weekdays = Array.from({ length: 7 }, (_, i) => esc(weekdayFmt.format(Date.UTC(2024, 0, 1 + i))));
  const levels = report.calendar.levels;
  const cell = (/** @type {any} */ d) => {
    if (d.state === "outside") return `<span class="d out"></span>`;
    const dayNo = Number(d.day.slice(8));
    const style = d.state === "symptom" ? ` style="background:${levelColour(d.level, levels)}"` : "";
    return `<span class="d ${d.state}"${style} title="${date(d.day)}">${dayNo}</span>`;
  };
  const calendarHtml = report.calendar.months
    .map((m) => {
      const blanks = Array(m.firstWeekday - 1)
        .fill(`<span class="d out"></span>`)
        .join("");
      return `<div class="month"><div class="mname">${esc(monthFmt.format(utc(`${m.month}-01`)))}</div><div class="grid">${weekdays.map((w) => `<span class="wd">${w}</span>`).join("")}${blanks}${m.days.map(cell).join("")}</div></div>`;
    })
    .join("");
  const legendSteps = Array.from({ length: Math.min(levels, 5) }, (_, i) => {
    const level = levels <= 5 ? i + 1 : Math.round(1 + (i * (levels - 1)) / 4);
    return `<span class="sw" style="background:${levelColour(level, levels)}"></span>`;
  }).join("");
  const legend = `<div class="legend"><span><span class="sw none"></span>${esc(t.legendNone)}</span><span>${esc(t.legendMild)} ${legendSteps} ${esc(t.legendSevere)}</span><span><span class="sw missing"></span>${esc(t.legendMissing)}</span></div>`;

  // ---- months: chart and table
  const bars = report.months;
  const W = 640;
  const H = 150;
  const top = 10;
  const bottom = 28;
  const left = 28;
  const max = 30;
  const bw = Math.min(48, (W - left - 10) / Math.max(1, bars.length) - 8);
  const y = (/** @type {number} */ v) => top + (H - top - bottom) * (1 - Math.min(v, max) / max);
  const grid = [0, 10, 20, 30]
    .map(
      (v) =>
        `<line x1="${left}" x2="${W - 4}" y1="${y(v)}" y2="${y(v)}" class="gl"/><text x="${left - 6}" y="${y(v) + 4}" class="ax" text-anchor="end">${n(v)}</text>`,
    )
    .join("");
  const barSvg = bars
    .map((m, i) => {
      const x = left + 8 + i * ((W - left - 10) / bars.length);
      const lbl = `<text x="${x + bw / 2}" y="${H - 10}" class="ax" text-anchor="middle">${esc(monthShort.format(utc(`${m.month}-01`)))}</text>`;
      if (m.per30Days === null) return `<rect x="${x}" y="${y(30)}" width="${bw}" height="${y(0) - y(30)}" class="nodata"/>${lbl}`;
      const faded = m.enoughData ? "" : ` opacity="0.45"`;
      return `<rect x="${x}" y="${y(m.per30Days)}" width="${bw}" height="${Math.max(0, y(0) - y(m.per30Days))}" class="bar"${faded}/><text x="${x + bw / 2}" y="${y(m.per30Days) - 3}" class="val" text-anchor="middle">${n(m.per30Days)}</text>${lbl}`;
    })
    .join("");
  const chart = `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="${esc(t.per30Days)}" direction="ltr">${grid}${barSvg}</svg>`;
  const monthRows = bars
    .map(
      (m) =>
        `<tr${m.enoughData ? "" : ` class="thin"`}><td>${esc(monthFmt.format(utc(`${m.month}-01`)))}</td><td>${n(m.filled)} / ${n(m.days)}</td><td>${n(m.symptomDays)}</td><td>${n(m.per30Days)}</td></tr>`,
    )
    .join("");

  // ---- symptoms, medications, measures, triggers
  const symptomRows = report.diary.symptoms
    .map((def) => {
      const r = s.symptoms[def.id];
      const average = r.type === "scale" ? n(r.mean) : r.type === "count" ? n(r.meanPerDay) : "–";
      const worst = r.type === "yes-no" ? "–" : n(r.max);
      return `<tr><td>${esc(label(def))}</td><td>${n(r.days)} / ${n(r.answered)}</td><td>${average}</td><td>${worst}</td></tr>`;
    })
    .join("");
  const medRows = report.diary.medications
    .filter((def) => s.medications[def.id].days > 0)
    .map((def) => {
      const r = s.medications[def.id];
      return `<tr><td>${esc(label(def))}</td><td>${esc(t[/** @type {"acute"} */ (def.kind)] ?? def.kind)}</td><td>${n(r.days)}</td><td>${n(r.doses)}</td></tr>`;
    })
    .join("");
  const measureRows = report.diary.measures
    .filter((def) => s.measures[def.id].count > 0)
    .map((def) => {
      const r = s.measures[def.id];
      const unit = def.unit ? ` <small>${esc(def.unit)}</small>` : "";
      return `<tr><td>${esc(label(def))}${unit}</td><td>${n(r.median)}</td><td>${n(r.min)}</td><td>${n(r.max)}</td></tr>`;
    })
    .join("");
  const triggerRows = report.triggers
    // Only patterns with enough days that are unlikely to be chance alone.
    .filter((tr) => tr.enoughData && tr.pValue < report.triggerMaxP && (tr.difference ?? 0) > 0)
    .map((tr) => {
      const def = report.diary.triggers.find((x) => x.id === tr.id) ?? { id: tr.id };
      return `<tr><td>${esc(label(def))}</td><td>${p(tr.rateWith)} <small>(${n(tr.daysWith)})</small></td><td>${p(tr.rateWithout)} <small>(${n(tr.daysWithout)})</small></td></tr>`;
    })
    .join("");
  // dir="auto": a note keeps its own direction (English inside an Arabic report, and the reverse).
  const noteItems = report.notes.map((x) => `<li><time>${date(x.day)}</time> <span dir="auto">${esc(x.text)}</span></li>`).join("");

  const created = options.created ?? Date.now();
  const createdText = esc(new Intl.DateTimeFormat(intlLocale, { dateStyle: "medium" }).format(created));
  const title = options.title ?? t.title;
  const section = (/** @type {string} */ heading, /** @type {string} */ body) => `<section><h2>${esc(heading)}</h2>${body}</section>`;
  const table = (/** @type {string[]} */ head, /** @type {string} */ rows) =>
    `<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table>`;

  // ---- medication days against the ICHD-3 limits (reports from before 1.1 have no overuse)
  let overuseHtml = "";
  const ov = /** @type {import("./overuse.js").OveruseResult | null | undefined} */ (/** @type {any} */ (report).overuse);
  if (ov && ov.rules.length > 1) {
    const shown = Math.min(6, ov.months.length); // the last six months fit on a page
    const start = ov.months.length - shown;
    /** @type {Record<string, string>} */
    const ruleText = {
      ergotamine: t.ergotamine,
      triptan: t.triptan,
      paracetamol: t.paracetamol,
      nsaid: t.nsaid,
      "other-non-opioid": t.otherNonOpioid,
      "non-opioid": t.nonOpioid,
      opioid: t.opioid,
      combination: t.combination,
      multiple: t.multiple,
      headache: t.symptomDays,
    };
    /** @type {Record<string, string[]>} */
    const classesOf = { "other-non-opioid": ["other-non-opioid"], "non-opioid": [], multiple: [], headache: [] };
    const medNames = (/** @type {string} */ id) =>
      (classesOf[id] ?? [id])
        .flatMap((c) => ov.counted[c] ?? [])
        .map((mid) => label(report.diary.medications.find((m) => m.id === mid) ?? { id: mid }));
    let anyUnclear = false;
    const rows = ov.rules
      .map((r) => {
        const names = medNames(r.id);
        const cells = r.days.slice(start).map((d, i) => {
          const reached = r.reached[start + i];
          if (reached === true) return `<td class="hit">${n(d)}</td>`;
          if (reached === null) {
            anyUnclear = true;
            return `<td class="unclear"><bdi dir="ltr">${n(d)}?</bdi></td>`;
          }
          return `<td>${n(d)}</td>`;
        });
        const run = r.monthsInARow > 0 ? `<td class="${r.moreThanThreeMonths ? "hit" : ""}">${n(r.monthsInARow)}</td>` : "<td>–</td>";
        return `<tr${r.id === "headache" ? ` class="sep"` : ""}><td>${esc(ruleText[r.id] ?? r.id)}<small class="ichd"> ICHD-3 ${esc(r.ichd)}${names.length ? ` · ${esc(names.join(", "))}` : ""}</small></td><td><bdi dir="ltr">≥ ${n(r.limit)}</bdi></td>${cells.join("")}${run}</tr>`;
      })
      .join("");
    const head = [t.medication, t.limit, ...ov.months.slice(start).map((m) => monthShort.format(utc(`${m.month}-01`))), t.inARow];
    overuseHtml = section(
      t.overuse,
      `<div class="wide">${table(head, rows)}</div><p class="small">${esc(t.overuseNote)}${anyUnclear ? ` ${esc(t.unclear)}` : ""}</p>`,
    );
  }

  return `<!doctype html>
<html lang="${esc(lang)}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} — ${date(report.from)} – ${date(report.to)}</title>
<style>${CSS}</style>
</head>
<body>
<main class="report">
<header>
<h1>${esc(title)}</h1>
${options.patient ? `<p class="patient">${esc(options.patient)}</p>` : ""}
<dl class="meta"><dt>${esc(t.period)}</dt><dd>${date(report.from)} – ${date(report.to)}</dd><dt>${esc(t.created)}</dt><dd>${createdText}</dd></dl>
</header>
${s.enoughData ? "" : `<p class="warn">${esc(t.lowData)}</p>`}
<div class="figures">${figures.map(([k, v]) => `<div><span class="k">${esc(k)}</span><span class="v">${v}</span></div>`).join("")}</div>
${section(t.calendar, `<div class="months">${calendarHtml}</div>${legend}`)}
${section(t.byMonth, `${chart}${table([t.month, t.daysFilled, t.symptomDays, t.per30Days], monthRows)}`)}
${section(t.symptoms, table([t.symptom, t.daysWith, t.average, t.worst], symptomRows))}
${medRows ? section(t.medications, table([t.medication, "", t.daysTaken, t.doses], medRows)) : ""}
${overuseHtml}
${measureRows ? section(t.measurements, table([t.measurement, t.median, t.lowest, t.highest], measureRows)) : ""}
${triggerRows ? section(t.triggers, `${table([t.trigger, t.withTrigger, t.withoutTrigger], triggerRows)}<p class="small">${esc(t.triggersNote)}</p>`) : ""}
${noteItems ? section(t.notes, `<ul class="notes">${noteItems}</ul>`) : ""}
<footer>${esc(t.disclaimer)}</footer>
</main>
</body>
</html>
`;
}

const CSS = `
@page { size: A4; margin: 14mm 12mm; }
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; background: #f4f5f7; color: #1d2733; font: 14px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", Arial, sans-serif; }
.report { max-width: 800px; margin: 24px auto; background: #fff; padding: 32px 36px; border-radius: 10px; box-shadow: 0 1px 4px rgba(0,0,0,.08); }
header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 8px 24px; border-bottom: 2px solid #1d2733; padding-bottom: 10px; }
h1 { margin: 0; font-size: 24px; }
.patient { margin: 0; font-weight: 600; flex-basis: 100%; order: 2; }
.meta { display: grid; grid-template-columns: auto auto; gap: 0 10px; margin: 0; font-size: 13px; }
.meta dt { color: #5b6776; } .meta dd { margin: 0; }
.warn { background: #fff4e0; border: 1px solid #f0c060; border-radius: 6px; padding: 8px 12px; margin: 14px 0 0; }
.figures { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; margin: 16px 0 4px; }
.figures div { background: #f4f6f9; border-radius: 6px; padding: 8px 10px; display: flex; flex-direction: column; justify-content: space-between; }
.figures .k { font-size: 11.5px; color: #5b6776; line-height: 1.25; }
.figures .v { font-size: 22px; font-weight: 700; margin-top: 4px; }
.figures small { font-size: 12px; font-weight: 400; color: #5b6776; }
section { margin-top: 18px; break-inside: avoid; }
h2 { font-size: 15px; margin: 0 0 8px; padding-bottom: 4px; border-bottom: 1px solid #d8dde3; }
.months { display: flex; flex-wrap: wrap; gap: 14px 18px; }
.month { width: 168px; }
.mname { font-size: 12px; font-weight: 600; margin-bottom: 3px; text-transform: capitalize; }
.grid { display: grid; grid-template-columns: repeat(7, 22px); gap: 2px; }
.wd { font-size: 10px; color: #8a95a3; text-align: center; }
.d { width: 22px; height: 18px; font-size: 10px; line-height: 18px; text-align: center; border-radius: 3px; color: #1d2733; }
.d.none { background: #cfeedd; }
.d.symptom { color: #fff; font-weight: 600; }
.d.missing { background: repeating-linear-gradient(135deg, #fff 0 3px, #e4e7eb 3px 5px); color: #8a95a3; outline: 1px solid #e4e7eb; outline-offset: -1px; }
.d.unknown { background: #eef0f3; color: #8a95a3; }
.d.out { visibility: hidden; }
.legend { display: flex; flex-wrap: wrap; gap: 6px 18px; margin-top: 8px; font-size: 12px; color: #5b6776; align-items: center; }
.legend > span { display: inline-flex; align-items: center; gap: 3px; }
.sw { display: inline-block; width: 14px; height: 12px; border-radius: 2px; }
.sw.none { background: #cfeedd; } .sw.missing { background: repeating-linear-gradient(135deg, #fff 0 3px, #e4e7eb 3px 5px); outline: 1px solid #e4e7eb; }
.chart { width: 100%; height: auto; display: block; margin-bottom: 6px; }
.chart .gl { stroke: #e4e7eb; } .chart .ax { font-size: 10px; fill: #8a95a3; } .chart .val { font-size: 10px; fill: #1d2733; }
.chart .bar { fill: #d9534f; } .chart .nodata { fill: none; stroke: #c9ced5; stroke-dasharray: 3 3; }
table { width: 100%; border-collapse: collapse; font-size: 13px; }
th { text-align: start; font-weight: 600; color: #5b6776; font-size: 12px; border-bottom: 1px solid #d8dde3; padding: 4px 6px; }
td { padding: 4px 6px; border-bottom: 1px solid #eef0f3; font-variant-numeric: tabular-nums; }
tr.thin td { color: #8a95a3; }
td small { color: #8a95a3; }
.small { font-size: 12px; color: #5b6776; margin: 6px 0 0; }
.wide { overflow-x: auto; }
td.hit { background: #fde2e1; color: #8f1d1b; font-weight: 700; }
td.unclear { color: #8a95a3; }
small.ichd { display: block; font-size: 11px; }
tr.sep td { border-top: 2px solid #d8dde3; }
.notes { margin: 0; padding-inline-start: 18px; font-size: 13px; }
.notes li { margin: 3px 0; white-space: pre-wrap; }
.notes time { color: #5b6776; font-variant-numeric: tabular-nums; margin-inline-end: 6px; }
footer { margin-top: 22px; padding-top: 8px; border-top: 1px solid #d8dde3; font-size: 11.5px; color: #5b6776; }
@media print {
  body { background: #fff; }
  .report { margin: 0; padding: 0; box-shadow: none; max-width: none; }
}
@media (max-width: 640px) {
  .report { margin: 0; border-radius: 0; padding: 20px 16px; }
  .figures { grid-template-columns: repeat(2, 1fr); }
}
`;
