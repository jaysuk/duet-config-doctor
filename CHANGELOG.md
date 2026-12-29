# Changelog

Release notes for each version. The GitHub Release body for a version is taken from its section here.

## [1.0.0] - 2026-12-29

First release. **Config Doctor** checks your RepRapFirmware configuration files for mistakes and compares them with what the running machine reports. For DWC 3.7, standalone and SBC.

### ✨ New

- **Findings:** problems by severity and file, with the line, the rule and why it matters.
- **Config vs running machine:** shows where the values set at start-up differ from what the machine reports now.
- **Ignore list:** hide a rule or a single finding you have decided is fine.
- **Report:** export the results, with passwords and network details removed.

It never edits a configuration file and never sends G-code.
