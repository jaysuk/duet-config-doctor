# Config Doctor

A Duet Web Control 3.7 plugin that checks a RepRapFirmware machine's configuration files for mistakes and
compares them with what the running machine reports. It works the same on a standalone Duet and in SBC mode.

It is read-only. It never edits a configuration file and never sends G-code. The one file it writes is its
own ignore list, `0:/sys/ConfigDoctor/ignore.json`, and only when you ask.

It has been tested against sample files and a simulated DWC, not on real hardware.

## Install

Download `ConfigDoctor-<version>.zip` from the releases page, then in DWC open Settings, Plugins, upload the
ZIP and start the plugin.

## Use

Open Config Doctor from the menu and press **Scan**.

- **Findings** lists problems by severity and file, with the offending line, the rule and why it matters.
  The checks come from [dwc-gcode-core](https://www.npmjs.com/package/dwc-gcode-core).
- **Config vs running machine** compares values set by `config.g` (and the files it always runs, including
  `config-override.g` when `M501` loads it) with the object model: axes, extruder count, steps/mm,
  microstepping, motor current, speed, acceleration, axis limits, endstops, probe type, sensors, heaters,
  fans and tools. A difference is not necessarily a fault; a macro or the console may have changed the value.
- **Ignore** hides one finding, or every finding of a rule. The **Ignored** tab restores them.
- **Copy** or **Download** the report as Markdown.

A dashboard widget shows the last scan's counts.

Like the other plugins of this family, it asks GitHub whether a newer release exists. You can turn that off on the
About tab.

### Passwords

Anything following `M551`, `M586`, `M587`, `M588`, `M589`, `M552 ... P"name"`, password-like variables and
password comments is masked on screen and in the report. Masking works from patterns, so read a report before
posting it: a secret kept somewhere unusual could be missed.

## Limits

- Reads the system, macros, filaments and menu folders. Files over 256 KB, more than 600 files, more than
  150 folders or folders nested more than 5 deep are not read, and are listed as not read.
- When anything was not read, findings about missing files and undefined things are marked as possibly wrong.
- A clean result means the checks found nothing. It does not mean the machine is safe or set up correctly.
- The comparison leaves out values set by expressions or conditions, limits on delta, SCARA and polar
  kinematics, and distances in files that use inches.
- Pin names cannot be checked for STM32 boards.
- An ignored finding is remembered by rule, file and line text, so identical lines in one file are ignored
  together. Two network commands in one file look identical once masked.

## Requirements

Duet Web Control 3.7.

## Development

```
npm install
npm test
DWC_DIR=/path/to/DuetWebControl npm run typecheck
DWC_DIR=/path/to/DuetWebControl npm run verify-build
```

Licensed under GPL-3.0-or-later.
