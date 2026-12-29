import { describe, expect, it } from "vitest";

import { analyze } from "../model/analyze";
import { countBySeverity, filterFindings, groupFindings, NO_FILTER } from "../model/findings";
import { buildMarkdown } from "../model/report";
import { BROKEN, corexyModel, scanCard } from "./fixtures";

const t = (key: string) => key;

describe("findings and report", () => {
	it("groups by severity then file then rule, and filters", async () => {
		const a = analyze(await scanCard(BROKEN), corexyModel());
		const groups = groupFindings(a.findings);
		expect(groups[0].severity).toBe("error");
		expect(groups[0].files[0].rules.find((r) => r.rule === "project/undefined-symbol")!.items.length).toBe(3);
		expect(countBySeverity(a.findings).error).toBe(a.findings.length);
		expect(filterFindings(a.findings, { ...NO_FILTER, text: "MISSING.G" })).toHaveLength(1);
		expect(filterFindings(a.findings, { ...NO_FILTER, severity: ["warning"] })).toEqual([]);
		expect(filterFindings(a.findings, { ...NO_FILTER, category: "syntax" })).toHaveLength(1);
	});

	it("exports findings, comparison and skipped files with secrets masked", async () => {
		const a = analyze(await scanCard({ ...BROKEN, "0:/sys/x.g": "G4" }, { fail: ["0:/sys/x.g"] }), corexyModel());
		const md = buildMarkdown(a, a.findings, 2, t);
		expect(md).toContain("`M98 P\"missing.g\"`");
		expect(md).toContain("0:/sys/x.g");
		expect(md).toContain("report.ignored");
		expect(md).toContain("comparison.differs");
		expect(md).not.toContain("s3cr3tPassw0rd");
		expect(md).not.toContain("HomeNet");
	});

	it("says a clean result only covers what was checked", async () => {
		const a = analyze(await scanCard({ "0:/sys/config.g": "G90" }), corexyModel());
		expect(buildMarkdown(a, [], 0, t)).toContain("findings.clean");
	});
});
