<template>
	<div data-testid="summary">
		<div class="d-flex flex-wrap ga-2 my-2">
			<v-chip v-for="s in SEVERITIES" :key="s" :color="s === 'hint' ? 'info' : s" variant="tonal">
				{{ t(`severity.${s}`) }}: {{ counts[s] }}
			</v-chip>
		</div>
		<div class="text-body-2">
			{{ t("summary.files", { count: analysis.filesScanned }) }}.
			{{ t("summary.firmware", { version: analysis.firmwareVersion }) }}<template v-if="!analysis.firmwareKnown"> ({{ t("summary.firmwareAssumed") }})</template>.
			{{ t("summary.time", { time: new Date(analysis.time).toLocaleString() }) }}.
		</div>
		<v-alert v-if="analysis.filesScanned === 0" type="info" variant="tonal" density="compact" class="mt-2">{{ t("summary.noFiles") }}</v-alert>
		<v-alert v-if="analysis.cancelled" type="warning" variant="tonal" density="compact" class="mt-2">{{ t("summary.cancelled") }}</v-alert>
		<v-alert v-if="analysis.partial" type="warning" variant="tonal" density="compact" class="mt-2">{{ t("summary.partial") }}</v-alert>
		<v-alert v-if="!analysis.hasConfig" type="warning" variant="tonal" density="compact" class="mt-2">{{ t("summary.noConfig") }}</v-alert>
		<v-alert v-if="analysis.changedSinceStart.length" type="info" variant="tonal" density="compact" class="mt-2">
			{{ t("summary.changed", { files: analysis.changedSinceStart.join(", ") }) }}
		</v-alert>
		<details v-if="analysis.skipped.length" open class="mt-2">
			<summary>{{ t("skipped.title", { count: analysis.skipped.length }) }}</summary>
			<div v-for="s in analysis.skipped" :key="s.path" class="text-caption path">
				{{ s.path }}: {{ t(`skipped.reason.${s.reason}`) }}<template v-if="s.detail"> ({{ s.detail }})</template>
			</div>
		</details>
		<details v-if="analysis.ignoredFiles.length" class="mt-2">
			<summary>{{ t("skipped.other", { count: analysis.ignoredFiles.length }) }}</summary>
			<div v-for="path in analysis.ignoredFiles" :key="path" class="text-caption path">{{ path }}</div>
		</details>
	</div>
</template>

<script setup lang="ts">
import type { Analysis } from "../model/analyze";
import { SEVERITIES, type Counts } from "../model/findings";
import { t } from "./text";

defineProps<{ analysis: Analysis; counts: Counts }>();
</script>

<style scoped>
.path { overflow-wrap: anywhere; }
</style>
