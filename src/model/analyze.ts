/**
 * Turn what was read into findings and a live comparison. The checks are dwc-gcode-core's; this adds only
 * the choice of options, the masking of secrets, and the removal of reports that are wrong for a whole
 * machine's card (each such removal is explained where it is made).
 */

import {
	RULES, diagnoseProject, loadProject, parseBoardTxt, readStamp,
	type Diagnostic, type DiagnoseOptions, type Project,
} from "dwc-gcode-core";

import { bootRun, type BootFile, type BootRun } from "./boot";
import { compareConfig, otherSetters, type Row } from "./compare";
import { machineEnv, type MachineEnv } from "./env";
import { sortFindings, type Finding } from "./findings";
import { GLOBAL_MAY_NOT_EXIST_RULE, GLOBAL_TOO_EARLY_RULE, followFiles, type Followed } from "./globals";
import { collectSecrets, isSensitiveLine, safeLine, scrub } from "./redact";
import type { ScannedFile, ScanResult, Skipped } from "./scan";

export interface Analysis {
	time: string;
	findings: Array<Finding>;
	rows: Array<Row>;
	filesScanned: number;
	skipped: Array<Skipped>;
	ignoredFiles: Array<string>;
	cancelled: boolean;
	partial: boolean;
	hasConfig: boolean;
	firmwareVersion: string;
	firmwareKnown: boolean;
	/** Start-up files changed after the machine started, so it may not be running them yet. */
	changedSinceStart: Array<string>;
}

/** Rules that depend on having read every file. */
const NEEDS_EVERY_FILE = new Set([
	"project/undefined-symbol", "project/missing-macro-file", "project/order-dependency", "menu/target-missing", "menu/image-missing",
	GLOBAL_MAY_NOT_EXIST_RULE, GLOBAL_TOO_EARLY_RULE,
]);

/**
 * These two look at every definition in every file as if all of them ran. Homing files, tool macros and
 * user macros legitimately set up an endstop, heater or pin again, so they are taken from the start-up
 * files only.
 */
const START_UP_ONLY = new Set(["project/duplicate-definition", "project/pin-already-used"]);

/** Calls whose missing file RepRapFirmware reports; tool change, stop and mesh macros are optional. */
const REQUIRED_CALLS = new Set(["M98", "G28-homeall", "G28-home-axis", "M701", "M702", "M25-pause", "M24", "M501", "M502", "G32", "M600", "M600-fallback"]);

const RULE_BY_ID = new Map(RULES.map((r) => [r.id, r]));

export const BOARD_TXT_RULE = "boardTxt/problem";

export const STRING_JOIN_RULE = "text/unjoined-string";
const STRING_JOIN_MESSAGE = "Text is joined with ^ outside curly braces, so only the quoted part is used. Put the whole value in braces, for example S{\"text\" ^ var.name}";

/** `S"text" ^ var.x`: RRF stops at the closing quote (StringParser::GetQuotedString); ^ only works inside `{...}`. */
export function hasUnjoinedString(line: string): boolean {
	return /^\s*[GMT]\d+(?:\.\d+)?\b[^;"{]*(?:"(?:[^"]|"")*"[^;"{]*?)*?[A-Z]"(?:[^"]|"")*"\s*\^/i.test(line);
}

/** True when the diagnostic is one this plugin knows to be wrong, so it is not shown. */
function isFalseReport(d: Diagnostic, project: Project, listed: ReadonlySet<string>, neverRuns: Followed["neverRuns"]): boolean {
	if (d.rule === "project/missing-macro-file") {
		const call = project.calls.find((c) => !c.resolved && !c.dynamic && c.from.file === d.file && c.from.line === d.line && d.message.includes(`, ${c.to},`));
		if (call === undefined) return false;
		// Outside the folders read, or on the card but not read: not known to be missing.
		if (!REQUIRED_CALLS.has(call.via) || !/^(sys|macros|filaments)\//.test(call.to) || listed.has(`0:/${call.to}`)) return true;
		if (neverRuns(d.file, d.line)) return true;
		// `if fileexists(...)` around the call: the file being absent is planned for.
		const name = call.to.slice(call.to.lastIndexOf("/") + 1);
		return (project.files.get(call.from.file)?.text ?? "").toLowerCase().split("\n").some((l) => l.includes("fileexists") && l.includes(name));
	}
	if (d.rule === "project/undefined-symbol") {
		const match = /^(\w+) (.+?) is used but/.exec(d.message);
		if (match === null) return false;
		const [, type, id] = match;
		// M558 without K configures probe 0.
		if (type === "probe" && id === "0" && hasCommand(project, "M558", (letters) => !letters.includes("K"))) return true;
		// X, Y and Z exist from start-up (GCodes.cpp: numTotalAxes = XYZ_AXES).
		if (type === "axis" && ["X", "Y", "Z"].includes(id)) return true;
		// H-1, F-1 and the like mean "none".
		if (id.startsWith("-")) return true;
		if (type === "filament" && listed.has(`0:/filaments/${id.replace(/^"|"$/g, "")}/`.toLowerCase())) return true;
		if (type === "tool") {
			// G10 L2/L20 P<n> numbers a workplace coordinate system, not a tool.
			const doc = project.files.get(d.file)?.doc;
			const line = doc && "text" in doc ? doc.lines[d.line] : undefined;
			const commands = (line as { commands?: Array<{ code: string; params: Array<{ letter: string }> }> } | undefined)?.commands;
			return commands?.some((c) => c.code === "G10" && c.params.some((p) => p.letter === "L")) === true;
		}
	}
	return false;
}

function hasCommand(project: Project, code: string, test: (letters: Array<string>) => boolean): boolean {
	for (const { doc } of project.files.values()) {
		if (doc === null || !("blocks" in doc)) continue;
		for (const line of doc.lines) {
			if (line.commands.some((c) => c.code === code && test(c.params.map((p) => p.letter)))) return true;
		}
	}
	return false;
}

function lineStarts(text: string): Array<string> {
	return text.split(/\r\n|\r|\n/);
}

export function analyze(scan: ScanResult, model: unknown, now: Date = new Date()): Analysis {
	const env: MachineEnv = machineEnv(model);
	const byVirtual = new Map(scan.files.map((f) => [f.virtual, f]));
	const projectOptions = { machineMode: env.machineMode, firmwareVersion: env.firmwareVersion, boards: env.boards };
	const files = scan.files.map((f) => ({ path: f.virtual, text: f.text }));
	const project = loadProject(files, projectOptions);

	const config = byVirtual.get("0:/sys/config.g") ?? scan.files.find((f) => f.virtual.toLowerCase() === "0:/sys/config.g");
	const stamp = config ? readStamp(config.text) : null;
	const diagnoseOptions: DiagnoseOptions = {
		firmwareVersion: env.firmwareVersion,
		machineMode: env.machineMode,
		platform: env.platform,
		boards: env.boards,
		...(stamp ? { stampedVersion: stamp.rrf } : {}),
	};

	const partial = scan.cancelled || scan.skipped.length > 0;
	const boot: BootRun = bootRun(
		scan.files.map((f): BootFile => ({ virtual: f.virtual, path: f.path, text: f.text })),
		env.machineMode,
		(path) => partial || scan.listed.has(`0:/${path}`) || !/^(sys|macros|filaments)\//.test(path),
	);
	const startUp = scan.files.filter((f) => boot.certainFiles.has(f.path));
	const startUpProject = loadProject(startUp.map((f) => ({ path: f.virtual, text: f.text })), projectOptions);

	const isPresent = (path: string): boolean | null =>
		scan.listed.has(`0:/${path}`) ? true : partial || !/^(sys|macros|filaments)\//.test(path) ? null : false;
	const followed = followFiles(project, isPresent);

	const diagnostics = [
		...diagnoseProject(project, diagnoseOptions).filter((d) => !START_UP_ONLY.has(d.rule) && !isFalseReport(d, project, scan.listed, followed.neverRuns)),
		...diagnoseProject(startUpProject, diagnoseOptions).filter((d) => START_UP_ONLY.has(d.rule)),
	];

	const secrets = collectSecrets(scan.files.map((f) => f.text));
	const linesCache = new Map<string, Array<string>>();
	const linesOf = (file: ScannedFile): Array<string> => {
		let lines = linesCache.get(file.virtual);
		if (lines === undefined) linesCache.set(file.virtual, lines = lineStarts(file.text.replace(/^\uFEFF/, "")));
		return lines;
	};
	const conditionalCache = new Map<string, Set<number>>();
	const isConditional = (virtual: string, line: number): boolean => {
		let set = conditionalCache.get(virtual);
		if (set === undefined) {
			set = new Set();
			const doc = project.files.get(virtual)?.doc;
			if (doc && "blocks" in doc) {
				const visit = (blocks: typeof doc.blocks): void => {
					for (const b of blocks) {
						if (["if", "elif", "else", "while"].includes(b.keyword)) for (let i = b.line + 1; i <= b.endLine; i++) set!.add(i);
						visit(b.children);
					}
				};
				visit(doc.blocks);
			}
			conditionalCache.set(virtual, set);
		}
		return set.has(line);
	};

	const findings: Array<Finding> = [];
	const push = (virtual: string, line: number, rule: string, severity: Finding["severity"], category: string, message: string, description: string): void => {
		const file = byVirtual.get(virtual);
		const raw = file ? linesOf(file)[line] ?? "" : "";
		const conditional = isConditional(virtual, line);
		findings.push({
			id: `${findings.length}`,
			rule,
			// A missing file behind an `if` is often deliberate (if fileexists(...)).
			severity: rule === "project/missing-macro-file" && conditional ? "warning" : severity,
			category,
			// The checks quote values, so a message about a line with a secret says nothing about the line.
			message: isSensitiveLine(raw) ? "" : scrub(message, secrets),
			file: file?.path ?? virtual,
			line: line + 1,
			snippet: safeLine(raw, secrets).trim(),
			description,
			unreliable: partial && NEEDS_EVERY_FILE.has(rule),
			conditional,
		});
	};

	// The rest of such a line is read as stray parameters, one report each: say what is wrong once instead.
	const joined = new Set<string>();
	for (const d of diagnostics) {
		const source = byVirtual.get(d.file);
		if (d.rule.startsWith("dictionary/") && source && hasUnjoinedString(linesOf(source)[d.line] ?? "")) {
			const key = `${d.file}:${d.line}`;
			if (!joined.has(key)) push(d.file, d.line, STRING_JOIN_RULE, "warning", "syntax", STRING_JOIN_MESSAGE, "");
			joined.add(key);
			continue;
		}
		const rule = RULE_BY_ID.get(d.rule);
		push(d.file, d.line, d.rule, d.severity, rule?.category ?? "data", d.message, rule?.description ?? "");
	}

	for (const p of followed.problems) {
		push(p.file, p.line, p.rule, p.rule === GLOBAL_TOO_EARLY_RULE ? "error" : "warning", "project", p.message, "");
	}

	// board.txt is read only by the STM32 build of the firmware.
	const boardTxt = byVirtual.get("0:/sys/board.txt");
	if (boardTxt && env.platform === "stm32") {
		for (const p of parseBoardTxt(boardTxt.text).problems) {
			push(boardTxt.virtual, p.line - 1, BOARD_TXT_RULE, "warning", "data", p.message, "");
		}
	}

	const others = otherSetters(scan.files.filter((f) => f.virtual.startsWith("0:/sys/") || f.virtual.startsWith("0:/macros/")).filter((f) => /\.g$/i.test(f.path) || f.virtual.startsWith("0:/macros/")), boot.certainFiles, env.machineMode);
	const rows = boot.hasConfig ? compareConfig(boot, model, others) : [];

	return {
		time: now.toISOString(),
		findings: sortFindings(findings),
		rows,
		filesScanned: scan.files.filter((f) => !(f.virtual.startsWith("0:/menu/") && f.text === "")).length,
		skipped: scan.skipped,
		ignoredFiles: scan.ignored,
		cancelled: scan.cancelled,
		partial,
		hasConfig: boot.hasConfig,
		firmwareVersion: env.firmwareVersion,
		firmwareKnown: env.firmwareKnown,
		changedSinceStart: changedSinceStart(scan.files.filter((f) => boot.walkedFiles.has(f.path)), model),
	};
}

export function changedSinceStart(files: ReadonlyArray<ScannedFile>, model: unknown): Array<string> {
	const state = (model as { state?: { time?: string | null; upTime?: number } } | null)?.state;
	const now = state?.time ? new Date(state.time).getTime() : NaN;
	if (!Number.isFinite(now) || typeof state?.upTime !== "number") return [];
	const start = now - state.upTime * 1000 + 60_000;
	return files.filter((f) => f.modified !== null && new Date(f.modified).getTime() > start).map((f) => f.path);
}

