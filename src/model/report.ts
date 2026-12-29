/** The scan as Markdown, for a forum post or a support request. Everything in it is already masked. */

import type { Analysis } from "./analyze";
import { countBySeverity, groupFindings, type Finding } from "./findings";

export type Translate = (key: string, named?: Record<string, unknown>) => string;

const cell = (s: string): string => s.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

/** Inline code that survives backticks in the text. */
function code(s: string): string {
	const ticks = "`".repeat(Math.max(0, ...(s.match(/`+/g) ?? []).map((m) => m.length)) + 1);
	const pad = s.startsWith("`") || s.endsWith("`") ? " " : "";
	return `${ticks}${pad}${s}${pad}${ticks}`;
}

export function buildMarkdown(analysis: Analysis, shown: ReadonlyArray<Finding>, ignoredCount: number, t: Translate): string {
	const counts = countBySeverity(shown);
	const out: Array<string> = [`# ${t("report.title")}`, ""];
	out.push(`- ${t("report.time", { time: analysis.time })}`);
	out.push(`- ${t("summary.files", { count: analysis.filesScanned })}`);
	out.push(`- ${t("summary.firmware", { version: analysis.firmwareVersion })}${analysis.firmwareKnown ? "" : ` (${t("summary.firmwareAssumed")})`}`);
	out.push(`- ${t("summary.counts", counts)}`);
	if (ignoredCount > 0) out.push(`- ${t("report.ignored", { count: ignoredCount })}`);
	if (analysis.partial) out.push(`- ${t("summary.partial")}`);
	out.push("", `## ${t("tabs.findings")}`, "");

	if (shown.length === 0) out.push(t("findings.clean"), "");
	for (const severity of groupFindings(shown)) {
		out.push(`### ${t(`severity.${severity.severity}`)} (${severity.count})`, "");
		for (const file of severity.files) {
			out.push(`#### ${file.file}`, "");
			for (const rule of file.rules) {
				for (const f of rule.items) {
					out.push(`- ${f.line}: ${f.message || t("findings.hidden")} (${f.rule})${f.unreliable ? ` - ${t("findings.unreliable")}` : ""}`);
					if (f.snippet !== "") out.push(`  ${code(f.snippet)}`);
				}
			}
			out.push("");
		}
	}

	out.push(`## ${t("tabs.comparison")}`, "", t("comparison.intro"), "");
	if (analysis.rows.length === 0) {
		out.push(t("comparison.empty"), "");
	} else {
		out.push(`| ${["item", "configured", "reported", "result", "source"].map((k) => t(`comparison.${k}`)).join(" | ")} |`, "| --- | --- | --- | --- | --- |");
		for (const r of analysis.rows) {
			const result = r.why ? `${t("comparison.skipped")}: ${t(`comparison.why.${r.why}`)}` : t(`comparison.${r.status}`);
			const name = `${t(`comparison.field.${r.field}`)} ${r.target}`.trim();
			out.push(`| ${[name, r.configured, r.reported, result, `${r.file}:${r.line + 1}`].map(cell).join(" | ")} |`);
		}
		out.push("");
	}

	if (analysis.skipped.length > 0) {
		out.push(`## ${t("skipped.title")}`, "");
		for (const s of analysis.skipped) out.push(`- ${s.path}: ${t(`skipped.reason.${s.reason}`)}`);
		out.push("");
	}
	return out.join("\n");
}
