# Config Doctor — notes for Claude

A DWC 3.7 plugin (id `ConfigDoctor`) that checks a RepRapFirmware machine's configuration files and
compares them with the object model. **It is read-only:** no G-code is ever sent, and the only file it
writes is `0:/sys/ConfigDoctor/ignore.json`, after a confirm dialog. Keep it that way.

## Layout
- `src/model/` — pure logic, unit tested. `scan.ts` (reading the card), `analyze.ts` (runs
  `dwc-gcode-core` and removes its false reports), `boot.ts` + `configState.ts` + `compare.ts` (live
  comparison), `globals.ts` (whether each global exists yet, following calls between files), `redact.ts`, `ignore.ts` + `ignoreStore.ts`, `report.ts`.
- `src/components/` — the page, panels and widget. `src/i18n/en.json` — every visible string.
- `src/__tests__/fixtures.ts` — sample cards; `test/` — mount tests.

## Rules
- Do not write a parser or duplicate a check: use `dwc-gcode-core`.
- A false alarm is worse than a missed finding. In the comparison, anything not certain is
  "not comparable" with a reason. Check a new field's object-model path and unit in RRF source.
- Anything from a config file that is shown, stored or exported goes through `redact.ts`.
- Each filter in `analyze.ts` `isFalseReport` and `START_UP_ONLY` works around whole-card behaviour of
  `dwc-gcode-core`; remove one only when the library handles it.
- `globals.ts` only reports a use when no way of running the file has the global for certain; anything unseen
  (computed names, unread files, M703) counts as "may have created it". Following one file is the library's
  `traceVariables`, not this plugin's.
- A new core rule needs `why.<id with _ for />` in `en.json` (a test enforces it).
- Machine requests are strictly one at a time and only after a button press.

## Commands
`npm test`, `DWC_DIR=../DuetWebControl npm run typecheck`, `DWC_DIR=../DuetWebControl npm run verify-build`.
