# Days and time zones

A diary is a list of *days*, but people write in *moments*. symptomkit keeps
the two apart.

## Days are strings

A day is `"YYYY-MM-DD"`. It sorts as text, goes into JSON and databases
unchanged, and means the same everywhere. All day arithmetic is exact
calendar maths, never "add 24 hours", so a clock change can't move a day.

```js
// days.js
import { addDays, daysBetween, eachDay, monthRange, weekdayOf } from "symptomkit";

addDays("2024-02-28", 1); // "2024-02-29"
addDays("2026-03-28", 1); // "2026-03-29" — the night the clocks change is still one day
daysBetween("2026-12-01", "2026-12-31"); // 30
monthRange("2026-02"); // { first: "2026-02-01", last: "2026-02-28", days: 28 }
weekdayOf("2026-12-09"); // 3 — Wednesday (Monday is 1)
```

## Which day does a moment belong to?

```js
// which-day.js
import { dayOf } from "symptomkit";

dayOf("2026-12-10T00:30:00Z", { timeZone: "Europe/Oslo", dayStartsAt: "04:00" }); // "2026-12-09"
```

Three things decide it:

1. **The moment.** A `Date`, milliseconds, or an ISO string *with* its zone
   (`…Z` or `…+01:00`). A string without a zone means different things on
   different machines, so it's refused.
2. **The clock where it was written:** `timeZone` (an IANA name such as
   `"Europe/Oslo"`), or `offsetMinutes` (a fixed offset such as `60`).
3. **When the diary's day starts:** `dayStartsAt`. A migraine that starts in
   the evening and is noted at 01:30 belongs to the evening. Most headache
   diaries use 04:00; most others keep midnight.

Use the clock where the entry was *written*. A patient who flies from Oslo
to New York and writes at 22:00 there is writing about that New York evening,
even though it's already the next morning at home.

## Getting the clock on each platform

| Where | Time zone | Offset (fallback) |
|---|---|---|
| Browser, Node | `Intl.DateTimeFormat().resolvedOptions().timeZone` | `-new Date().getTimezoneOffset()` |
| Expo | `getCalendars()[0].timeZone` from `expo-localization` | `-new Date().getTimezoneOffset()` |

Some JavaScript engines have no time-zone database (older Hermes builds, for
example). There, `timeZone` throws an error that says so, and `offsetMinutes`
works. The offset is right for the moment it was taken, which is all a diary
entry needs.

## Storing days

Store the day string with each entry, not the moment. Two patients in
different countries both have a `"2026-12-09"`, and statistics compare days,
not instants. Keep the moment too if you like (`recordedAt`), but in your own
data: an entry in symptomkit is a day.
