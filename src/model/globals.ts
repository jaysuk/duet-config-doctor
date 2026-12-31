/**
 * Whether each global exists by the time it is used: follows config.g and the files it runs in order, then
 * every other file from the globals start-up leaves behind. Following one file is dwc-gcode-core's
 * `traceVariables`; this adds the calls between files. Anything not certain counts as fine.
 */

import {
	forgetConditions, forgetMissing, globalsKey, parseAssignment, parseExpression, traceVariables, UNKNOWN_GLOBALS,
	type ExprNode, type GcodeDocument, type GlobalsState, type Project, type ProjectCall, type VariableSite, type VariableStatus,
} from "dwc-gcode-core";

export const GLOBAL_TOO_EARLY_RULE = "globals/used-too-early";
export const GLOBAL_MAY_NOT_EXIST_RULE = "globals/may-not-exist";

export interface GlobalProblem {
	rule: typeof GLOBAL_TOO_EARLY_RULE | typeof GLOBAL_MAY_NOT_EXIST_RULE;
	file: string;
	/** 0-based. */
	line: number;
	message: string;
}

const MAX_DEPTH = 10;
const canonical = (path: string): string => path.replace(/\\/g, "/").replace(/^\d+:/, "").replace(/^\/+/, "").toLowerCase();

interface Seen { file: string; site: VariableSite; statuses: Set<VariableStatus> }

export interface Followed {
	problems: Array<GlobalProblem>;
	/** Whether a line of commands (0-based) can't run with the files now on the card, whatever globals there are. */
	neverRuns: (file: string, line: number) => boolean;
}

/** `isPresent` says whether a file (canonical path) is on the card; null when that isn't known. */
export function followFiles(project: Project, isPresent: (canonical: string) => boolean | null): Followed {
	const docs = new Map<string, { path: string; doc: GcodeDocument }>();
	for (const [path, { doc }] of project.files) if (doc !== null && "blocks" in doc) docs.set(canonical(path), { path, doc });
	const config = docs.get("sys/config.g");
	if (config === undefined) return { problems: [], neverRuns: () => false };

	const callsAt = new Map<string, Array<ProjectCall>>();
	const called = new Set<string>();
	for (const call of project.calls) {
		if (call.via === "M581") continue; // names the file a trigger runs later
		const key = `${call.from.file}\n${call.from.line}`;
		callsAt.set(key, [...callsAt.get(key) ?? [], call]);
		if (call.resolved && canonical(call.from.file) !== call.to) called.add(call.to);
	}

	const set = new Set<string>();
	const values = new Map<string, Array<ExprNode>>();
	for (const { doc } of docs.values()) for (const line of doc.lines) {
		if (line.meta === "set") {
			const name = /\bset\s+global\.(\w+)/i.exec(line.raw)?.[1];
			if (name !== undefined) set.add(name);
		} else if (line.meta === "global") {
			const a = parseAssignment(line.raw);
			if (a !== null) values.set(a.name, [...values.get(a.name) ?? [], parseExpression(a.expression).ast]);
		}
	}

	const fileCheck = (node: ExprNode): boolean | null => {
		if (node.type !== "call" || node.name !== "fileexists" || node.args.length !== 1) return null;
		const [name] = node.args;
		return name.type === "string" && /^(\d+:)?\//.test(name.value) ? isPresent(canonical(name.value)) : null;
	};
	/** `global on = fileexists("...")` that no file changes afterwards: what it holds follows from the card. */
	const flags = new Map<string, boolean>();
	for (const [name, given] of values) {
		const answers = new Set(given.map(fileCheck));
		const [answer] = answers;
		if (!set.has(name) && answers.size === 1 && answer !== null) flags.set(name, answer);
	}
	const knownCondition = (node: ExprNode): boolean | null => {
		if (node.type === "path" && node.root === "global" && node.segments.length === 2 && typeof node.segments[1] === "string") return flags.get(node.segments[1]) ?? null;
		return fileCheck(node);
	};

	const memo = new Map<string, GlobalsState | null>();
	const visited = new Set<string>();
	/** Runs a file, noting what it finds in `seen` (null: only find out what it leaves behind). */
	function run(key: string, globals: GlobalsState, stack: ReadonlyArray<string>, seen: Map<string, Seen> | null, pass: string): GlobalsState | null {
		const file = docs.get(key);
		if (file === undefined || stack.includes(key) || stack.length >= MAX_DEPTH) return forgetMissing(globals);
		// The callers above matter only where a file runs itself again.
		const id = JSON.stringify([key, seen === null ? "" : pass, globalsKey(globals), stack.length > 1 ? stack : ""]);
		const before = memo.get(id);
		if (before !== undefined) return before;
		if (seen !== null) visited.add(key);

		const { sites, exit } = traceVariables(file.doc, {
			globals,
			knownCondition,
			afterCommands: (line, now, final) => {
				for (const call of callsAt.get(`${file.path}\n${line}`) ?? []) {
					if (call.dynamic) now = forgetMissing(now);
					else if (!call.resolved) now = isPresent(call.to) === false ? now : forgetMissing(now);
					else {
						const after = run(call.to, now, [...stack, key], final ? seen : null, pass);
						if (after === null) return null;
						now = after;
					}
				}
				// Runs a file that can't be told from the line: a computed tool, or the loaded filament's macros.
				const unseen = file.doc.lines[line].commands.some((c) => (c.letter === "T" && c.params.length > 0 && c.number === null)
					|| c.code === "M703" || ((c.code === "M701" || c.code === "M702") && !c.params.some((p) => p.letter === "S")));
				return unseen ? forgetMissing(now) : now;
			},
		});
		if (seen !== null) {
			for (const site of sites) {
				if (site.scope !== "global" || !site.reachable) continue;
				const at = `${key}\n${site.start}`;
				const entry = seen.get(at) ?? { file: file.path, site, statuses: new Set() };
				entry.statuses.add(site.status);
				seen.set(at, entry);
			}
		}
		memo.set(id, exit);
		return exit;
	}

	const starting = new Map<string, Seen>();
	const startUpFiles = new Set<string>();
	const startUp = run("sys/config.g", { known: new Map(), others: "undefined" }, [], starting, "start");
	for (const { file } of starting.values()) startUpFiles.add(file);

	const later = new Map<string, Seen>();
	// By the time these files run, a global that any file sets may no longer be what start-up tested.
	let globals = forgetConditions(startUp ?? UNKNOWN_GLOBALS, set);
	// In SBC mode this runs straight after config.g.
	if (docs.has("sys/dsf-config.g")) globals = forgetConditions(run("sys/dsf-config.g", globals, [], later, "later") ?? UNKNOWN_GLOBALS, set);
	// daemon.g runs by itself, over and over, so what it creates is there soon after start-up. It often never ends.
	const daemon = new Map<string, Seen>();
	run("sys/daemon.g", globals, [], daemon, "daemon");
	const known = new Map(globals.known);
	for (const { site } of daemon.values()) if (site.role === "declare") known.set(site.name, "defined");
	globals = { ...globals, known };
	for (const [at, entry] of daemon) later.set(at, entry);

	const roots = [...docs.keys()].filter((key) => !visited.has(key) && !called.has(key));
	for (const key of roots) run(key, globals, [], later, "later");
	for (const key of docs.keys()) if (!visited.has(key)) run(key, globals, [], later, "later"); // files that only run each other

	const created = new Map(project.symbols.filter((s) => s.type === "global").map((s) => [s.id, s.definitions]));
	const problems: Array<GlobalProblem> = [];
	const reported = new Set<string>();
	const report = (rule: GlobalProblem["rule"], { file, site }: Seen, why: (where: string, atStart: boolean) => string): void => {
		const places = created.get(site.name) ?? [];
		if (places.length === 0) return; // no file creates it: project/undefined-symbol says so
		const once = `${file}\n${site.name}`;
		if (reported.has(once)) return;
		reported.add(once);
		const atStart = places.filter((p) => startUpFiles.has(p.file));
		const shown = [...new Set((atStart.length > 0 ? atStart : places).map((p) => `${p.file} line ${p.line + 1}`))];
		const where = shown.slice(0, 2).join(" and ") + (shown.length > 2 ? ` and ${shown.length - 2} more` : "");
		problems.push({ rule, file, line: site.line, message: `global.${site.name} ${why(where, atStart.length > 0)}` });
	};
	const uses = (from: Map<string, Seen>): Array<Seen> => [...from.values()].filter((s) => s.site.role === "use" || s.site.role === "set")
		.sort((a, b) => a.site.start - b.site.start);
	const maybe = (where: string, atStart: boolean): string => (atStart
		? `may not exist here: at start-up it is only created under a condition (${where})`
		: `may not exist here: it is not created at start-up, only by ${where}`);

	for (const s of uses(starting)) {
		if (s.statuses.has("undefined")) report(GLOBAL_TOO_EARLY_RULE, s, (where) => `is used at start-up before it is created (${where})`);
	}
	for (const s of uses(starting)) if (s.statuses.has("maybe")) report(GLOBAL_MAY_NOT_EXIST_RULE, s, maybe);
	// A file can be run in several ways. It is only reported when none of them has the global for certain.
	for (const s of uses(later)) {
		if (!s.statuses.has("defined") && !s.statuses.has("unknown")) report(GLOBAL_MAY_NOT_EXIST_RULE, s, maybe);
	}

	const linesRun = new Map<string, Set<number>>();
	const neverRuns = (path: string, line: number): boolean => {
		const file = docs.get(canonical(path));
		if (file === undefined) return false;
		let ran = linesRun.get(path);
		if (ran === undefined) {
			const lines = new Set<number>();
			linesRun.set(path, ran = lines);
			traceVariables(file.doc, { knownCondition, afterCommands: (at, now) => { lines.add(at); return forgetMissing(now); } });
		}
		return !ran.has(line);
	};
	return { problems, neverRuns };
}
