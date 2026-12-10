// scripts/build-site.js
//
// Builds the documentation site into site/: README.md as the front page,
// the guides in docs/, and the live demo (examples/demo plus src/, which it
// imports) — all static, so GitHub Pages can serve it.
//   npm run site   (then open site/index.html through any static server)

import { readFile, writeFile, mkdir, rm, cp, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { Marked } from "marked";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "site");
const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
const repoUrl = String(pkg.repository?.url ?? "").replace(/^git\+/, "").replace(/\.git$/, "");

/** The pages, in menu order. */
const pages = [
  { file: "README.md", out: "index.html", title: "Overview" },
  { file: "docs/getting-started.md", out: "getting-started.html", title: "Getting started" },
  { file: "docs/days.md", out: "days.html", title: "Days and time zones" },
  { file: "docs/statistics.md", out: "statistics.html", title: "Honest statistics" },
  { file: "docs/medication-overuse.md", out: "medication-overuse.html", title: "Medication overuse" },
  { file: "docs/report.md", out: "report.html", title: "The doctor report" },
  { file: "docs/fhir.md", out: "fhir.html", title: "FHIR" },
  { file: "docs/apps.md", out: "apps.html", title: "In your apps" },
];
/** Links to files that don't exist; the build fails if there are any. */
const missing = [];
/** Folders copied as they are, so the demo's relative imports keep working. */
const copied = ["examples/demo", "src"];

const slug = (/** @type {string} */ text) =>
  text.toLowerCase().replace(/<[^>]+>/g, "").replace(/[`'"]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const escapeHtml = (/** @type {string} */ s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Links in Markdown point at files in the repository. On the site they go
 * to the matching page, to a copied folder, or to the file on GitHub.
 * @param {string} href @param {string} fromFile repository path of the page
 */
function rewriteHref(href, fromFile) {
  if (/^[a-z]+:/i.test(href) || href.startsWith("#")) return href;
  const [rel, hash] = href.split("#");
  const target = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), rel));
  const page = pages.find((p) => p.file === target);
  const anchor = hash ? `#${hash}` : "";
  if (page) return page.out + anchor;
  if (copied.some((dir) => target === dir || target.startsWith(`${dir}/`))) return target + (rel.endsWith("/") ? "/" : "") + anchor;
  if (!existsSync(path.join(root, target))) missing.push(`${fromFile}: ${href}`);
  return repoUrl ? `${repoUrl}/blob/main/${target}${anchor}` : href;
}

function render(/** @type {string} */ markdown, /** @type {string} */ fromFile) {
  /** @type {{ text: string, id: string }[]} */
  const toc = [];
  const marked = new Marked({
    gfm: true,
    renderer: {
      heading({ tokens, depth }) {
        const text = this.parser.parseInline(tokens);
        const id = slug(text);
        if (depth === 2) toc.push({ text, id });
        return `<h${depth} id="${id}"><a class="anchor" href="#${id}">#</a>${text}</h${depth}>\n`;
      },
      link({ href, title, tokens }) {
        const text = this.parser.parseInline(tokens);
        return `<a href="${escapeHtml(rewriteHref(href, fromFile))}"${title ? ` title="${escapeHtml(title)}"` : ""}>${text}</a>`;
      },
    },
  });
  return { html: marked.parse(markdown), toc };
}

const css = `
:root { --bg: #fbfcfd; --panel: #f1f4f8; --line: #e1e6ec; --text: #1d2733; --dim: #5f6b7a; --accent: #2563eb; --code: #f4f6f9; }
* { box-sizing: border-box; }
html { scroll-padding-top: 20px; }
body { margin: 0; background: var(--bg); color: var(--text); font: 16px/1.65 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
.layout { display: grid; grid-template-columns: 250px minmax(0, 1fr); max-width: 1180px; margin: 0 auto; }
nav { position: sticky; top: 0; align-self: start; height: 100vh; overflow: auto; padding: 28px 20px; border-right: 1px solid var(--line); }
nav .brand { font-weight: 700; font-size: 20px; color: var(--text); text-decoration: none; display: block; }
nav .version { color: var(--dim); font-size: 13px; margin: 2px 0 22px; }
nav a.page { display: block; padding: 5px 10px; margin: 1px 0; border-radius: 6px; color: var(--dim); text-decoration: none; font-size: 15px; }
nav a.page:hover { color: var(--text); background: var(--panel); }
nav a.page.current { color: var(--text); background: var(--panel); font-weight: 600; }
nav a.demo { display: block; margin: 18px 0 0; padding: 8px 12px; border-radius: 8px; background: var(--accent); color: #fff; text-decoration: none; font-weight: 600; text-align: center; }
nav .toc { margin: 4px 0 8px 10px; border-left: 1px solid var(--line); }
nav .toc a { display: block; padding: 2px 10px; color: var(--dim); font-size: 13px; text-decoration: none; }
nav .toc a:hover { color: var(--text); }
nav .install { margin-top: 14px; font-family: ui-monospace, Menlo, monospace; font-size: 12px; background: var(--code); border: 1px solid var(--line); padding: 8px 10px; border-radius: 6px; }
main { padding: 28px 48px 80px; min-width: 0; }
h1 { font-size: 34px; line-height: 1.2; margin: 0 0 18px; }
h2 { font-size: 23px; margin: 44px 0 12px; padding-top: 8px; border-top: 1px solid var(--line); }
h3 { font-size: 18px; margin: 28px 0 8px; }
.anchor { margin-left: -1em; padding-right: .3em; color: var(--line); text-decoration: none; visibility: hidden; }
h1:hover .anchor, h2:hover .anchor, h3:hover .anchor { visibility: visible; }
a { color: var(--accent); }
code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .88em; background: var(--code); padding: .1em .35em; border-radius: 4px; }
pre { background: #1d2733; border-radius: 8px; padding: 14px 16px; overflow: auto; line-height: 1.5; }
pre code { background: none; padding: 0; font-size: 13.5px; color: #e6edf3; }
table { border-collapse: collapse; width: 100%; margin: 14px 0; font-size: 14.5px; display: block; overflow-x: auto; }
th, td { border: 1px solid var(--line); padding: 7px 10px; text-align: left; vertical-align: top; }
th { background: var(--panel); }
thead:has(th:empty) { display: none; }
blockquote { margin: 16px 0; padding: 10px 16px; border-left: 3px solid #f0b429; background: #fff8e6; border-radius: 0 8px 8px 0; }
blockquote p { margin: 4px 0; }
.next { display: flex; justify-content: space-between; gap: 12px; margin-top: 56px; padding-top: 20px; border-top: 1px solid var(--line); }
.next a { text-decoration: none; padding: 10px 14px; border: 1px solid var(--line); border-radius: 8px; }
.next small { display: block; color: var(--dim); }
@media (max-width: 820px) {
  .layout { grid-template-columns: 1fr; }
  nav { position: static; height: auto; border-right: none; border-bottom: 1px solid var(--line); }
  nav .toc { display: none; }
  main { padding: 24px 18px 60px; }
}`;

function layout(page, body, toc, index) {
  const links = pages
    .map((p) => {
      const current = p === page;
      const sub = current && toc.length ? `<div class="toc">${toc.map((t) => `<a href="#${t.id}">${t.text}</a>`).join("")}</div>` : "";
      return `<a class="page${current ? " current" : ""}" href="${p.out}">${p.title}</a>${sub}`;
    })
    .join("\n");
  const prev = pages[index - 1];
  const next = pages[index + 1];
  const pager = `<div class="next">${prev ? `<a href="${prev.out}"><small>Previous</small>${prev.title}</a>` : "<span></span>"}${next ? `<a href="${next.out}" style="text-align:right"><small>Next</small>${next.title}</a>` : ""}</div>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${page.out === "index.html" ? "symptomkit — the hard parts of a symptom diary app" : `${page.title} — symptomkit`}</title>
<meta name="description" content="${escapeHtml(pkg.description)}" />
<style>${css}</style>
</head>
<body>
<div class="layout">
<nav>
<a class="brand" href="index.html">symptomkit</a>
<div class="version">v${pkg.version}</div>
${links}
<a class="demo" href="examples/demo/">Try the live demo →</a>
<div class="install">npm i symptomkit</div>
</nav>
<main>
${body}
${pager}
</main>
</div>
</body>
</html>
`;
}

/** Copy a folder, leaving out what the site doesn't need. */
async function copyFolder(/** @type {string} */ rel) {
  const from = path.join(root, rel);
  await cp(from, path.join(out, rel), {
    recursive: true,
    filter: (src) => !src.endsWith("serve.js") && !src.includes(`${path.sep}node_modules`),
  });
}

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
for (const [i, page] of pages.entries()) {
  const md = await readFile(path.join(root, page.file), "utf8");
  const { html, toc } = render(md, page.file);
  await writeFile(path.join(out, page.out), layout(page, html, toc, i));
}
if (missing.length) {
  console.error(`Links to files that don't exist:\n  ${missing.join("\n  ")}`);
  process.exit(1);
}
for (const rel of copied) await copyFolder(rel);
await writeFile(path.join(out, ".nojekyll"), "");
const count = (await readdir(out, { recursive: true })).length;
console.log(`Built ${pages.length} pages and the live demo into site/ (${count} files)`);
