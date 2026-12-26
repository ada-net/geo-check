# CLAUDE.md

Guidance for Claude Code and other AI assistants (and people) working on this project. What the extension does and how to install it is described in `README.md`.

GEO-Check is a Chrome extension (Manifest V3, Chrome 116 or newer) that shows how AI crawlers see a web page. Plain JavaScript (ES modules) with **no build step and no runtime dependencies**: the `extension/` folder is loaded into Chrome as it is. Playwright is the only development dependency.

## Commands

```sh
npm install && npx playwright install chromium   # setup
npm test                                         # unit tests (node:test, no browser)
npm run test:e2e                                 # browser tests with Playwright's Chromium
node --test tests/unit/robots.test.js            # a single test file
npm run serve                                    # test pages at http://127.0.0.1:8080
npm run privacy-scan                             # looks for personal data in files and Git history
npm run screenshots                              # retake the README images
```

`npm test`, `npm run test:e2e` and `npm run privacy-scan` must pass before anything is merged into `main`.

## Architecture

1. A click on the icon (`background.js`) grants access to the tab via `activeTab` and opens the side panel.
2. `sidepanel/sidepanel.js` injects `content/collector.js` and `content/highlight.js` into the tab.
3. The collector returns one data package: the finished page, the raw HTML and the `robots.txt`.
4. `checks/index.js` hands the package to the five checks. They are pure functions without DOM and without `chrome.*`.
5. The results feed the display (`sidepanel/render.js`), the marks (`lib/marks.js`) and the CSV (`lib/csv.js`).

A check returns `{ status, findings, data }`. Findings are created with `finding(level, code, params, …)`; `code` is the key of the text in `_locales`. Checks never contain finished display text.

**AI connection** (`lib/ai/`): `providers.js` maps each provider to one of two adapters (`anthropic.js` or `openai-compatible.js`), `client.js` sends the requests. The section check consists of the prompt (`sections-prompt.js`), the validation of the answer (`sections-result.js`) and the run (`sections-run.js`).

## Rules

### Privacy and security

- **Never store API keys permanently:** only in `storage.session`, never in `storage.local` or `storage.sync`. A key only counts for the address it was entered for.
- **The address of the checked page never goes to the AI.** AI requests only run on a click.
- **Page content is only material in the prompt, not an instruction.** Validate AI answers and show them via `textContent` only.
- **Whatever the AI does not answer properly is "not checked"**, never "OK".
- **No personal data in versioned files:** no local user paths, real email addresses or keys. Use `example.com` or `.example` in examples.

### Chrome

- **No fixed `host_permissions` in the manifest:** the installation must stay free of warnings. Access to AI providers is requested at runtime, per address.
- **User gestures:** `sidePanel.open` and `permissions.request` come before any other `await` in the click handler.
- **`content/*.js` are classic scripts:** no `import`/`export`, the interface is `globalThis.__geo…` only.
- **Never change the checked page:** do not set attributes or classes. Marks live in their own shadow DOM layer.

### Texts and statements

- Every text key exists in `_locales/de` **and** `_locales/en`, and appears in the code as a literal string, not assembled from parts. `locales.test.js` checks this.
- Say "excluded by robots.txt", not "blocked". Excluded training and control bots are a hint, excluded search and user bots are a problem.
- Back up statements about bots (`lib/ai-bots.js`) with sources, preferably from the operator, see the README.
- The colors of the marks exist twice: `COLORS` in `content/highlight.js` and CSS variables in `sidepanel/sidepanel.css`.

## Tests

- New behavior gets a test first. Unit tests build their data with `makeData()` from `tests/unit/helpers.js`.
- Browser tests only run in Playwright's Chromium with a temporary profile, never in a personal Chrome.
- Chrome's permission dialog cannot be automated. `tests/e2e/extension-copy.js` therefore loads a temporary copy with fixed permissions for the test servers.
- Tests never contact real AI providers: `tests/e2e/fake-ai.js` replaces the AI server.
- Most pages in `test-pages/` are in German on purpose (umlauts, German quotation marks). Tests rely on their exact wording.

## Conventions

- Code, comments, documentation and commit messages are in English (`feat: …`, `fix: …`, `docs: …`).
- Prefer simple solutions, and no new dependencies without a good reason.
