import { describe, expect, it } from "vitest";

import { analyze } from "../model/analyze";
import { corexyModel, scanCard, type Card } from "./fixtures";

const T = "\t";
const lines = (...l: Array<string>): string => l.join("\n") + "\n";
const analysis = async (files: Card, opts: Parameters<typeof scanCard>[1] = {}) =>
	analyze(await scanCard(Object.fromEntries(Object.entries(files).map(([p, t]) => [`0:/${p}`, t])), opts), corexyModel());
/** `severity rule file:line` */
const found = async (files: Card) => (await analysis(files)).findings.map((f) => `${f.severity} ${f.rule} ${f.file.slice(3)}:${f.line}`);

describe("globals at start-up", () => {
	it.each<[string, Card]>([
		["created first", { "sys/config.g": "global a = 1\necho global.a\n" }],
		["created by a file config.g runs first", { "sys/config.g": "M98 P\"g.g\"\necho global.a\n", "sys/g.g": "global a = 1\n" }],
		["created two calls down", { "sys/config.g": "M98 P\"/sys/g.g\"\nset global.a = 2\n", "sys/g.g": "M98 P\"h.g\"\n", "sys/h.g": "global a = 1\n" }],
		["used in a file that runs after it is created", { "sys/config.g": "global a = 1\nM98 P\"g.g\"\n", "sys/g.g": "echo global.a\n" }],
		["created in every branch", { "sys/config.g": lines("if network.interfaces[0].type = \"wifi\"", T + "global a = 1", "else", T + "global a = 2", "echo global.a") }],
		["created by a file that is there, behind fileexists", { "sys/config.g": lines("if fileexists(\"0:/sys/g.g\")", T + "M98 P\"g.g\"", "echo global.a"), "sys/g.g": "global a = 1\n" }],
		["maybe created by a computed file name", { "sys/config.g": "M98 P{\"g\" ^ \".g\"}\necho global.a\n", "sys/g.g": "global a = 1\n" }],
	])("nothing to report: %s", async (_name, files) => expect(await found(files)).toEqual([]));

	it("reports a use before the line, or the file, that creates it", async () => {
		expect(await found({ "sys/config.g": "echo global.a\nglobal a = 1\n" })).toEqual(["error globals/used-too-early sys/config.g:1"]);
		const files = { "sys/config.g": "echo global.a\nM98 P\"g.g\"\n", "sys/g.g": "global a = 1\n" };
		expect(await found(files)).toEqual(["error globals/used-too-early sys/config.g:1"]);
		expect((await analysis(files)).findings[0].message).toBe("global.a is used at start-up before it is created (0:/sys/g.g line 1)");
	});
	it("reports it inside a file that config.g runs too early", async () => {
		expect(await found({ "sys/config.g": "M98 P\"g.g\"\nglobal a = 1\n", "sys/g.g": "G90\nset global.a = 2\n" })).toEqual(["error globals/used-too-early sys/g.g:2"]);
	});
	it("does not take M581 for running the trigger's file", async () => {
		expect(await found({ "sys/config.g": "M581 P0 T2\nglobal a = 1\n", "sys/trigger2.g": "echo global.a\n" })).toEqual([]);
	});
});

describe("globals after start-up", () => {
	it.each<[string, Card]>([
		["created in config.g", { "sys/config.g": "global a = 1\n", "macros/m": "echo global.a\n" }],
		["created by daemon.g, which never ends", { "sys/config.g": "G90\n", "sys/daemon.g": lines("while true", T + "if !exists(global.a)", T + T + "global a = 1", T + "G4 S1"), "macros/m": "echo global.a\n" }],
		["created by the only file that runs this one", { "sys/config.g": "G90\n", "macros/start": "global a = 1\nM98 P\"/macros/part\"\n", "macros/part": "echo global.a\n" }],
		["created by the macro it runs", { "sys/config.g": "G90\n", "macros/m": "M98 P\"/macros/init\"\necho global.a\n", "macros/init": lines("if !exists(global.a)", T + "global a = 1") }],
		["created by a homing file it runs", { "sys/config.g": "G90\n", "macros/m": "G28\necho global.a\n", "sys/homeall.g": lines("if !exists(global.a)", T + "global a = 1") }],
		["checked first", { "sys/config.g": "G90\n", "macros/a": lines("if !exists(global.a)", T + "global a = 1"), "macros/m": lines("if exists(global.a)", T + "echo global.a") }],
		["checked by a macro that aborts", { "sys/config.g": "G90\n", "macros/a": "global a = 1\n", "macros/m": "M98 P\"/macros/check\"\necho global.a\n", "macros/check": lines("if !exists(global.a)", T + "abort \"run a first\"") }],
	])("nothing to report: %s", async (_name, files) => expect(await found(files)).toEqual([]));

	it("warns when only some other macro creates it", async () => {
		const files = { "sys/config.g": "G90\n", "macros/a": "global a = 1\n", "sys/homeall.g": "echo global.a\nset global.a = 2\n" };
		expect(await found(files)).toEqual(["warning globals/may-not-exist sys/homeall.g:1"]); // once per file
		expect((await analysis(files)).findings[0].message).toBe("global.a may not exist here: it is not created at start-up, only by 0:/macros/a line 1");
	});
	it("warns when start-up only creates it under a condition", async () => {
		const files = { "sys/config.g": lines("if network.interfaces[0].type = \"wifi\"", T + "global a = 1"), "macros/m": "echo global.a\n" };
		expect(await found(files)).toEqual(["warning globals/may-not-exist macros/m:1"]);
		expect((await analysis(files)).findings[0].message).toContain("only created under a condition (0:/sys/config.g line 2)");
	});
	it("warns when the macro it runs only checks, and carries on", async () => {
		expect(await found({ "sys/config.g": "G90\n", "macros/a": "global a = 1\n", "macros/m": "M98 P\"/macros/check\"\necho global.a\n", "macros/check": lines("if !exists(global.a)", T + "echo \"run a first\"") }))
			.toEqual(["warning globals/may-not-exist macros/m:2"]);
	});
	it("leaves a global no file creates to the core rule, reported once", async () => {
		expect(await found({ "sys/config.g": "G90\n", "macros/m": "echo global.a\n" })).toEqual(["error project/undefined-symbol macros/m:1"]);
	});
	it("copes with macros that run each other", async () => {
		expect(await found({ "sys/config.g": "global a = 1\nM98 P\"x.g\"\n", "sys/x.g": "M98 P\"y.g\"\necho global.a\n", "sys/y.g": lines("if global.a > 3", T + "M98 P\"x.g\"") })).toEqual([]);
	});
});

describe("a global created under a condition and used under the same one", () => {
	const MON = "#sensors.filamentMonitors > 0";
	const under = (cond: string, line: string): string => lines(`if ${cond}`, T + line);
	it.each<[string, Card]>([
		["in a macro that daemon.g runs", { "sys/config.g": "G90\n", "sys/daemon.g": "M98 P\"/macros/d.g\"\n", "macros/d.g": under(`!exists(global.a) && ${MON}`, "global a = 1") + lines(`if ${MON}`, T + "var was = global.a == 2", T + "set global.a = 3") }],
		["in config.g and a macro", { "sys/config.g": under(MON, "global a = 1"), "macros/m": under("#sensors.filamentMonitors != 0", "echo global.a") }],
		["in a file run under that condition", { "sys/config.g": under(MON, "global a = 1") + under(MON, "M98 P\"g.g\""), "sys/g.g": "echo global.a\n" }],
		["a setting nothing changes", { "sys/config.g": "global on = true\n" + under("global.on", "global a = 1"), "macros/m": under("global.on", "echo global.a") }],
	])("is fine: %s", async (_name, files) => expect(await found(files)).toEqual([]));

	it("still warns under another condition, or when a macro changes the setting", async () => {
		expect(await found({ "sys/config.g": under(MON, "global a = 1"), "macros/m": under("#fans > 0", "echo global.a") })).toEqual(["warning globals/may-not-exist macros/m:2"]);
		expect(await found({ "sys/config.g": "global on = true\n" + under("global.on", "global a = 1"), "macros/m": under("global.on", "echo global.a"), "macros/on": "set global.on = true\n" }))
			.toEqual(["warning globals/may-not-exist macros/m:2"]);
	});
	it("still reports it at start-up under another condition", async () => {
		expect(await found({ "sys/config.g": under(MON, "global a = 1") + under("#fans > 0", "echo global.a") })).toEqual(["warning globals/may-not-exist sys/config.g:4"]);
	});
});

describe("a missing file whose call depends on another file being there", () => {
	const FLAG = "global on = fileexists(\"0:/macros/extra.g\")\n";
	const CALL = lines("if exists(global.on)", T + "if global.on", T + T + "M98 P\"0:/macros/extra-flush.g\"");
	const missing = "warning project/missing-macro-file macros/m:3";
	it("is fine while that file is absent, wherever the result is kept", async () => {
		expect(await found({ "sys/config.g": FLAG, "macros/m": CALL })).toEqual([]);
		expect(await found({ "sys/config.g": "G90\n", "sys/daemon.g": lines("if !exists(global.on)", T + FLAG.trim()), "macros/m": CALL })).toEqual([]);
		expect(await found({ "sys/config.g": lines("if fileexists(\"0:/macros/extra.g\")", T + "M98 P\"0:/macros/extra-flush.g\"") })).toEqual([]);
	});
	it("is reported once that file is there", async () => {
		expect(await found({ "sys/config.g": FLAG, "macros/m": CALL, "macros/extra.g": "G90\n" })).toEqual([missing]);
	});
	it("is reported when the value isn't certain", async () => {
		expect(await found({ "sys/config.g": FLAG, "macros/m": CALL, "macros/on": "set global.on = true\n" })).toEqual([missing]);
		expect(await found({ "sys/config.g": lines("if network.interfaces[0].type = \"wifi\"", T + FLAG.trim(), "else", T + "global on = true"), "macros/m": CALL })).toEqual([missing]);
	});
	it("is reported when another macro makes the call possible", async () => {
		const files = { "sys/config.g": "G90\n", "macros/a": "global z = 1\n", "macros/m": lines("if exists(global.z)", T + "M98 P\"0:/macros/gone.g\"") };
		expect(await found(files)).toEqual(["warning project/missing-macro-file macros/m:2"]);
	});
	it("is reported in the branch that does run", async () => {
		expect(await found({ "sys/config.g": FLAG, "macros/m": lines("if !global.on", T + "M98 P\"0:/macros/basic.g\"") })).toEqual(["warning project/missing-macro-file macros/m:2"]);
		expect(await found({ "sys/config.g": FLAG + "M98 P\"gone.g\"\n" })).toEqual(["error project/missing-macro-file sys/config.g:2"]);
	});
});

describe("when files could not be read", () => {
	it("does not guess about what an unread file creates", async () => {
		const a = await analysis({ "sys/config.g": "M98 P\"g.g\"\necho global.a\n", "sys/g.g": "global a = 1\n", "macros/a": "global a = 1\n" }, { fail: ["0:/sys/g.g"] });
		expect(a.findings).toEqual([]);
	});
	it("marks what it does report as possibly wrong", async () => {
		const a = await analysis({ "sys/config.g": "echo global.a\nglobal a = 1\n", "sys/g.g": "G4" }, { fail: ["0:/sys/g.g"] });
		expect(a.findings).toMatchObject([{ rule: "globals/used-too-early", unreliable: true }]);
	});
	it("says nothing about start-up without config.g", async () => {
		expect(await found({ "macros/a": "global a = 1\n", "macros/m": "echo global.a\n" })).toEqual([]);
	});
});
