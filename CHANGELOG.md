# Changelog

Release notes for each version. The GitHub Release body for a version is taken from its section here.

## [1.1.2] - 2027-01-01

A maintenance release: nothing changes in how Config Doctor works.

### 🔧 Internal

- More tests for the filters that remove false "used but never defined" reports: probe 0, the X, Y and Z axes, negative numbers meaning "none", and filament folders.

## [1.1.1] - 2026-12-31

### 🐛 Fixed

- A global created under a condition, such as `if #sensors.filamentMonitors > 0`, was reported as possibly missing where it is used under that same condition.
- A missing file was reported although nothing can call it yet: the call waits for another file that isn't there either, such as `global on = fileexists(...)` in one macro and `if global.on` in another.

## [1.1.0] - 2026-12-30

Config Doctor now follows variables through your files, so it knows when a global has been checked with `exists()`, where it is created, and in what order.

### ✨ New

- **Globals at start-up:** follows `config.g` and the files it runs, and reports a global used before it is created.
- **Globals that may not exist yet:** warns when a file uses a global that only another macro creates, or that start-up creates only under a condition. A file run by a macro that creates the global first is fine, and so is anything `daemon.g` creates.
- **Local variables:** reports a `var` that is not declared, is used too early, is out of scope, is declared twice, or belongs to the file that called the macro.
- **`set`** on a global that no file creates is reported.

### 🐛 Fixed

- A global checked with `exists()` was reported as never defined, both in the check itself and where the check protects it.

## [1.0.0] - 2026-12-29

First release. **Config Doctor** checks your RepRapFirmware configuration files for mistakes and compares them with what the running machine reports. For DWC 3.7, standalone and SBC.

### ✨ New

- **Findings:** problems by severity and file, with the line, the rule and why it matters.
- **Config vs running machine:** shows where the values set at start-up differ from what the machine reports now.
- **Ignore list:** hide a rule or a single finding you have decided is fine.
- **Report:** export the results, with passwords and network details removed.

It never edits a configuration file and never sends G-code.
