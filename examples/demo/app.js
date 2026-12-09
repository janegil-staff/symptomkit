// examples/demo/app.js
//
// A whole symptom diary in one page, on symptomkit: an entry form built from
// the diary definition (errors shown next to each field), a calendar, the
// statistics, trigger patterns, the doctor report in 35 languages, and FHIR
// export and import. Everything stays in this browser.

import {
  createLog, dayOf, addDays, monthOf, monthRange, addMonths, eachDay, weekdayOf, compareDays,
  summarize, rolling, trend, triggers, buildReport, renderReport, toFhir, fromFhir, REPORT_LOCALES, DiaryError,
} from "symptomkit";
import { DIARIES, sampleEntries, labelsOf } from "./diaries.js";

const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));
const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// ---------------------------------------------------------------- state

let kind = /** @type {keyof typeof DIARIES} */ (localStorage.getItem("symptomkit-demo:kind") ?? "headache");
if (!DIARIES[kind]) kind = "headache";
let diary = DIARIES[kind].diary;
let log = load();
let today = dayOf(Date.now(), { timeZone, dayStartsAt: diary.dayStartsAt });
let selected = today;
let calMonth = monthOf(today);
/** The form's working copy of the selected day. */
let draft = {};

function storageKey() {
  return `symptomkit-demo:${kind}`;
}
function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey()) ?? "null");
    return saved ? createLog(diary, saved) : createLog(diary);
  } catch (e) {
    console.warn("Couldn't load the saved diary:", e);
    return createLog(diary);
  }
}
function persist() {
  try {
    localStorage.setItem(storageKey(), JSON.stringify(log));
  } catch {
    // private mode or full: the demo still works for this visit
  }
}

// ---------------------------------------------------------------- tabs

function renderTabs() {
  $("tabs").innerHTML = Object.entries(DIARIES)
    .map(([k, d]) => `<button type="button" data-kind="${k}" aria-pressed="${k === kind}">${esc(d.name)}</button>`)
    .join("");
}
$("tabs").addEventListener("click", (e) => {
  const k = /** @type {HTMLElement} */ (e.target).closest("button")?.dataset.kind;
  if (!k || k === kind) return;
  kind = /** @type {any} */ (k);
  localStorage.setItem("symptomkit-demo:kind", kind);
  diary = DIARIES[kind].diary;
  log = load();
  today = dayOf(Date.now(), { timeZone, dayStartsAt: diary.dayStartsAt });
  selected = today;
  calMonth = monthOf(today);
  renderAll();
});

// ---------------------------------------------------------------- entry form

function select(day) {
  selected = day;
  calMonth = monthOf(day);
  renderForm();
  renderCalendar();
}

function renderForm() {
  $("day").value = selected;
  $("day").max = today;
  $("next-day").disabled = compareDays(selected, today) >= 0;
  draft = log.get(selected) ?? { day: selected };
  const words = DIARIES[kind].scaleWords;
  const parts = [];

  for (const s of diary.symptoms) {
    const v = draft.symptoms?.[s.id];
    let control;
    if (s.type === "yes-no") {
      control = `<div class="seg" data-symptom="${s.id}">${[["true", "Yes"], ["false", "No"]]
        .map(([val, text]) => `<button type="button" data-value="${val}" aria-pressed="${String(v) === val}">${text}</button>`)
        .join("")}<button type="button" class="clear" data-value="">Not answered</button></div>`;
    } else if (s.type === "scale") {
      const [min, max] = s.scale;
      const buttons = [];
      for (let n = min; n <= max; n++) {
        const title = words?.[n - min] ?? String(n);
        buttons.push(`<button type="button" data-value="${n}" aria-pressed="${v === n}" title="${esc(title)}">${words && max - min <= 4 ? esc(title) : n}</button>`);
      }
      control = `<div class="seg" data-symptom="${s.id}">${buttons.join("")}<button type="button" class="clear" data-value="">Not answered</button></div>`;
    } else {
      control = `<div class="stepper" data-symptom="${s.id}" data-count><button type="button" data-step="-1" aria-label="Fewer">−</button><span>${v ?? "–"}</span><button type="button" data-step="1" aria-label="More">+</button></div>`;
    }
    parts.push(`<div class="field" data-path="symptoms.${s.id}"><span class="label">${esc(s.label ?? s.id)}</span>${control}</div>`);
  }

  if (diary.medications.length) {
    const meds = diary.medications
      .map((m) => `<span>${esc(m.label ?? m.id)} <span class="unit">${m.kind}</span></span><div class="stepper" data-med="${m.id}"><button type="button" data-step="-1" aria-label="Fewer doses">−</button><span>${draft.medications?.[m.id] ?? 0}</span><button type="button" data-step="1" aria-label="More doses">+</button></div>`)
      .join("");
    parts.push(`<div class="field" data-path="medications"><span class="label">Medication (doses)</span><div class="meds">${meds}</div></div>`);
  }
  if (diary.triggers.length) {
    const chips = diary.triggers
      .map((t) => `<button type="button" data-trigger="${t.id}" aria-pressed="${!!draft.triggers?.includes(t.id)}">${esc(t.label ?? t.id)}</button>`)
      .join("");
    parts.push(`<div class="field" data-path="triggers"><span class="label">Possible triggers</span><div class="chips">${chips}</div></div>`);
  }
  for (const m of diary.measures) {
    const v = draft.measures?.[m.id];
    const step = m.decimals ? String(10 ** -m.decimals) : "1";
    parts.push(`<div class="field" data-path="measures.${m.id}"><label for="m-${m.id}">${esc(m.label ?? m.id)}</label><input type="number" id="m-${m.id}" data-measure="${m.id}" step="${step}" min="${m.min}" max="${m.max}" value="${v ?? ""}" inputmode="decimal"><span class="unit">${esc(m.unit ?? "")}</span></div>`);
  }
  parts.push(`<div class="field" data-path="note"><label for="note">Note</label><textarea id="note" maxlength="${diary.maxNoteLength + 50}">${esc(draft.note ?? "")}</textarea></div>`);
  $("entry").innerHTML = parts.join("");
  const filled = log.has(selected);
  $("delete").disabled = !filled;
  setStatus(filled ? `Saved · ${diary.completeness(log.get(selected))}` : "Not filled in yet", "");
}

$("entry").addEventListener("click", (e) => {
  const btn = /** @type {HTMLElement} */ (e.target).closest("button");
  if (!btn) return;
  const seg = btn.closest("[data-symptom]");
  if (seg && !("count" in seg.dataset)) {
    const id = seg.dataset.symptom;
    const raw = btn.dataset.value;
    const def = diary.symptoms.find((s) => s.id === id);
    draft.symptoms = { ...draft.symptoms };
    if (raw === "") delete draft.symptoms[id];
    else draft.symptoms[id] = def.type === "yes-no" ? raw === "true" : Number(raw);
    for (const b of seg.querySelectorAll("button")) b.setAttribute("aria-pressed", String(b === btn && raw !== ""));
    return;
  }
  const stepper = btn.closest(".stepper");
  if (stepper && btn.dataset.step) {
    const delta = Number(btn.dataset.step);
    const span = stepper.querySelector("span");
    if (stepper.dataset.med) {
      const id = stepper.dataset.med;
      const n = Math.max(0, (draft.medications?.[id] ?? 0) + delta);
      draft.medications = { ...draft.medications };
      if (n === 0) delete draft.medications[id];
      else draft.medications[id] = n;
      span.textContent = String(n);
    } else {
      const id = stepper.dataset.symptom;
      const n = Math.max(0, (draft.symptoms?.[id] ?? -1) + delta);
      draft.symptoms = { ...draft.symptoms, [id]: n };
      span.textContent = String(n);
    }
    return;
  }
  if (btn.dataset.trigger) {
    const id = btn.dataset.trigger;
    const set = new Set(draft.triggers ?? []);
    if (set.has(id)) set.delete(id);
    else set.add(id);
    draft.triggers = [...set];
    btn.setAttribute("aria-pressed", String(set.has(id)));
  }
});

function readInputs() {
  const measures = {};
  for (const input of $("entry").querySelectorAll("[data-measure]")) {
    const el = /** @type {HTMLInputElement} */ (input);
    // Keep what was typed — symptomkit says what's wrong with it.
    if (el.value.trim() !== "") measures[el.dataset.measure] = Number(el.value.replace(",", "."));
  }
  const note = /** @type {HTMLTextAreaElement} */ ($("note")).value;
  return { ...draft, day: selected, measures, note };
}

function showProblems(problems) {
  for (const f of $("entry").querySelectorAll(".field")) {
    f.classList.remove("invalid");
    f.querySelector(".err")?.remove();
  }
  for (const p of problems) {
    const field =
      $("entry").querySelector(`.field[data-path="${CSS.escape(p.path)}"]`) ??
      $("entry").querySelector(`.field[data-path="${CSS.escape(p.path.split(/[.[]/)[0])}"]`);
    if (!field) continue;
    field.classList.add("invalid");
    const div = document.createElement("div");
    div.className = "err";
    div.textContent = p.message;
    field.append(div);
  }
}

$("save").addEventListener("click", () => {
  const entry = readInputs();
  const problems = diary.check(entry);
  showProblems(problems);
  if (problems.length) {
    setStatus(`Not saved — ${problems.length} problem${problems.length > 1 ? "s" : ""}`, "bad");
    return;
  }
  log.set(entry);
  persist();
  setStatus(`Saved · ${diary.completeness(log.get(selected))}`, "ok");
  $("delete").disabled = false;
  renderCalendar();
  renderStats();
});
$("delete").addEventListener("click", () => {
  log.remove(selected);
  persist();
  renderAll();
  setStatus("Deleted — the day now counts as not filled in", "");
});
$("day").addEventListener("change", (e) => {
  const v = /** @type {HTMLInputElement} */ (e.target).value;
  if (v && compareDays(v, today) <= 0) select(v);
});
$("prev-day").addEventListener("click", () => select(addDays(selected, -1)));
$("next-day").addEventListener("click", () => compareDays(selected, today) < 0 && select(addDays(selected, 1)));
$("to-today").addEventListener("click", () => select(today));

function setStatus(text, cls) {
  $("status").textContent = text;
  $("status").className = `status ${cls}`;
}

// ---------------------------------------------------------------- calendar

function levelColour(level, levels) {
  const t = levels <= 1 ? 1 : (level - 1) / (levels - 1);
  const a = [253, 214, 146];
  const b = [192, 41, 43];
  return `rgb(${a.map((x, i) => Math.round(x + (b[i] - x) * t)).join(",")})`;
}

function renderCalendar() {
  const { first, last } = monthRange(calMonth);
  $("cal-title").textContent = new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" }).format(Date.UTC(+calMonth.slice(0, 4), +calMonth.slice(5) - 1, 1));
  $("cal-next").disabled = calMonth >= monthOf(today);
  const scale = diary.symptoms.find((s) => s.type === "scale");
  const levels = scale ? scale.scale[1] - scale.countsFrom + 1 : 1;
  const cells = ["M", "T", "W", "T", "F", "S", "S"].map((w) => `<span class="wd">${w}</span>`);
  for (let i = 1; i < weekdayOf(first); i++) cells.push("<span></span>");
  for (const day of eachDay(first, last)) {
    const n = Number(day.slice(8));
    const cls = [day === selected && "selected", day === today && "today"].filter(Boolean);
    if (compareDays(day, today) > 0) {
      cells.push(`<button type="button" class="future" disabled>${n}</button>`);
      continue;
    }
    const e = log.get(day);
    const s = diary.isSymptomDay(e);
    let style = "";
    if (!e) cls.push("missing");
    else if (s === null) cls.push("unknown");
    else if (!s) cls.push("none");
    else {
      cls.push("symptom");
      const v = scale ? e.symptoms?.[scale.id] : undefined;
      const level = v !== undefined && v >= scale.countsFrom ? v - scale.countsFrom + 1 : 1;
      style = ` style="background:${levelColour(level, levels)}"`;
    }
    cells.push(`<button type="button" class="${cls.join(" ")}" data-day="${day}"${style} aria-label="${day}">${n}</button>`);
  }
  $("cal").innerHTML = cells.join("");
}
$("cal").addEventListener("click", (e) => {
  const d = /** @type {HTMLElement} */ (e.target).closest("button")?.dataset.day;
  if (d) select(d);
});
$("cal-prev").addEventListener("click", () => {
  calMonth = addMonths(calMonth, -1);
  renderCalendar();
});
$("cal-next").addEventListener("click", () => {
  calMonth = addMonths(calMonth, 1);
  renderCalendar();
});

// ---------------------------------------------------------------- statistics

const num = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
const pct = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 0 });

function period() {
  const days = Number(/** @type {HTMLSelectElement} */ ($("period")).value);
  return { from: addDays(today, -(days - 1)), to: today };
}

function renderStats() {
  const { from, to } = period();
  const s = summarize(log, { from, to });
  $("period-label").textContent = `${from} – ${to}`;
  $("warn").innerHTML = s.enoughData
    ? ""
    : `<div class="warn">Only ${s.filled} of ${s.days} days are filled in — too few for reliable numbers. Try “Fill with 4 months of sample data”.</div>`;
  const free = s.streaks.longestSymptomFree;
  $("figures").innerHTML = [
    ["Days filled in", `${s.filled}<span class="s"> / ${s.days}</span>`, pct.format(s.coverage)],
    ["Days with symptoms", String(s.symptomDays.count), s.symptomDays.rate === null ? "–" : `${pct.format(s.symptomDays.rate)} of answered days`],
    ["Per 30 days", s.symptomDays.per30Days === null ? "–" : num.format(s.symptomDays.per30Days), "from answered days only"],
    ["Longest symptom-free", free ? String(free.length) : "–", free ? `${free.from} – ${free.to}` : ""],
  ]
    .map(([k, v, sub]) => `<div><span class="k">${k}</span><span class="v">${v}</span><span class="s">${esc(sub)}</span></div>`)
    .join("");

  // A 7-day rolling line, with gaps where too little was answered.
  const points = rolling(log, { from, to, window: 7, minDays: 4 });
  const W = 700, H = 170, L = 34, T = 10, B = 26;
  const x = (i) => L + ((W - L - 8) * i) / Math.max(1, points.length - 1);
  const y = (v) => T + (H - T - B) * (1 - v);
  let path = "";
  let pen = false;
  points.forEach((p, i) => {
    if (p.value === null) return (pen = false);
    path += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`;
    pen = true;
  });
  const grid = [0, 0.25, 0.5, 0.75, 1]
    .map((v) => `<line x1="${L}" x2="${W - 8}" y1="${y(v)}" y2="${y(v)}" stroke="#eef0f3"/><text x="${L - 6}" y="${y(v) + 4}" font-size="10" fill="#8a95a3" text-anchor="end">${pct.format(v)}</text>`)
    .join("");
  const ticks = points
    .map((p, i) => (p.day.endsWith("-01") ? `<text x="${x(i)}" y="${H - 8}" font-size="10" fill="#8a95a3" text-anchor="middle">${new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" }).format(Date.UTC(+p.day.slice(0, 4), +p.day.slice(5, 7) - 1, 1))}</text>` : ""))
    .join("");
  $("chart").innerHTML = `${grid}${ticks}<path d="${path}" fill="none" stroke="#d9534f" stroke-width="2.2" stroke-linejoin="round"/>`;

  const t = trend(log, { month: monthOf(today), to: today });
  const t2 = trend(log, { month: addMonths(monthOf(today), -1) });
  const describe = (r) =>
    r.direction === "unknown"
      ? `<span class="trend unknown">not enough data</span>`
      : `<span class="trend ${r.direction}">${r.direction}</span> (${num.format(r.current.per30Days)} vs ${num.format(r.baseline.per30Days)} symptom days per 30)`;
  $("trend").innerHTML = `Last month against the 3 before: ${describe(t2)}. This month so far: ${describe(t)}.`;

  // Triggers with their test.
  const rows = triggers(log, { from, to })
    .map((tr) => {
      const def = diary.triggers.find((d) => d.id === tr.id);
      const pattern = tr.enoughData && tr.pValue < 0.05 && tr.difference > 0;
      const bar = (v, cls = "") => (v === null ? "–" : `<span class="bar ${cls}" style="width:${Math.round(v * 60)}px"></span>${pct.format(v)}`);
      return `<tr><td>${esc(def?.label ?? tr.id)}</td><td>${bar(tr.rateWith)}</td><td>${bar(tr.rateWithout, "base")}</td><td>${tr.enoughData ? `p=${tr.pValue < 0.001 ? "<0.001" : tr.pValue.toFixed(3)}` : "few days"}</td><td><span class="pill ${pattern ? "yes" : "no"}">${pattern ? "pattern" : "no"}</span></td></tr>`;
    })
    .join("");
  $("triggers").innerHTML = `<thead><tr><th>Trigger</th><th>With</th><th>Without</th><th>Test</th><th></th></tr></thead><tbody>${rows}</tbody>`;

  const medRows = diary.medications
    .map((m) => {
      const r = s.medications[m.id];
      return `<tr><td>${esc(m.label ?? m.id)}</td><td>${m.kind}</td><td>${r.days}</td><td>${r.doses}</td></tr>`;
    })
    .join("");
  $("meds").innerHTML = `<thead><tr><th>Medicine</th><th>Kind</th><th>Days</th><th>Doses</th></tr></thead><tbody>${medRows}</tbody>`;
}
$("period").addEventListener("change", renderStats);

// ---------------------------------------------------------------- data

$("sample").addEventListener("click", () => {
  if (log.size && !confirm("Replace this diary with sample data?")) return;
  log = createLog(diary, sampleEntries(kind, today));
  persist();
  renderAll();
  $("data-note").textContent = `Added ${log.size} days of sample data (some days left out on purpose).`;
});
$("clear").addEventListener("click", () => {
  if (log.size && !confirm("Delete every day in this diary?")) return;
  log = createLog(diary);
  persist();
  renderAll();
  $("data-note").textContent = "Cleared.";
});

function download(name, text, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

$("export-fhir").addEventListener("click", () => {
  if (!log.size) return ($("data-note").textContent = "Nothing to export yet.");
  const bundle = toFhir(log, {
    labels: labelsOf(diary),
    codes:
      kind === "copd"
        ? {
            "peak-flow": { system: "http://loinc.org", code: "19935-6", display: "Peak expiratory flow", unit: "L/min" },
            spo2: { system: "http://loinc.org", code: "59408-5", display: "Oxygen saturation by pulse oximetry", unit: "%" },
          }
        : undefined,
  });
  download(`${kind}-diary.fhir.json`, JSON.stringify(bundle, null, 2), "application/fhir+json");
  $("data-note").textContent = `Exported ${bundle.entry.length} FHIR resources.`;
});
$("import-fhir").addEventListener("click", () => $("fhir-file").click());
$("fhir-file").addEventListener("change", async (e) => {
  const input = /** @type {HTMLInputElement} */ (e.target);
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  try {
    const { entries, problems, skipped } = fromFhir(diary, JSON.parse(await file.text()));
    for (const entry of entries) log.set(entry);
    persist();
    renderAll();
    $("data-note").textContent = `Imported ${entries.length} days${problems.length ? `, refused ${problems.length} (${problems[0].message})` : ""}${skipped ? `, skipped ${skipped} from other diaries` : ""}.`;
  } catch (err) {
    $("data-note").textContent = `Couldn't import: ${err instanceof DiaryError || err instanceof SyntaxError ? err.message : err}`;
  }
});

// ---------------------------------------------------------------- report

const names = new Intl.DisplayNames(["en"], { type: "language" });
$("locale").innerHTML = REPORT_LOCALES.map((l) => `<option value="${l}"${l === "en" ? " selected" : ""}>${esc(names.of(l) ?? l)}</option>`).join("");

$("open-report").addEventListener("click", () => {
  const { from, to } = period();
  const report = buildReport(log, { from, to });
  const html = renderReport(report, { locale: /** @type {HTMLSelectElement} */ ($("locale")).value, labels: labelsOf(diary) });
  /** @type {HTMLIFrameElement} */ ($("report-frame")).srcdoc = html;
  /** @type {HTMLDialogElement} */ ($("report-dialog")).showModal();
});
$("close-report").addEventListener("click", () => /** @type {HTMLDialogElement} */ ($("report-dialog")).close());
$("print-report").addEventListener("click", () => /** @type {HTMLIFrameElement} */ ($("report-frame")).contentWindow?.print());

// ---------------------------------------------------------------- go

function renderAll() {
  renderTabs();
  $("tz").textContent = `${timeZone} · day starts ${diary.dayStartsAt} · today is ${today}`;
  renderForm();
  renderCalendar();
  renderStats();
}
renderAll();
Object.assign(window, { demo: { get log() { return log; }, get diary() { return diary; } } });
