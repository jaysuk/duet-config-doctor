<template>
	<v-container fluid class="pa-2 pa-sm-4">
		<v-card>
			<v-card-title class="d-flex align-center flex-wrap ga-2">
				<v-icon>mdi-stethoscope</v-icon>
				<span>{{ t("title") }}</span>
			</v-card-title>
			<v-card-text>
				<p class="mb-2">{{ t("intro") }}</p>
				<div class="d-flex flex-wrap ga-2">
					<v-btn color="primary" prepend-icon="mdi-magnify-scan" :disabled="!connected || busy" :loading="scanning"
						data-testid="scan" @click="scan">{{ analysis ? t("scan.again") : t("scan.button") }}</v-btn>
					<v-btn v-if="scanning" variant="tonal" data-testid="cancel" @click="cancelRequested = true">{{ t("scan.cancel") }}</v-btn>
					<template v-if="analysis">
						<v-btn variant="tonal" prepend-icon="mdi-content-copy" data-testid="copy" @click="copyMarkdown">{{ t("report.copy") }}</v-btn>
						<v-btn variant="tonal" prepend-icon="mdi-download" data-testid="download" @click="downloadMarkdown">{{ t("report.download") }}</v-btn>
					</template>
				</div>
				<v-alert v-if="!connected" type="warning" variant="tonal" density="compact" class="mt-2">{{ t("scan.disconnected") }}</v-alert>
				<div v-if="scanning" class="mt-2" role="status">
					<v-progress-linear indeterminate />
					<div class="text-caption progress">{{ progressText }}</div>
				</div>
				<v-alert v-if="error" type="error" variant="tonal" class="mt-2">{{ error }}</v-alert>
				<v-alert v-if="storeProblem" type="warning" variant="tonal" density="compact" class="mt-2" data-testid="store-problem">{{ storeProblem }}</v-alert>
				<ScanSummary v-if="analysis" :analysis="analysis" :counts="counts" />
				<div v-else-if="!scanning" class="mt-3">{{ t("scan.empty") }}</div>
			</v-card-text>

			<v-tabs v-model="tab" show-arrows>
				<v-tab value="findings">{{ t("tabs.findings") }}</v-tab>
				<v-tab value="comparison">{{ t("tabs.comparison") }}</v-tab>
				<v-tab value="ignored">{{ t("tabs.ignored") }} ({{ split.ignored.length }})</v-tab>
				<v-tab value="about">{{ t("tabs.about") }}</v-tab>
			</v-tabs>
			<v-divider />
			<v-card-text>
				<template v-if="tab === 'findings'">
					<FindingsPanel v-if="analysis" :findings="split.shown" :files-scanned="analysis.filesScanned"
						:firmware-version="analysis.firmwareVersion" :busy="busy || !connected" @ignore="askIgnore" />
					<div v-else>{{ t("scan.empty") }}</div>
				</template>
				<template v-else-if="tab === 'comparison'">
					<ComparisonPanel v-if="analysis" :rows="analysis.rows" />
					<div v-else>{{ t("scan.empty") }}</div>
				</template>
				<IgnoredPanel v-else-if="tab === 'ignored'" :list="ignoreList" :hidden="split.ignored" :busy="busy || !connected"
					@restore-rule="(rule) => askRestore((list) => restoreRule(list, rule))"
					@restore-occurrence="(o) => askRestore((list) => restoreOccurrence(list, o))" />
				<AboutSection v-else />
			</v-card-text>
		</v-card>
		<ConfirmDialog :request="confirmRequest" @cancel="confirmRequest = null" />
	</v-container>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, shallowRef } from "vue";

import { copyText } from "dwc-plugin-runtime/clipboard";
import { downloadBlob } from "dwc-plugin-runtime/download";

import { useMachineStore } from "@/stores/machine";
import { LogLevel, useUiStore } from "@/stores/ui";

import { analyze } from "../model/analyze";
import { IGNORE_FILE } from "../model/constants";
import { dwcIO } from "../model/dwcIO";
import { countBySeverity, type Finding } from "../model/findings";
import {
	applyIgnoreList, emptyIgnoreList, ignoreOccurrence, ignoreRule, occurrenceOf, restoreOccurrence, restoreRule, type IgnoreList,
} from "../model/ignore";
import { loadIgnoreList, saveIgnoreList } from "../model/ignoreStore";
import { buildMarkdown } from "../model/report";
import { directoriesFrom, errorText, scanMachine } from "../model/scan";
import { lastAnalysis, rememberSummary, sessionIgnoreCorrupt, sessionIgnoreList } from "../model/session";
import AboutSection from "./AboutSection.vue";
import ComparisonPanel from "./ComparisonPanel.vue";
import ConfirmDialog, { type ConfirmRequest } from "./ConfirmDialog.vue";
import FindingsPanel from "./FindingsPanel.vue";
import IgnoredPanel from "./IgnoredPanel.vue";
import ScanSummary from "./ScanSummary.vue";
import { t } from "./text";

const machine = useMachineStore();
const connected = computed(() => !!(machine as unknown as { isConnected?: boolean }).isConnected);

const tab = ref("findings");
const scanning = ref(false);
const saving = ref(false);
const busy = computed(() => scanning.value || saving.value);
const cancelRequested = ref(false);
const progressText = ref("");
const error = ref("");
const storeProblem = ref("");
const analysis = lastAnalysis;
const ignoreList = sessionIgnoreList;
const ignoreCorrupt = sessionIgnoreCorrupt;
const confirmRequest = shallowRef<ConfirmRequest | null>(null);

const split = computed(() => applyIgnoreList(analysis.value?.findings ?? [], ignoreList.value ?? emptyIgnoreList()));
const counts = computed(() => countBySeverity(split.value.shown));

async function readIgnoreList(): Promise<boolean> {
	try {
		const loaded = await loadIgnoreList(dwcIO());
		ignoreList.value = loaded.list;
		ignoreCorrupt.value = loaded.corrupt;
		storeProblem.value = loaded.corrupt ? t("store.corrupt", { file: IGNORE_FILE }) : "";
		return true;
	} catch (e) {
		storeProblem.value = t("store.loadFailed", { file: IGNORE_FILE, error: errorText(e) });
		return false;
	}
}

async function scan(): Promise<void> {
	if (busy.value || !connected.value) return;
	scanning.value = true;
	cancelRequested.value = false;
	error.value = "";
	progressText.value = "";
	try {
		const result = await scanMachine(dwcIO(), directoriesFrom(machine.model), {
			isCancelled: () => cancelRequested.value,
			onProgress: (p) => { progressText.value = t("scan.progress", { done: p.done, current: p.current }); },
		});
		if (!cancelRequested.value) await readIgnoreList();
		progressText.value = t("scan.analysing");
		// Let the message paint before the (synchronous) checks run.
		await nextTick();
		await new Promise((resolve) => setTimeout(resolve, 0));
		const next = analyze(result, machine.model);
		analysis.value = next;
		rememberSummary(next, split.value.shown);
	} catch (e) {
		error.value = t("scan.failed", { error: errorText(e) });
	} finally {
		scanning.value = false;
	}
}

/** Re-read, apply the change, write. A list that turns out to be corrupt is only replaced after asking. */
async function updateIgnoreList(change: (list: IgnoreList) => IgnoreList, replaceCorrupt: boolean): Promise<void> {
	confirmRequest.value = null;
	if (saving.value) return;
	saving.value = true;
	try {
		if (!await readIgnoreList()) return;
		if (ignoreCorrupt.value && !replaceCorrupt) {
			confirmRequest.value = {
				title: t("ignoreDialog.title"), text: t("ignoreDialog.corrupt", { file: IGNORE_FILE }),
				actions: [{ label: t("ignoreDialog.replace"), run: () => { void updateIgnoreList(change, true); } }],
			};
			return;
		}
		const next = change(ignoreList.value ?? emptyIgnoreList());
		try {
			await saveIgnoreList(dwcIO(), next);
		} catch (e) {
			storeProblem.value = t("store.saveFailed", { file: IGNORE_FILE, error: errorText(e) });
			return;
		}
		ignoreList.value = next;
		ignoreCorrupt.value = false;
		storeProblem.value = "";
		if (analysis.value) rememberSummary(analysis.value, split.value.shown);
	} finally {
		saving.value = false;
	}
}

function askIgnore(finding: Finding): void {
	const text = ignoreCorrupt.value ? t("ignoreDialog.corrupt", { file: IGNORE_FILE }) : t("ignoreDialog.text", { file: IGNORE_FILE });
	const run = (change: (list: IgnoreList) => IgnoreList) => () => { void updateIgnoreList(change, ignoreCorrupt.value); };
	confirmRequest.value = {
		title: t("ignoreDialog.title"), text,
		actions: [
			{ label: t("ignoreDialog.one"), run: run((list) => ignoreOccurrence(list, occurrenceOf(finding))) },
			{ label: t("ignoreDialog.rule"), run: run((list) => ignoreRule(list, finding.rule)) },
		],
	};
}

function askRestore(change: (list: IgnoreList) => IgnoreList): void {
	confirmRequest.value = {
		title: t("ignored.restoreTitle"), text: t("ignored.restoreText", { file: IGNORE_FILE }),
		actions: [{ label: t("ignored.restore"), run: () => { void updateIgnoreList(change, false); } }],
	};
}

const markdown = (): string => buildMarkdown(analysis.value!, split.value.shown, split.value.ignored.length, t);

async function copyMarkdown(): Promise<void> {
	const ok = await copyText(markdown());
	useUiStore().makeNotification(ok ? LogLevel.success : LogLevel.warning, t("title"), t(ok ? "report.copied" : "report.copyFailed"));
}

function downloadMarkdown(): void {
	downloadBlob(`config-doctor-${analysis.value!.time.slice(0, 10)}.md`, markdown(), "text/markdown");
}

defineExpose({ scan });
</script>

<style scoped>
.progress { overflow-wrap: anywhere; }
</style>
