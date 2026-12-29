/**
 * The user's ignore list. An ignored occurrence is remembered by rule, file and the line's own text
 * (masked, whitespace collapsed), so it stays ignored when lines move.
 */

import type { Finding } from "./findings";

export interface Occurrence { rule: string; file: string; text: string }
export interface IgnoreList { rules: Array<string>; occurrences: Array<Occurrence> }

export const emptyIgnoreList = (): IgnoreList => ({ rules: [], occurrences: [] });

export function occurrenceOf(finding: Finding): Occurrence {
	return { rule: finding.rule, file: finding.file, text: finding.snippet.replace(/\s+/g, " ").trim() };
}

const keyOf = (o: Occurrence): string => `${o.rule}\n${o.file.toLowerCase()}\n${o.text}`;

/** `corrupt` means the file was there but is not an ignore list; it must not be overwritten unasked. */
export function parseIgnoreList(json: string): { list: IgnoreList; corrupt: boolean } {
	try {
		const data = JSON.parse(json) as { rules?: unknown; occurrences?: unknown };
		if (typeof data !== "object" || data === null || !Array.isArray(data.rules) || !Array.isArray(data.occurrences)) {
			return { list: emptyIgnoreList(), corrupt: true };
		}
		return {
			corrupt: false,
			list: {
				rules: data.rules.filter((r): r is string => typeof r === "string"),
				occurrences: (data.occurrences as Array<Partial<Occurrence> | null>).filter(
					(o): o is Occurrence => !!o && typeof o.rule === "string" && typeof o.file === "string" && typeof o.text === "string"),
			},
		};
	} catch {
		return { list: emptyIgnoreList(), corrupt: true };
	}
}

export function serialiseIgnoreList(list: IgnoreList): string {
	return JSON.stringify({ version: 1, rules: list.rules, occurrences: list.occurrences }, null, "\t");
}

export function ignoreRule(list: IgnoreList, rule: string): IgnoreList {
	return list.rules.includes(rule) ? list : { ...list, rules: [...list.rules, rule] };
}

export function ignoreOccurrence(list: IgnoreList, occurrence: Occurrence): IgnoreList {
	return list.occurrences.some((o) => keyOf(o) === keyOf(occurrence)) ? list : { ...list, occurrences: [...list.occurrences, occurrence] };
}

export function restoreRule(list: IgnoreList, rule: string): IgnoreList {
	return { ...list, rules: list.rules.filter((r) => r !== rule) };
}

export function restoreOccurrence(list: IgnoreList, occurrence: Occurrence): IgnoreList {
	return { ...list, occurrences: list.occurrences.filter((o) => keyOf(o) !== keyOf(occurrence)) };
}

export function applyIgnoreList(findings: ReadonlyArray<Finding>, list: IgnoreList): { shown: Array<Finding>; ignored: Array<Finding> } {
	const rules = new Set(list.rules);
	const keys = new Set(list.occurrences.map(keyOf));
	const shown: Array<Finding> = [];
	const ignored: Array<Finding> = [];
	for (const f of findings) (rules.has(f.rule) || keys.has(keyOf(occurrenceOf(f))) ? ignored : shown).push(f);
	return { shown, ignored };
}
