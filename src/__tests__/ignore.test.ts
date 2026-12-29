import { describe, expect, it } from "vitest";

import { IGNORE_FILE, PLUGIN_DIR } from "../model/constants";
import type { Finding } from "../model/findings";
import {
	applyIgnoreList, emptyIgnoreList, ignoreOccurrence, ignoreRule, occurrenceOf, parseIgnoreList, restoreOccurrence, restoreRule, serialiseIgnoreList,
} from "../model/ignore";
import { loadIgnoreList, saveIgnoreList, type StoreIO } from "../model/ignoreStore";

const finding = (over: Partial<Finding> = {}): Finding => ({
	id: "0", rule: "r/a", severity: "error", category: "project", message: "m", file: "0:/sys/config.g", line: 3,
	snippet: "M950  F0 C\"out4\"", description: "", unreliable: false, conditional: false, ...over,
});

describe("ignore list", () => {
	it("survives moved lines and changed spacing, but not another file or rule", () => {
		const list = ignoreOccurrence(emptyIgnoreList(), occurrenceOf(finding()));
		const moved = finding({ line: 40, snippet: "M950 F0 C\"out4\"" });
		const other = finding({ file: "0:/sys/a.g" });
		const { shown, ignored } = applyIgnoreList([moved, other, finding({ rule: "r/b" })], list);
		expect(ignored).toEqual([moved]);
		expect(shown).toHaveLength(2);
		expect(applyIgnoreList([moved], restoreOccurrence(list, occurrenceOf(moved))).shown).toHaveLength(1);
	});

	it("ignores and restores a whole rule", () => {
		const list = ignoreRule(emptyIgnoreList(), "r/a");
		expect(applyIgnoreList([finding()], list).ignored).toHaveLength(1);
		expect(restoreRule(list, "r/a").rules).toEqual([]);
	});

	it("round-trips", () => {
		const list = ignoreRule(ignoreOccurrence(emptyIgnoreList(), occurrenceOf(finding())), "x");
		expect(parseIgnoreList(serialiseIgnoreList(list))).toEqual({ list, corrupt: false });
	});

	it.each(["", "not json", "[]", "null", "{\"rules\":1}"])("calls %j corrupt", (text) => {
		expect(parseIgnoreList(text).corrupt).toBe(true);
	});
});

describe("ignore store", () => {
	const io = (files: Record<string, string>, log: Array<string> = [], readFails = false): StoreIO => ({
		async list(directory) {
			const names = Object.keys(files).filter((p) => p.startsWith(`${directory}/`));
			if (names.length === 0) throw new Error("no folder");
			return names.map((p) => ({ name: p.slice(directory.length + 1), isDirectory: false }));
		},
		async read(path) {
			if (readFails || !(path in files)) throw new Error("read failed");
			return files[path];
		},
		async write(path, content) { log.push(`write ${path}`); files[path] = content; },
		async makeDirectory(directory) { log.push(`mkdir ${directory}`); throw new Error("exists"); },
	});

	it("treats a missing folder as an empty list", async () => {
		expect(await loadIgnoreList(io({}))).toEqual({ list: emptyIgnoreList(), corrupt: false });
	});

	it("fails when the file is there and cannot be read", async () => {
		await expect(loadIgnoreList(io({ [IGNORE_FILE]: "{}" }, [], true))).rejects.toThrow("read failed");
	});

	it("writes only its own file, even if the folder exists", async () => {
		const log: Array<string> = [];
		await saveIgnoreList(io({}, log), emptyIgnoreList());
		expect(log).toEqual([`mkdir ${PLUGIN_DIR}`, `write ${IGNORE_FILE}`]);
	});
});
