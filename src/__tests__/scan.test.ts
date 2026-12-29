import { describe, expect, it } from "vitest";

import { DEFAULT_DIRECTORIES, directoriesFrom, dispositionOf, scanMachine, type ScanIO } from "../model/scan";
import { cardIO, COREXY, scanCard } from "./fixtures";

describe("scanMachine", () => {
	it("reads system files and macros", async () => {
		const result = await scanCard(COREXY);
		expect(result.files.map((f) => f.virtual)).toContain("0:/sys/config.g");
		expect(result.files.map((f) => f.virtual)).toContain("0:/macros/Lights On");
		expect(result.skipped).toEqual([]);
		expect(result.cancelled).toBe(false);
	});

	it("never has two requests in flight", async () => {
		let running = 0;
		let most = 0;
		const inner = cardIO(COREXY);
		const slow = <T>(work: () => Promise<T>): Promise<T> => {
			most = Math.max(most, ++running);
			return new Promise<void>((r) => setTimeout(r, 0)).then(work).finally(() => { running--; });
		};
		const io: ScanIO = { list: (d) => slow(() => inner.list(d)), read: (p) => slow(() => inner.read(p)) };
		await scanMachine(io, DEFAULT_DIRECTORIES);
		expect(most).toBe(1);
	});

	it("reports a file that cannot be read and carries on", async () => {
		const result = await scanCard(COREXY, { fail: ["0:/sys/homex.g"] });
		expect(result.skipped).toMatchObject([{ path: "0:/sys/homex.g", reason: "failed" }]);
		expect(result.files.map((f) => f.virtual)).toContain("0:/sys/homey.g");
	});

	it("treats missing folders as empty", async () => {
		const result = await scanCard({ "0:/sys/config.g": "M550 P\"a\"" });
		expect(result.skipped).toEqual([]);
		expect(result.files).toHaveLength(1);
	});

	it("reports files over the size limit", async () => {
		const result = await scanCard({ "0:/sys/big.g": "x".repeat(300 * 1024) });
		expect(result.skipped).toMatchObject([{ path: "0:/sys/big.g", reason: "tooLarge" }]);
		expect(result.files).toHaveLength(0);
	});

	it("lists what the file, depth and folder caps leave out", async () => {
		const card = { "0:/macros/a/b/c.g": "G4", "0:/macros/one.g": "G4", "0:/macros/two.g": "G4" };
		const limits = { maxFileBytes: 1000, maxFiles: 1, maxFolders: 100, maxDepth: 1 };
		const result = await scanMachine(cardIO(card), DEFAULT_DIRECTORIES, { limits });
		expect(result.skipped.map((s) => s.reason)).toEqual(expect.arrayContaining(["fileLimit", "depth"]));
		const folders = await scanMachine(cardIO(card), DEFAULT_DIRECTORIES, { limits: { ...limits, maxDepth: 5, maxFolders: 1 } });
		expect(folders.skipped.map((s) => s.reason)).toContain("folderLimit");
	});

	it("stops when cancelled and says so", async () => {
		const reads: Array<string> = [];
		const result = await scanMachine(cardIO(COREXY, { reads }), DEFAULT_DIRECTORIES, { isCancelled: () => reads.length >= 2 });
		expect(result.cancelled).toBe(true);
		expect(reads).toHaveLength(2);
		expect(result.skipped.some((s) => s.reason === "cancelled")).toBe(true);
	});

	it("skips its own folder", async () => {
		const reads: Array<string> = [];
		await scanCard({ ...COREXY, "0:/sys/ConfigDoctor/ignore.json": "{}" }, { reads });
		expect(reads.some((p) => p.includes("ConfigDoctor"))).toBe(false);
	});
});

describe("directories and dispositions", () => {
	it("takes folders from the object model, with defaults", () => {
		expect(directoriesFrom(null)).toEqual(DEFAULT_DIRECTORIES);
		expect(directoriesFrom({ directories: { system: "0:/sys2/" } }).system).toContain("sys2");
	});

	it("does not read unrelated files", () => {
		expect(dispositionOf("sys", "config.g")).toBe("read");
		expect(dispositionOf("sys", "heightmap.csv")).toBe("read");
		expect(dispositionOf("sys", "firmware.bin")).not.toBe("read");
	});
});
