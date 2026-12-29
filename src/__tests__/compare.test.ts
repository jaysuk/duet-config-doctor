import { describe, expect, it } from "vitest";

import { bootRun, type BootFile } from "../model/boot";
import { compareConfig, otherSetters, type Row } from "../model/compare";
import { axis } from "./fixtures";

const files = (card: Record<string, string>): Array<BootFile> =>
	Object.entries(card).map(([path, text]) => ({ path: `0:/sys/${path}`, virtual: `0:/sys/${path}`, text }));

const model = (over: Record<string, unknown> = {}) => ({
	move: {
		kinematics: { name: "cartesian" },
		axes: [axis("X", { stepsPerMm: 80, current: 800, speed: 6000, acceleration: 500, min: 0, max: 200 }), axis("Y"), axis("Z")],
		extruders: [],
	},
	...over,
});

const run = (config: string, m: unknown = model(), more: Record<string, string> = {}): Array<Row> =>
	compareConfig(bootRun(files({ "config.g": config, ...more }), "fff"), m);
const row = (rows: Array<Row>, field: Row["field"], target = "X") => rows.find((r) => r.field === field && r.target === target)!;

describe("compareConfig", () => {
	it("takes the last literal value", () => {
		expect(row(run("M906 X500\nM906 X800"), "current")).toMatchObject({ status: "match", configured: "800", line: 1 });
		expect(row(run("M906 X500"), "current")).toMatchObject({ status: "differs", reported: "800" });
	});

	it("reports nothing the files do not set", () => {
		expect(run("G90")).toEqual([]);
	});

	it("converts M203 S1 from mm/sec", () => {
		expect(row(run("M203 X100 S1"), "speed").status).toBe("match");
		expect(row(run("M203 X6000"), "speed").status).toBe("match");
	});

	it("scales M92 given at another microstepping", () => {
		expect(row(run("M92 X40 S8"), "steps")).toMatchObject({ status: "match", configured: "80" });
	});

	it("rescales steps when M350 comes after M92", () => {
		expect(row(run("M92 X40\nM350 X32"), "steps").configured).toBe("80");
	});

	it("does not judge steps when the microstepping differs", () => {
		const rows = run("M350 X64\nM92 X80");
		expect(row(rows, "steps").why).toBe("microstepping");
		expect(row(rows, "microstepping").status).toBe("differs");
	});

	it.each([
		["an expression", "M906 X{400*2}", "expression"],
		["a condition", "M906 X800\nif true\n  M906 X500", "conditional"],
		["an include it cannot follow", "M906 X800\nM98 P{\"a\" ^ \".g\"}", "opaque"],
		["M502", "M906 X800\nM502", "opaque"],
	])("does not judge after %s", (_name, config, why) => {
		expect(row(run(config), "current")).toMatchObject({ status: "skipped", why });
	});

	it("still judges when a condition sets the same value", () => {
		expect(row(run("M906 X800\nif true\n  M906 X800"), "current").status).toBe("match");
	});

	it("follows includes and config-override.g", () => {
		const rows = run("M98 P\"a.g\"\nM501", model(), { "a.g": "M906 X500", "config-override.g": "M906 X800" });
		expect(row(rows, "current")).toMatchObject({ status: "match", file: "0:/sys/config-override.g" });
	});

	it("needs plain kinematics for limits", () => {
		const delta = model();
		(delta.move as { kinematics: { name: string } }).kinematics.name = "delta";
		expect(row(run("M208 X0 S1", delta), "min").why).toBe("kinematics");
		expect(row(run("M208 X0:200"), "max").status).toBe("match");
	});

	it("does not compare distances in inches", () => {
		expect(row(run("G20\nM203 X6000"), "speed").why).toBe("inches");
	});

	it("says when the machine lacks the axis or reports nothing", () => {
		expect(row(run("M906 U800"), "current", "U").why).toBe("noAxis");
		expect(row(run("M906 X800", {}), "current").why).toBe("notReported");
	});

	it("compares tools, heaters and endstops", () => {
		const m = model({
			tools: [null, { number: 1, heaters: [1], extruders: [] }],
			heat: { heaters: [null, { sensor: 1 }], bedHeaterMapping: [[]] },
			sensors: { endstops: [{ type: "inputPin", highEnd: true }], analog: [null, { type: "thermistor" }] },
		});
		const rows = run("M308 S1 P\"temp1\" Y\"Thermistor\"\nM950 H1 C\"out1\" T1\nM563 P1 H1\nM140 H-1\nM574 X2 S1 P\"io0.in\"", m);
		expect(rows.filter((r) => r.status !== "match")).toEqual([]);
		expect(rows.map((r) => r.field)).toEqual(expect.arrayContaining(["tool", "heater", "sensor", "bedHeaters", "endstop"]));
	});

	it("names other files that set the same value", () => {
		const all = files({ "config.g": "M906 X500", "homex.g": "M906 X800" });
		const rows = compareConfig(bootRun(all, "fff"), model(), otherSetters(all, new Set(["0:/sys/config.g"]), "fff"));
		expect(row(rows, "current").alsoIn).toEqual(["0:/sys/homex.g"]);
	});
});
