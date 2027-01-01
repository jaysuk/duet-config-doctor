import { describe, expect, it } from "vitest";

import { analyze, BOARD_TXT_RULE, hasUnjoinedString, STRING_JOIN_RULE } from "../model/analyze";
import { BROKEN, CNC, COREXY, EXPRESSIONS, TOOLCHANGER, corexyModel, scanCard, type Card } from "./fixtures";

const check = async (card: Card, model: unknown = corexyModel(), opts: Parameters<typeof scanCard>[1] = {}) =>
	analyze(await scanCard(card, opts), model, new Date(2026, 0, 2));
const rules = async (card: Card) => (await check(card)).findings.map((f) => f.rule);

describe("analyze fixtures", () => {
	it("finds nothing in a clean CoreXY with a toolboard, and matches the machine", async () => {
		const a = await check(COREXY);
		expect(a.findings).toEqual([]);
		expect(a.rows.length).toBeGreaterThan(20);
		expect(a.rows.filter((r) => r.status !== "match")).toEqual([]);
		expect(a).toMatchObject({ partial: false, hasConfig: true, firmwareVersion: "3.7.0", firmwareKnown: true });
	});

	it.each([["toolchanger", TOOLCHANGER], ["CNC", CNC], ["expressions", EXPRESSIONS]])("finds no errors in the %s config", async (_n, card) => {
		expect((await check(card)).findings.filter((f) => f.severity === "error")).toEqual([]);
	});

	it("finds the deliberate mistakes", async () => {
		const a = await check(BROKEN);
		expect(a.findings.map((f) => f.rule)).toEqual(expect.arrayContaining([
			"project/pin-already-used", "project/missing-macro-file", "project/undefined-symbol", "syntax/lexer-error",
		]));
		expect(a.findings.find((f) => f.rule === "project/missing-macro-file")).toMatchObject({ file: "0:/sys/config.g", line: 5 });
	});

	it("lets sensors that reserve no pin share P\"124.dummy\"", async () => {
		const found = await rules({ "0:/sys/config.g": 'M308 S12 P"124.dummy" Y"mcu-temp" A"SB2040 MCU"\nM308 S13 P"124.dummy" Y"drivers" A"SB2040 Driver Temp"\n' });
		expect(found).not.toContain("project/pin-already-used");
	});

	it("never lets a password through", async () => {
		const a = await check(BROKEN);
		expect(JSON.stringify(a)).not.toContain("s3cr3tPassw0rd");
		expect(JSON.stringify(await check(COREXY))).not.toContain("correct-horse-battery");
	});
});

describe("text joined outside braces", () => {
	it("is reported once, not once per stray letter", async () => {
		const found = (await check({ "0:/sys/config.g": "var RunTime = 1\nM118 S\"Print start time is \" ^ var.RunTime\n" })).findings;
		expect(found.map((f) => [f.rule, f.line])).toEqual([[STRING_JOIN_RULE, 2]]);
	});

	it("leaves correct lines alone", () => {
		for (const line of ["M118 S{\"a\" ^ var.b}", "M118 S\"a ^ b\"", "M118 S\"a\" ; \"b\" ^ c", "echo \"a\" ^ var.b"]) expect(hasUnjoinedString(line), line).toBe(false);
	});
});

describe("false reports that are removed", () => {
	it("ignores pins and definitions repeated outside the start-up files", async () => {
		expect(await rules({ "0:/sys/config.g": "M574 X1 S1 P\"io0.in\"\n", "0:/sys/homex.g": "M574 X1 S1 P\"io0.in\"\n" })).toEqual([]);
	});

	it("ignores optional tool macros and guarded includes", async () => {
		expect(await rules({ "0:/sys/config.g": "M563 P0\nT0\nif fileexists(\"0:/sys/a.g\")\n  M98 P\"a.g\"\n" })).toEqual([]);
	});

	it("does not call a file missing when it is on the card but unreadable", async () => {
		const a = await check({ "0:/sys/config.g": "M98 P\"a.g\"\n", "0:/sys/a.g": "G4" }, corexyModel(), { fail: ["0:/sys/a.g"] });
		expect(a.findings.filter((f) => f.rule === "project/missing-macro-file")).toEqual([]);
		expect(a.partial).toBe(true);
	});

	it("does not read G10 L2 P1 as a tool", async () => {
		expect(await rules({ "0:/sys/config.g": "G10 L2 P1 X0 Y0\n" })).toEqual([]);
	});

	// Each of these also checks a case that must still be reported, so a filter that hides too much fails too.
	const undefinedIn = async (config: string, others: Card = {}) =>
		(await check({ "0:/sys/config.g": config, ...others })).findings.filter((f) => f.rule === "project/undefined-symbol").map((f) => f.line);

	it("knows M558 without K sets up probe 0", async () => {
		expect(await undefinedIn("M558 P5 C\"io3.in\" H5 F120 T6000\nG31 K0 P500 X0 Y0 Z1\n")).toEqual([]);
		expect(await undefinedIn("M558 K1 P5 C\"io3.in\" H5 F120 T6000\nG31 K0 P500 X0 Y0 Z1\n")).toEqual([2]);
	});

	it("knows X, Y and Z always exist", async () => {
		expect(await undefinedIn("M574 X1 Y1 Z1 S3\n")).toEqual([]);
		expect(await undefinedIn("M574 U1 S3\n")).toEqual([1]);
	});

	it("reads a negative number as none", async () => {
		expect(await undefinedIn("M563 P0 H-1 F-1\n")).toEqual([]);
		expect(await undefinedIn("M563 P0 H5\n")).toEqual([1]);
	});

	it("finds a filament by its folder when no G-code in it was read", async () => {
		const folder = { "0:/filaments/PLA/notes.txt": "x" };
		expect(await undefinedIn("M701 S\"PLA\"\n", folder)).toEqual([]);
		expect(await undefinedIn("M701 S\"PETG\"\n", folder)).toEqual([1]);
	});

	it("labels findings that depend on unread files", async () => {
		const a = await check({ "0:/sys/config.g": "M106 P3 S1\n", "0:/sys/a.g": "G4" }, corexyModel(), { fail: ["0:/sys/a.g"] });
		expect(a.findings.find((f) => f.rule === "project/undefined-symbol")?.unreliable).toBe(true);
	});

	it("downgrades a missing file behind a condition", async () => {
		const a = await check({ "0:/sys/config.g": "if true\n  M98 P\"a.g\"\n" });
		expect(a.findings.find((f) => f.rule === "project/missing-macro-file")).toMatchObject({ severity: "warning", conditional: true });
	});
});

describe("options", () => {
	it("assumes a firmware version when none is reported", async () => {
		expect((await check(COREXY, {})).firmwareKnown).toBe(false);
	});

	it("checks board.txt only on STM32 boards", async () => {
		const card = { "0:/sys/config.g": "G90\n", "0:/sys/board.txt": "nonsense line\n" };
		const stm = { boards: [{ canAddress: 0, firmwareName: "RepRapFirmware for STM32 based Boards", firmwareVersion: "3.6.0" }] };
		expect((await check(card, stm)).findings.map((f) => f.rule)).toContain(BOARD_TXT_RULE);
		expect((await check(card)).findings.map((f) => f.rule)).not.toContain(BOARD_TXT_RULE);
	});

	it("has no comparison without config.g", async () => {
		expect(await check({ "0:/macros/a": "G4" })).toMatchObject({ hasConfig: false, rows: [] });
	});

	it("notes start-up files changed since the machine started", async () => {
		const a = await check({ "0:/sys/config.g": "G90" }, { state: { time: "2026-01-02T00:00:00", upTime: 172800 } });
		expect(a.changedSinceStart).toEqual(["0:/sys/config.g"]);
	});
});

describe("menu files", () => {
	it("finds an image that is on the card, and reports one that is not", async () => {
		const card = { "0:/sys/config.g": "G90\n", "0:/menu/main": "image R0 C0 L\"a.img\"\nimage R20 C0 L\"b.img\"\n", "0:/menu/a.img": "x" };
		const missing = (await check(card)).findings.filter((f) => f.rule === "menu/image-missing");
		expect(missing.map((f) => f.line)).toEqual([2]);
	});
});
