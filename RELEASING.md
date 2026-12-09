# Releasing symptomkit

## Before the first publish

1. **Check with KKB Medic.** symptomkit was written from scratch as a
   general library, but it's in the same area as the diaries built for them.
   Get their OK before publishing.
2. **Put the repository on GitHub** as `janegil-staff/symptomkit` (or change
   `repository`, `homepage` and `bugs` in package.json, and the demo links in
   README.md).
3. **Turn on GitHub Pages:** Settings → Pages → Source: *GitHub Actions*. The
   next push to `main` publishes the guides and the live demo at
   https://janegil-staff.github.io/symptomkit/.
4. **For releases from GitHub:** make an npm access token (npmjs.com → Access
   Tokens → *Automation*) and add it under Settings → Secrets and variables →
   Actions as `NPM_TOKEN`. (Or publish by hand, below.)

## Every release

```bash
npm test
npm run site                   # the site builds, with no missing links
npm publish --dry-run          # check what goes into the package
# Move the "unreleased" heading in CHANGELOG.md to the new version, then:
npm version 1.0.1              # or minor / major; makes a commit and a tag
git push --follow-tags         # the Release workflow publishes to npm
```

## Publishing by hand

```bash
npm login
npm publish --access public    # runs the tests and builds the types first
```

## Versions

- **Patch** (1.0.x): bug fixes.
- **Minor** (1.x.0): new features that don't break existing code.
- **Major** (x.0.0): anything that breaks existing code or stored data —
  including a change that makes the same entries give different statistics.
