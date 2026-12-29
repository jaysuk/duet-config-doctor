/** The shape of a finding, and the pure grouping, filtering and counting done on a list of them. */

export type Severity = "error" | "warning" | "info" | "hint";
export const SEVERITIES: ReadonlyArray<Severity> = ["error", "warning", "info", "hint"];

export interface Finding {
	id: string;
	rule: string;
	severity: Severity;
	category: string;
	message: string;
	/** Path on the machine. */
	file: string;
	/** 1-based. */
	line: number;
	/** The offending line, with secrets masked. */
	snippet: string;
	/** The rule's own description, from dwc-gcode-core. */
	description: string;
	/** Set when files were not read, so "not defined" or "missing" may be wrong. */
	unreliable: boolean;
	/** Set when the line only runs under a condition. */
	conditional: boolean;
}

export interface Filter {
	severity: ReadonlyArray<Severity>;
	category: string;
	file: string;
	text: string;
}

export const NO_FILTER: Filter = { severity: [], category: "", file: "", text: "" };

export function filterFindings(findings: ReadonlyArray<Finding>, filter: Filter): Array<Finding> {
	const needle = filter.text.trim().toLowerCase();
	return findings.filter((f) =>
		(filter.severity.length === 0 || filter.severity.includes(f.severity))
		&& (filter.category === "" || f.category === filter.category)
		&& (filter.file === "" || f.file === filter.file)
		&& (needle === "" || [f.message, f.snippet, f.file, f.rule].some((s) => s.toLowerCase().includes(needle))));
}

export interface RuleGroup { key: string; rule: string; items: Array<Finding> }
export interface FileGroup { file: string; rules: Array<RuleGroup> }
export interface SeverityGroup { severity: Severity; count: number; files: Array<FileGroup> }

export function sortFindings(findings: ReadonlyArray<Finding>): Array<Finding> {
	return [...findings].sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity)
		|| a.file.localeCompare(b.file) || a.line - b.line || a.rule.localeCompare(b.rule));
}

/** By severity, then file, with repeats of one rule in a file collected together. */
export function groupFindings(findings: ReadonlyArray<Finding>): Array<SeverityGroup> {
	const out: Array<SeverityGroup> = [];
	for (const f of sortFindings(findings)) {
		let severity = out.find((g) => g.severity === f.severity);
		if (severity === undefined) out.push(severity = { severity: f.severity, count: 0, files: [] });
		severity.count++;
		let file = severity.files.find((g) => g.file === f.file);
		if (file === undefined) severity.files.push(file = { file: f.file, rules: [] });
		let rule = file.rules.find((g) => g.rule === f.rule);
		if (rule === undefined) file.rules.push(rule = { key: `${f.severity}|${f.file}|${f.rule}`, rule: f.rule, items: [] });
		rule.items.push(f);
	}
	return out;
}

export type Counts = Record<Severity, number>;

export function countBySeverity(findings: ReadonlyArray<Finding>): Counts {
	const counts: Counts = { error: 0, warning: 0, info: 0, hint: 0 };
	for (const f of findings) counts[f.severity]++;
	return counts;
}
