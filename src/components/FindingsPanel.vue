<template>
	<div>
		<v-row dense>
			<v-col cols="12" sm="6" md="3">
				<v-select v-model="filter.severity" :items="severityItems" :label="t('filter.severity')" multiple chips
					clearable density="compact" variant="outlined" hide-details />
			</v-col>
			<v-col cols="12" sm="6" md="3">
				<v-select v-model="filter.category" :items="categoryItems" :label="t('filter.category')" clearable
					density="compact" variant="outlined" hide-details />
			</v-col>
			<v-col cols="12" sm="6" md="3">
				<v-select v-model="filter.file" :items="fileItems" :label="t('filter.file')" clearable density="compact"
					variant="outlined" hide-details />
			</v-col>
			<v-col cols="12" sm="6" md="3">
				<v-text-field v-model="filter.text" :label="t('filter.text')" clearable density="compact" variant="outlined"
					hide-details prepend-inner-icon="mdi-magnify" />
			</v-col>
		</v-row>

		<v-alert v-if="findings.length === 0" type="info" variant="tonal" class="mt-3" data-testid="clean">
			{{ t("findings.clean") }}
			<div class="mt-1">{{ t("findings.cleanDetail", { count: filesScanned, version: firmwareVersion }) }}</div>
		</v-alert>
		<v-alert v-else-if="groups.length === 0" type="info" variant="tonal" class="mt-3">{{ t("findings.noneMatch") }}</v-alert>

		<section v-for="group in groups" :key="group.severity" class="mt-4">
			<h3 class="text-subtitle-1 d-flex align-center ga-2">
				<v-icon :color="severityColor(group.severity)">{{ severityIcon(group.severity) }}</v-icon>
				{{ t(`severity.${group.severity}`) }} ({{ group.count }})
			</h3>
			<div v-for="file in group.files" :key="file.file" class="mt-2">
				<div class="text-body-2 font-weight-bold file-name">{{ file.file }}</div>
				<div v-for="rule in file.rules" :key="rule.key">
					<v-card v-for="finding in visible(rule)" :key="finding.id" variant="outlined" class="mt-1 pa-2" data-testid="finding">
						<div class="d-flex flex-wrap align-start ga-2">
							<div class="flex-grow-1 finding-body">
								<div class="text-body-2">
									<span class="font-weight-medium">{{ t("findings.line", { line: finding.line }) }}:</span>
									{{ finding.message || t("findings.hidden") }}
								</div>
								<code v-if="finding.snippet" class="snippet">{{ finding.snippet }}</code>
								<div class="text-caption">
									{{ t(`severityOne.${finding.severity}`) }} - {{ finding.rule }}
									<span v-if="finding.conditional"> - {{ t("findings.conditional") }}</span>
									<span v-if="finding.unreliable" class="font-weight-bold"> - {{ t("findings.unreliable") }}</span>
								</div>
							</div>
							<v-btn size="small" variant="text" prepend-icon="mdi-eye-off-outline" :disabled="busy" data-testid="ignore"
								@click="emit('ignore', finding)">{{ t("findings.ignore") }}</v-btn>
						</div>
						<details class="text-caption">
							<summary>{{ t("findings.rule") }}</summary>
							<div v-if="finding.description">{{ finding.description }}</div>
							<div class="mt-1"><strong>{{ t("findings.why") }}:</strong> {{ why(finding.rule) }}</div>
						</details>
					</v-card>
					<v-btn v-if="rule.items.length > 1" size="small" variant="text" data-testid="more" @click="toggle(rule.key)">
						{{ expanded.has(rule.key) ? t("findings.fewer") : t("findings.more", { count: rule.items.length - 1 }) }}
					</v-btn>
				</div>
			</div>
		</section>
	</div>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from "vue";

import { filterFindings, groupFindings, SEVERITIES, type Filter, type Finding, type RuleGroup, type Severity } from "../model/findings";
import { t } from "./text";

const props = defineProps<{ findings: Array<Finding>; filesScanned: number; firmwareVersion: string; busy: boolean }>();
const emit = defineEmits<{ ignore: [finding: Finding] }>();

const filter = reactive<Filter>({ severity: [], category: "", file: "", text: "" });
const expanded = ref(new Set<string>());

const groups = computed(() => groupFindings(filterFindings(props.findings, {
	severity: filter.severity, category: filter.category ?? "", file: filter.file ?? "", text: filter.text ?? "",
})));
const severityItems = computed(() => SEVERITIES.map((value) => ({ value, title: t(`severity.${value}`) })));
const categoryItems = computed(() => [...new Set(props.findings.map((f) => f.category))].sort().map((value) => ({ value, title: t(`category.${value}`) })));
const fileItems = computed(() => [...new Set(props.findings.map((f) => f.file))].sort());

const visible = (rule: RuleGroup): Array<Finding> => (expanded.value.has(rule.key) ? rule.items : rule.items.slice(0, 1));
function toggle(key: string): void {
	const next = new Set(expanded.value);
	if (!next.delete(key)) next.add(key);
	expanded.value = next;
}
const why = (rule: string): string => t(`why.${rule.replace("/", "_")}`);
const severityColor = (s: Severity): string => (s === "hint" ? "info" : s);
const severityIcon = (s: Severity): string => ({ error: "mdi-alert-circle", warning: "mdi-alert", info: "mdi-information", hint: "mdi-lightbulb-outline" })[s];
</script>

<style scoped>
.file-name, .snippet { overflow-wrap: anywhere; }
.snippet { display: block; white-space: pre-wrap; }
.finding-body { min-width: 200px; }
</style>
