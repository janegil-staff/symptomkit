// scripts/check-site.js
//
// Builds the docs site, serves it the way GitHub Pages will (under
// /symptomkit/), and checks it in a real browser: every link between the
// pages works, and the live demo loads, fills with sample data and opens the
// doctor report without errors. Used by CI.
//   npm i --no-save playwright && npx playwright install chromium
//   node scripts/check-site.js

import http from "node:http";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { chromium } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const site = path.join(root, "site");
execFileSync(process.execPath, [path.join(root, "scripts/build-site.js")], { stdio: "inherit" });

const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8" };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  if (!url.pathname.startsWith("/symptomkit/")) return res.writeHead(404).end();
  let file = path.join(site, decodeURIComponent(url.pathname.slice("/symptomkit/".length)));
  if (!file.startsWith(site)) return res.writeHead(404).end();
  if (url.pathname.endsWith("/")) file = path.join(file, "index.html");
  try {
    res.writeHead(200, { "content-type": types[path.extname(file)] ?? "application/octet-stream" }).end(await readFile(file));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, r));
const base = `http://localhost:${/** @type {any} */ (server.address()).port}/symptomkit/`;

const problems = [];
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const page = await browser.newPage();
  for (const name of ["index", "getting-started", "days", "statistics", "medication-overuse", "report", "fhir", "apps"]) {
    await page.goto(`${base}${name}.html`);
    const links = await page.$$eval("a[href]", (els) => els.map((e) => /** @type {HTMLAnchorElement} */ (e).href));
    for (const href of links) {
      if (!href.startsWith(base)) continue;
      const [url, hash] = href.split("#");
      const res = await page.request.get(url);
      if (res.status() !== 200) problems.push(`${name}.html → ${href}: ${res.status()}`);
      else if (hash) {
        const html = await res.text();
        if (!html.includes(`id="${hash}"`)) problems.push(`${name}.html → ${href}: no such anchor`);
      }
    }
  }

  const demo = await browser.newPage();
  demo.on("pageerror", (e) => problems.push(`demo: ${e.message}`));
  demo.on("console", (m) => m.type() === "error" && problems.push(`demo console: ${m.text()}`));
  demo.on("dialog", (d) => d.accept());
  await demo.goto(`${base}examples/demo/`);
  await demo.waitForSelector("#entry .field");
  for (const kind of ["headache", "copd", "endometriosis"]) {
    await demo.click(`[data-kind="${kind}"]`);
    await demo.click("#sample");
    const figures = await demo.textContent("#figures");
    if (!figures?.includes("Days with symptoms")) problems.push(`demo ${kind}: no summary`);
    const patterns = await demo.$$eval("#triggers .pill.yes", (els) => els.length);
    if (patterns < 1) problems.push(`demo ${kind}: no trigger pattern found in the sample data`);
  }
  // the headache diary's medicines have ATC codes, so its report shows medication days against the ICHD-3 limits
  await demo.click('[data-kind="headache"]');
  await demo.click("#sample");
  await demo.click("#open-report");
  await demo.frameLocator("#report-frame").locator("footer").waitFor();
  const reportText = (await demo.frameLocator("#report-frame").locator("body").textContent()) ?? "";
  if (!reportText.includes("ICHD-3 8.2.2")) problems.push("demo: the headache report has no medication-days table");
  await demo.click("#close-report");
  await demo.click('[data-kind="endometriosis"]');
  await demo.click("#sample");
  await demo.selectOption("#locale", "ar");
  await demo.click("#open-report");
  const dir = await demo.frameLocator("#report-frame").locator("html").getAttribute("dir");
  if (dir !== "rtl") problems.push(`demo: the Arabic report isn't right to left (${dir})`);
} finally {
  await browser.close();
  server.close();
}

if (problems.length) {
  console.error(`✗ ${problems.length} problem${problems.length > 1 ? "s" : ""}:\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log("✓ Every link works, and the demo runs from the static site.");
