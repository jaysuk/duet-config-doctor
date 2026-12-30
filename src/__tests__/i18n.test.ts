import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { RULES } from "dwc-gcode-core";
import { describe, expect, it } from "vitest";

import { BOARD_TXT_RULE } from "../model/analyze";
import { GLOBAL_MAY_NOT_EXIST_RULE, GLOBAL_TOO_EARLY_RULE } from "../model/globals";
import en from "../i18n/en.json";

const lookup = (key: string): unknown => key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], en);

function sources(dir: string): Array<string> {
	return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
		e.isDirectory() ? (e.name === "__tests__" ? [] : sources(join(dir, e.name))) : /\.(ts|vue)$/.test(e.name) ? [join(dir, e.name)] : []);
}

describe("i18n", () => {
	// updateCheck.ts has its own helper that adds the `updates.` prefix.
	const code = sources("src").map((f) => {
		const text = readFileSync(f, "utf8");
		return f.endsWith("updateCheck.ts") ? text.replace(/(?<![\w.$])t\("/g, "t(\"updates.") : text;
	}).join("\n");

	it("has every literal key", () => {
		const keys = [
			...[...code.matchAll(/(?<![\w.$])\$?t\("([\w.-]+)"/g)].map((m) => m[1]),
			...[...code.matchAll(/plugins\.configDoctor\.([\w.]+)/g)].map((m) => m[1]).filter((k) => !k.endsWith(".")),
		];
		expect(keys.length).toBeGreaterThan(50);
		expect(keys.filter((k) => lookup(k) === undefined)).toEqual([]);
	});

	it("explains every rule", () => {
		const ids = [...RULES.map((r) => r.id), BOARD_TXT_RULE, GLOBAL_MAY_NOT_EXIST_RULE, GLOBAL_TOO_EARLY_RULE];
		expect(ids.filter((id) => typeof lookup(`why.${id.replace("/", "_")}`) !== "string")).toEqual([]);
		expect([...new Set(RULES.map((r) => r.category))].filter((c) => !lookup(`category.${c}`))).toEqual([]);
	});

	it("has the keys that are built at run time", () => {
		const built: Record<string, Array<string>> = {
			severity: ["error", "warning", "info", "hint"],
			severityOne: ["error", "warning", "info", "hint"],
			"comparison.why": ["expression", "conditional", "opaque", "microstepping", "noAxis", "noExtruder", "notReported", "kinematics", "inches"],
			"comparison.field": ["axes", "extruderCount", "visibleAxes", "steps", "microstepping", "current", "speed", "acceleration", "min", "max", "heater", "fan", "sensor", "tool", "bedHeaters", "chamberHeaters", "probe", "endstop"],
			comparison: ["match", "differs", "skipped", "item", "configured", "reported", "result", "source"],
			"skipped.reason": ["tooLarge", "failed", "folderFailed", "depth", "fileLimit", "folderLimit", "cancelled"],
		};
		for (const [prefix, names] of Object.entries(built)) {
			expect(names.filter((n) => typeof lookup(`${prefix}.${n}`) !== "string"), prefix).toEqual([]);
		}
	});

	it("has no characters vue-i18n treats as syntax", () => {
		expect(JSON.stringify(en)).not.toMatch(/[@|]/);
	});
});
