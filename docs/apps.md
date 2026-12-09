# In your apps

One diary definition, shared by the phone app, the API and the website, so
all three agree on what's valid and compute the same numbers.

```
shared/diary.js     the definition, imported everywhere
app/                Expo: entries, the calendar, the report as PDF
api/                Node: stores entries, checks them again, makes FHIR
web/                Next.js: the doctor's view and the report
```

## The shared definition

```js
// shared/diary.js
import { defineDiary } from "symptomkit";

export const headache = defineDiary({
  id: "headache",
  version: 1, // bump it when you change the definition
  dayStartsAt: "04:00",
  symptoms: [{ id: "pain", type: "scale", scale: [0, 3] }, { id: "nausea", type: "yes-no" }],
  medications: [{ id: "triptan", kind: "acute", maxDoses: 3 }],
  triggers: ["sleep", "stress"],
});
```

## Expo

```js
// app/storage.js
import AsyncStorage from "@react-native-async-storage/async-storage";
import { getCalendars } from "expo-localization";
import { createLog } from "symptomkit";
import { headache } from "../shared/diary";

export async function loadLog() {
  const saved = await AsyncStorage.getItem("diary:headache");
  return saved ? createLog(headache, JSON.parse(saved)) : createLog(headache);
}

export async function saveLog(log) {
  await AsyncStorage.setItem("diary:headache", JSON.stringify(log));
}

export function todayEntryDay(now = new Date()) {
  const timeZone = getCalendars()[0]?.timeZone;
  return timeZone
    ? headache.dayFor(now, { timeZone })
    : headache.dayFor(now, { offsetMinutes: -now.getTimezoneOffset() });
}
```

## A Node API: routes and controllers

The route file only maps URLs; the controller holds the logic. The server
checks every entry again, because a client can't be trusted to.

```js
// api/routes/entries.js
import { Router } from "express";
import * as entries from "../controllers/entries.js";

const router = Router();
router.put("/diaries/:diaryId/entries/:day", entries.save);
router.get("/diaries/:diaryId/summary", entries.summary);
router.get("/diaries/:diaryId/fhir", entries.fhir);
export default router;
```

```js
// api/controllers/entries.js
import { createLog, summarize, toFhir, isDay } from "symptomkit";
import { headache } from "../../shared/diary.js";
import { Entry } from "../models/entry.js"; // your database model

export async function save(req, res) {
  const { day } = req.params;
  if (!isDay(day)) return res.status(400).json({ problems: [{ path: "day", code: "BAD_DAY" }] });
  const problems = headache.check({ ...req.body, day });
  if (problems.length) return res.status(422).json({ problems });
  const entry = headache.entry({ ...req.body, day });
  await Entry.updateOne({ userId: req.user.id, diaryId: headache.id, day }, { $set: { entry } }, { upsert: true });
  res.json({ entry });
}

async function userLog(userId) {
  const rows = await Entry.find({ userId, diaryId: headache.id }).lean();
  return createLog(headache, rows.map((r) => r.entry));
}

export async function summary(req, res) {
  const { from, to } = req.query;
  const log = await userLog(req.user.id);
  res.json(summarize(log, { from, to }));
}

export async function fhir(req, res) {
  const log = await userLog(req.user.id);
  res.type("application/fhir+json").json(toFhir(log, { subject: { reference: `Patient/${req.user.id}` } }));
}
```

`summarize` throws a `DiaryError` for a bad period. Turn that into a 400 in
your error handler, and use `error.problems` for the details.

## Next.js

```js
// web/app/report/[userId]/route.js
import { buildReport, renderReport } from "symptomkit";
import { loadUserLog } from "@/lib/diary"; // reads entries like the API does

export async function GET(request, { params }) {
  const { userId } = await params;
  const url = new URL(request.url);
  const log = await loadUserLog(userId);
  const report = buildReport(log, { from: url.searchParams.get("from"), to: url.searchParams.get("to") });
  const html = renderReport(report, { locale: url.searchParams.get("locale") ?? "en" });
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
}
```

## Changing the definition later

Add symptoms, medicines or triggers freely, and bump `version`. Older logs
still load, since a symptom they don't mention is simply unanswered. A log
written with a *newer* version than the app knows is refused, so an old app
version can't drop data it doesn't understand. Removing or renaming an id is
a breaking change for stored entries: migrate them yourself before loading.
