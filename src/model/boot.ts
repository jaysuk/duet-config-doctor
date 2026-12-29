/**
 * The commands that run when the machine starts: config.g and what it includes, in order, each marked
 * with whether it runs for certain. Used by the live comparison.
 */

import { parseDocument, type Block, type GcodeDocument, type LexedCommand, type MachineMode } from "dwc-gcode-core";

export interface BootFile { virtual: string; path: string; text: string }

export type BootStep =
	/** A command. `certain` is false inside `if`/`while`, after a possible `abort`, or in a macro a command runs. */
	| { kind: "command"; cmd: LexedCommand; file: string; line: number; certain: boolean }
	/** Something we cannot see into (a missing or computed include) that may change anything set so far. */
	| { kind: "opaque"; file: string; line: number; what: string };

export interface BootRun {
	steps: Array<BootStep>;
	/** Real paths of the files that are certain to run. */
	certainFiles: Set<string>;
	/** Real paths of every file walked, certain or not. */
	walkedFiles: Set<string>;
	hasConfig: boolean;
}

const CONDITIONAL = new Set(["if", "elif", "else", "while"]);
const MAX_DEPTH = 10;

function insideConditional(blocks: ReadonlyArray<Block>, line: number): boolean {
	return blocks.some((b) => line >= b.line && line <= b.endLine
		&& ((CONDITIONAL.has(b.keyword) && line > b.line) || insideConditional(b.children, line)));
}

function canonical(path: string): string {
	return path.replace(/\\/g, "/").replace(/^\d+:/, "").replace(/^\/+/, "").toLowerCase();
}

/** RepRapFirmware resolves a macro name against /sys unless it is absolute. */
function resolveMacro(name: string): string {
	return /^\d+:/.test(name) || name.startsWith("/") ? canonical(name) : canonical(`sys/${name}`);
}

function param(cmd: LexedCommand, letter: string) {
	return cmd.params.find((p) => !p.escapedAxis && p.letter === letter);
}

/** The files a command runs that may change the configuration (other than M98 and M501). */
function invokedMacros(cmd: LexedCommand, files: ReadonlyMap<string, BootFile>): Array<string> {
	const present = (names: Array<string>): Array<string> => names.map((n) => `sys/${n}`).filter((n) => files.has(n));
	if (cmd.letter === "T") {
		if (cmd.number === null || cmd.number < 0) return present(["tfree.g"]);
		return [...files.keys()].filter((f) => /^sys\/(tfree|tpre|tpost)\d*\.g$/.test(f));
	}
	if (cmd.code === "G28") return [...files.keys()].filter((f) => /^sys\/home[^/]*\.g$/.test(f));
	if (cmd.code === "G29") return present(["mesh.g"]);
	if (cmd.code === "G32") return present(["bed.g"]);
	if (cmd.code === "M701" || cmd.code === "M702") return [...files.keys()].filter((f) => /^filaments\/[^/]+\/(load|unload|config)\.g$/.test(f));
	if (cmd.code === "M703") return [...files.keys()].filter((f) => /^filaments\/[^/]+\/config\.g$/.test(f));
	return present([`${cmd.code.toLowerCase()}.g`]);
}

/**
 * `mayExist` says whether a file we do not have could still be on the card (listed but not read, outside the
 * folders read, or a folder that failed). A file that is certainly absent changes nothing.
 */
export function bootRun(input: ReadonlyArray<BootFile>, machineMode?: MachineMode, mayExist: (canonical: string) => boolean = () => true): BootRun {
	const files = new Map(input.map((f) => [canonical(f.virtual), f]));
	const docs = new Map<string, GcodeDocument>();
	const run: BootRun = { steps: [], certainFiles: new Set(), walkedFiles: new Set(), hasConfig: files.has("sys/config.g") };

	function walk(key: string, certain: boolean, stack: ReadonlySet<string>): void {
		const file = files.get(key);
		if (file === undefined) return;
		if (stack.has(key) || stack.size >= MAX_DEPTH) return;
		const nested = new Set(stack).add(key);
		let doc = docs.get(key);
		if (doc === undefined) {
			doc = parseDocument(file.text, { machineMode });
			docs.set(key, doc);
		}
		run.walkedFiles.add(file.path);
		if (certain) run.certainFiles.add(file.path);
		let stillCertain = certain;

		for (const line of doc.lines) {
			const conditional = insideConditional(doc.blocks, line.index);
			if (line.meta === "abort") {
				stillCertain = false;
				continue;
			}
			for (const cmd of line.commands) {
				const sure = stillCertain && !conditional;
				if (cmd.code === "M99") {
					stillCertain = false;
					continue;
				}
				if (cmd.code === "M98") {
					const p = param(cmd, "P");
					const name = p !== undefined && p.kind !== "expression" ? p.value.replace(/^"|"$/g, "") : null;
					const target = name === null ? null : resolveMacro(name);
					if (target !== null && files.has(target)) walk(target, sure, nested);
					else if (target === null || mayExist(target)) run.steps.push({ kind: "opaque", file: file.path, line: line.index, what: name ?? p?.value ?? "M98" });
					continue;
				}
				if (cmd.code === "M502") {
					run.steps.push({ kind: "opaque", file: file.path, line: line.index, what: "M502" });
					continue;
				}
				run.steps.push({ kind: "command", cmd, file: file.path, line: line.index, certain: sure });
				if (cmd.code === "M501") {
					if (files.has("sys/config-override.g")) walk("sys/config-override.g", sure, nested);
					else if (mayExist("sys/config-override.g")) run.steps.push({ kind: "opaque", file: file.path, line: line.index, what: "config-override.g" });
				}
				else for (const macro of invokedMacros(cmd, files)) walk(macro, false, nested);
			}
		}
	}

	walk("sys/config.g", true, new Set());
	return run;
}
