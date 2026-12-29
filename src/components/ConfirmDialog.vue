<template>
	<v-dialog :model-value="request !== null" max-width="480" @update:model-value="(v: boolean) => { if (!v) emit('cancel'); }">
		<v-card v-if="request" data-testid="dialog">
			<v-card-title class="text-wrap">{{ request.title }}</v-card-title>
			<v-card-text>{{ request.text }}</v-card-text>
			<v-card-actions class="flex-wrap justify-end ga-2">
				<v-btn data-testid="dialog-cancel" @click="emit('cancel')">{{ t("ignoreDialog.cancel") }}</v-btn>
				<v-btn v-for="(action, i) in request.actions" :key="action.label" color="primary" variant="tonal"
					:data-testid="`dialog-action-${i}`" @click="action.run()">{{ action.label }}</v-btn>
			</v-card-actions>
		</v-card>
	</v-dialog>
</template>

<script setup lang="ts">
import { t } from "./text";

export interface ConfirmRequest { title: string; text: string; actions: Array<{ label: string; run: () => void }> }

defineProps<{ request: ConfirmRequest | null }>();
const emit = defineEmits<{ cancel: [] }>();
</script>
