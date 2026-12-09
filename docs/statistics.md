# Honest statistics

A diary's numbers end up in front of a doctor, so they must not flatter.
symptomkit follows a few rules.

## Gaps are not good days

A day nobody filled in is *unknown*. It never counts as symptom-free.
`isSymptomDay(entry)` returns `true`, `false`, or `null` when no symptom was
answered.

```js
// summary.js
const s = summarize(log, { from: "2026-11-01", to: "2026-11-30" });
s.filled;                // days with an entry
s.answered;              // days where at least one symptom was answered
s.symptomDays.count;     // days with symptoms
s.symptomDays.per30Days; // scaled from the answered days only
```

**Per 30 days** is the number doctors think in ("headache days a month").
It's scaled from the days that were answered, so a month with gaps is neither
flattered nor punished.

## Say when there isn't enough

`enoughData` is `false` unless at least 70 % of the days are filled in
(`minCoverage`) and 7 are answered (`minDays`). `warnings` explains why:
`LOW_COVERAGE`, `FEW_DAYS`, `PARTIAL_ENTRIES`. When it's false, show the gap
rather than the numbers. The doctor report prints a warning at the top.

## What counts as a symptom day

Each scale symptom has `countsFrom`: the lowest score that counts. It's one
above the minimum by default. On a COPD 0–4 scale where 1 means "a little",
use `countsFrom: 2`. Yes-no symptoms count when yes, and counts when above
zero.

## Streaks stop at gaps

The longest symptom-free run ends at a day that wasn't answered, because
nobody knows what happened that day. A week with a gap in the middle is two
shorter streaks.

## Trends compare like with like

```js
// trend.js
trend(log, { month: "2026-11" });                  // November against August–October
trend(log, { month: "2026-12", to: "2026-12-09" }); // December so far
```

The comparison uses symptom days per 30 days, so months of different
lengths compare fairly. A change smaller than `tolerance` (2 days per 30) is
`"same"`. With too little data on either side it's `"unknown"`, never a
guess. For the month you're in, pass `to: today`; otherwise the days still to
come count as not filled in.

## Triggers: a pattern, not a cause

```js
// triggers.js
for (const t of triggers(log, { from, to, lag: 1 })) {
  t.rateWith;    // share of symptom days after days with the trigger
  t.rateWithout; // … and after days without it
  t.pValue;      // Fisher's exact test
  t.enoughData;  // at least 5 answered days on each side
}
```

**Same day or next day.** `lag: 1` compares a trigger with the next day's
symptoms: wine in the evening, headache the morning after.

**Is it chance?** With a dozen days, big-looking differences happen by luck.
In testing, a trigger with *no* effect showed 45 % against 21 %. Fisher's
exact test put that at p = 0.13, quite possibly chance. The doctor report
only shows triggers with enough days, *more* symptoms, and p below 0.05.

**Many triggers, more luck.** Test twenty triggers and one will pass p < 0.05
by chance now and then. Present patterns as something to discuss with a
doctor, never as a finding.

## Medication limits are yours

`medicationLimit: { kinds: ["acute"], days: 10, per: 30 }` reports whether
acute medication days, scaled to 30, reach 10. symptomkit sets no medical
thresholds of its own: which limit applies, and what the app does about it,
is a clinical decision for you and your advisers.
