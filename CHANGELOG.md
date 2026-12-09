# Changelog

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
