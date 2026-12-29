<template>
	<div>
		<v-alert v-if="!list" type="info" variant="tonal">{{ t("ignored.notLoaded") }}</v-alert>
		<v-alert v-else-if="list.rules.length === 0 && list.occurrences.length === 0" type="info" variant="tonal">{{ t("ignored.empty") }}</v-alert>
		<template v-else>
			<template v-if="list.rules.length">
				<h3 class="text-subtitle-1">{{ t("ignored.rules") }}</h3>
				<v-card v-for="rule in list.rules" :key="rule" variant="outlined" class="mt-1 pa-2 d-flex flex-wrap align-center ga-2">
					<div class="flex-grow-1">
						<div>{{ rule }}</div>
						<div class="text-caption">{{ t("ignored.matches", { count: hidden.filter((f) => f.rule === rule).length }) }}</div>
					</div>
					<v-btn size="small" variant="text" prepend-icon="mdi-eye-outline" :disabled="busy" data-testid="restore"
						@click="emit('restoreRule', rule)">{{ t("ignored.restore") }}</v-btn>
				</v-card>
			</template>
			<template v-if="list.occurrences.length">
				<h3 class="text-subtitle-1 mt-3">{{ t("ignored.occurrences") }}</h3>
				<v-card v-for="o in list.occurrences" :key="`${o.rule}|${o.file}|${o.text}`" variant="outlined" class="mt-1 pa-2 d-flex flex-wrap align-center ga-2">
					<div class="flex-grow-1 wrap">
						<div>{{ o.file }}</div>
						<code>{{ o.text }}</code>
						<div class="text-caption">{{ o.rule }}</div>
					</div>
					<v-btn size="small" variant="text" prepend-icon="mdi-eye-outline" :disabled="busy" data-testid="restore"
						@click="emit('restoreOccurrence', o)">{{ t("ignored.restore") }}</v-btn>
				</v-card>
			</template>
		</template>
	</div>
</template>

<script setup lang="ts">
import type { Finding } from "../model/findings";
import type { IgnoreList, Occurrence } from "../model/ignore";
import { t } from "./text";

defineProps<{ list: IgnoreList | null; hidden: Array<Finding>; busy: boolean }>();
const emit = defineEmits<{ restoreRule: [rule: string]; restoreOccurrence: [occurrence: Occurrence] }>();
</script>

<style scoped>
.wrap, code { overflow-wrap: anywhere; }
</style>
