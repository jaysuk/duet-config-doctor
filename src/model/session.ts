/**
 * The last scan, kept while DWC is open (so leaving the page does not lose it), and a counts-only
 * summary of it in the browser for the widget. No file contents are stored.
 */

import { ref, shallowRef } from "vue";

import type { Analysis } from "./analyze";
import { LS_LAST_SCAN } from "./constants";
import { countBySeverity, type Counts, type Finding } from "./findings";
import type { IgnoreList } from "./ignore";

export interface Summary { time: string; counts: Counts; files: number; partial: boolean }

function load(): Summary | null {
	try {
		const data = JSON.parse(localStorage.getItem(LS_LAST_SCAN) ?? "null") as Summary | null;
		return data && typeof data.time === "string" && data.counts ? data : null;
	} catch {
		return null;
	}
}

export const lastAnalysis = shallowRef<Analysis | null>(null);
/** Null until it has been read from the machine. */
export const sessionIgnoreList = shallowRef<IgnoreList | null>(null);
export const sessionIgnoreCorrupt = ref(false);
export const lastSummary = ref<Summary | null>(load());

export function rememberSummary(analysis: Analysis, shown: ReadonlyArray<Finding>): void {
	lastSummary.value = { time: analysis.time, counts: countBySeverity(shown), files: analysis.filesScanned, partial: analysis.partial };
	try {
		localStorage.setItem(LS_LAST_SCAN, JSON.stringify(lastSummary.value));
	} catch { /* storage disabled */ }
}

export function resetSession(): void {
	lastAnalysis.value = null;
	lastSummary.value = null;
	sessionIgnoreList.value = null;
	sessionIgnoreCorrupt.value = false;
}
