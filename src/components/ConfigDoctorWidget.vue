<template>
	<v-card class="h-100 d-flex flex-column" variant="flat">
		<v-card-text class="flex-grow-1">
			<div class="d-flex align-center ga-2 mb-2">
				<v-icon>mdi-stethoscope</v-icon>
				<strong>{{ t("widget.title") }}</strong>
			</div>
			<div v-if="!lastSummary">{{ t("widget.none") }}</div>
			<template v-else>
				<div>{{ t("summary.counts", lastSummary.counts) }}</div>
				<div class="text-caption">
					{{ t("summary.files", { count: lastSummary.files }) }}.
					{{ t("summary.time", { time: new Date(lastSummary.time).toLocaleString() }) }}.
				</div>
				<div v-if="lastSummary.partial" class="text-caption font-weight-bold">{{ t("summary.partial") }}</div>
			</template>
		</v-card-text>
		<v-card-actions>
			<v-btn color="primary" variant="tonal" data-testid="open" @click="open">{{ t("widget.open") }}</v-btn>
		</v-card-actions>
	</v-card>
</template>

<script setup lang="ts">
import { useRouter } from "vue-router";

import { ROUTE_PATH } from "../model/constants";
import { lastSummary } from "../model/session";
import { t } from "./text";

const router = useRouter();
function open(): void {
	void router.push(ROUTE_PATH);
}
</script>
