# Rodney Console

Operating console rebuilt December 2026 (index.html): home with Langham Hall first, then Mullway, JumbiTech, TRJ Farms and Supply Relay; one inbox with suggested area tags and one click filing; Claude threads tracker; Money view over Brandon's ledger (transactions). New tables are prefixed op_ (migration 007, owner only RLS). The previous GTD console is kept at legacy.html. Brandon's app (tasks/) is unchanged.

Tests: `node tests/console-tests.js` (new console) and `node tests/run-tests.js` (legacy and tasks app). Bump APP_BUILD in index.html and CACHE in sw.js together on every deploy.

---

# GTD Command Centre (legacy)

Personal productivity platform built on the Getting Things Done method.

**Capture. Clarify. Organise. Reflect. Engage.**

## Phase 1 (current)
- Full GTD web app as an installable PWA (works offline, Add to Home Screen on Android)
- Desktop: connects directly to a local `tasks.json` via the File System Access API
- Mobile/other browsers: browser-side storage with export/import backup

## Planned modules
- **Phase 2** — user accounts (Supabase), cloud sync, delegation to other users with a lightweight recipient Tasks app
- **Phase 3** — money ledger per person: floats given, spends recorded with receipt photos, running balance (including negative balances)

## Structure
Single self-contained `index.html` — no frameworks, no build step, no external dependencies.

Deployed via GitHub Pages from the `main` branch.

## Tests
```
npm install jsdom
node tests/run-tests.js
```
Covers: script syntax, esc/XSS, Tasks app task rendering (incl. attachments), CloudService refresh-on-401, and the person-view task add/edit modal end to end with mocked fetch. Extend `tests/run-tests.js` when adding features.
