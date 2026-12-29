<template>
	<div>
		<v-alert type="info" variant="tonal" density="compact">{{ t("comparison.intro") }}</v-alert>
		<v-alert v-if="rows.length === 0" type="info" variant="tonal" class="mt-3">{{ t("comparison.empty") }}</v-alert>
		<template v-else>
			<div class="d-flex flex-wrap align-center ga-3 mt-2">
				<span class="text-body-2" data-testid="totals">{{ t("comparison.totals", totals) }}</span>
				<v-switch v-model="showMatches" :label="t('comparison.showMatches')" color="primary" density="compact" hide-details />
			</div>
			<v-alert v-if="totals.differs === 0" type="success" variant="tonal" density="compact" class="mb-2">{{ t("comparison.allMatch") }}</v-alert>
			<v-card v-for="row in visible" :key="`${row.field}:${row.target}`" variant="outlined" class="mt-1 pa-2" data-testid="row">
				<div class="d-flex flex-wrap align-center ga-2">
					<v-icon :color="look[row.status].color" size="small">{{ look[row.status].icon }}</v-icon>
					<strong>{{ t(`comparison.field.${row.field}`) }} {{ row.target }}</strong>
					<span class="text-caption">{{ t(`comparison.${row.status}`) }}</span>
				</div>
				<div class="text-body-2 values">
					<span v-if="row.configured">{{ t("comparison.configured") }}: {{ row.configured }}. </span>
					<span v-if="row.reported">{{ t("comparison.reported") }}: {{ row.reported }}.</span>
				</div>
				<div v-if="row.why" class="text-caption">{{ t(`comparison.why.${row.why}`) }}</div>
				<div class="text-caption values">{{ t("comparison.source") }} {{ row.file }}:{{ row.line + 1 }}</div>
				<div v-if="row.status === 'differs' && row.alsoIn.length" class="text-caption values">
					{{ t("comparison.alsoIn", { files: row.alsoIn.join(", ") }) }}
				</div>
			</v-card>
		</template>
	</div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";

import type { Row, Status } from "../model/compare";
import { t } from "./text";

const props = defineProps<{ rows: Array<Row> }>();
const showMatches = ref(false);

const look: Record<Status, { icon: string; color: string }> = {
	match: { icon: "mdi-check-circle", color: "success" },
	differs: { icon: "mdi-not-equal-variant", color: "warning" },
	skipped: { icon: "mdi-help-circle-outline", color: "info" },
};
const ORDER: Array<Status> = ["differs", "skipped", "match"];

const totals = computed(() => ({
	match: props.rows.filter((r) => r.status === "match").length,
	differs: props.rows.filter((r) => r.status === "differs").length,
	skipped: props.rows.filter((r) => r.status === "skipped").length,
}));
const visible = computed(() => props.rows
	.filter((r) => showMatches.value || r.status !== "match")
	.sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status)));
</script>

<style scoped>
.values { overflow-wrap: anywhere; }
</style>
