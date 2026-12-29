<template>
	<AboutPanel :plugin-id="PLUGIN_MANIFEST_ID" :title="t('title')" :description="t('about.description')" :model="machine.model"
		:repo="DOCS_URL" :docs-url="DOCS_URL" :docs-label="t('about.docs')"
		:update-available="update?.updateAvailable ?? false" :latest-version="update?.latestVersion"
		:checking="checking" :applying="applying" :pending-reload="pendingReload" :auto-check="checksEnabled"
		:extra-actions="extraActions"
		@check-update="checkNow" @apply-update="updateNow" @toggle-auto-check="onToggleChecks" />
</template>

<script setup lang="ts">
import { computed, ref } from "vue";

import { AboutPanel, buildReport, copyReport, type AboutExtraAction } from "dwc-plugin-runtime";

import { useMachineStore } from "@/stores/machine";
import { LogLevel, useUiStore } from "@/stores/ui";

import { DOCS_URL, PLUGIN_MANIFEST_ID } from "../model/constants";
import { lastSummary } from "../model/session";
import {
	applying, applyUpdateNow, checking, pendingReload, runUpdateCheck, setUpdateChecksEnabled, updateChecksEnabled,
	updateState as update,
} from "../model/updateCheck";
import { t } from "./text";

const machine = useMachineStore();
const checksEnabled = ref(updateChecksEnabled());
function checkNow(): void { void runUpdateCheck({ force: true }); }
function updateNow(): void { void applyUpdateNow(); }
function onToggleChecks(value: boolean | null): void {
	const on = value === true;
	checksEnabled.value = on;
	setUpdateChecksEnabled(on);
	if (on) void runUpdateCheck({ force: true });
}

async function copyDiagnostics(): Promise<void> {
	// Counts only: config file contents never go into a diagnostic report.
	const ok = await copyReport(buildReport({ pluginId: PLUGIN_MANIFEST_ID, model: machine.model, state: { lastScan: lastSummary.value } }));
	useUiStore().makeNotification(ok ? LogLevel.success : LogLevel.warning, t("title"), t(ok ? "about.copied" : "about.copyFailed"));
}

const extraActions = computed<Array<AboutExtraAction>>(() => [
	{ label: t("about.copyDiagnostics"), icon: "mdi-content-copy", onClick: () => { void copyDiagnostics(); } },
]);
</script>
