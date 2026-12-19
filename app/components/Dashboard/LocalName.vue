<template>
	<div class="local-name">
		<form class="dash-field" @submit.prevent="save">
			<span class="dash-field__label">
				<label :for="inputId">{{ t("share.localId") }}</label>
				<UiInfo :label="t('share.localId')" :text="t('share.localIdHint')" />
			</span>
			<div class="dash-field__row">
				<span class="local-name__field ui-input">
					telecat<input
						:id="inputId"
						v-model="draft"
						name="localId"
						type="text"
						inputmode="numeric"
						maxlength="4"
						autocomplete="off"
						:disabled="busy"
						:aria-describedby="statusId"
						:aria-invalid="status.bad || undefined"
						@change="save"
					>.local
				</span>
				<UiIconButton icon="shuffle" variant="solid" :label="t('share.randomId')" :disabled="busy || !loaded" @click="take(randomFree(1)[0]!)" />
			</div>
			<p :id="statusId" class="ui-hint" :class="{ 'share-error': status.bad }" role="status">
				{{ status.text }}
			</p>
		</form>
		<div v-if="loaded" class="local-name__ids">
			<span class="ui-hint">{{ t("share.freeIds") }}</span>
			<button v-for="id in free" :key="id" type="button" class="ui-btn ui-btn--small" :disabled="busy" @click="take(id)">
				{{ id }}
			</button>
		</div>
		<p v-if="loaded" class="ui-hint">
			{{ used.length ? t("share.usedIds", { ids: usedList }) : t("share.noUsedIds") }}
		</p>
	</div>
</template>

<script lang="ts" setup>
	import type { UsedLocalId } from "~/composables/useServerShare";

	/** The four digits in telecat1234.local: shows which ones are free in the network */
	const { t } = useI18n();
	const { embedded, busy, setLocalId, fetchUsedLocalIds } = useServerShare();

	const inputId = useId();
	const statusId = useId();
	const used = ref<UsedLocalId[]>([]);
	const usedList = computed(() => used.value.map((other) => `${other.id} (${other.serverName})`).join(", "));
	const loaded = ref(false);
	const free = ref<string[]>([]);
	const own = computed(() => /^telecat(\d{4})\.local$/.exec(embedded.value?.localHost ?? "")?.[1] ?? "");
	const draft = ref("");

	watch(own, (id) => {
		if (id) draft.value = id;
	}, { immediate: true });

	const status = computed(() => {
		const id = draft.value.trim();
		const other = used.value.find((entry) => entry.id === id);
		if (!/^\d{4}$/.test(id)) return { bad: id !== "", text: t("share.idFormat") };
		if (other) return { bad: true, text: t("share.idUsed", { id, name: other.serverName }) };
		if (!loaded.value) return { bad: false, text: t("share.idChecking") };
		return { bad: false, text: id === own.value ? t("share.idOwn", { id }) : t("share.idFree", { id }) };
	});

	function isUsed(id: string) {
		return used.value.some((other) => other.id === id);
	}

	function randomFree(count: number) {
		const ids = new Set<string>();
		while (ids.size < count) {
			const id = String(1000 + Math.floor(Math.random() * 9000));
			if (id !== own.value && !isUsed(id)) ids.add(id);
		}
		return [...ids];
	}

	async function check() {
		try {
			used.value = await fetchUsedLocalIds();
		} catch {
			return; // The next check may work
		}
		loaded.value = true;
		if (!free.value.length || free.value.some(isUsed)) free.value = randomFree(4);
	}

	function take(id: string) {
		draft.value = id;
		save();
	}

	async function save() {
		const id = draft.value.trim();
		if (!id) draft.value = own.value;
		if (!id || id === own.value || busy.value || status.value.bad) return;
		if (await setLocalId(id)) free.value = randomFree(4);
		else draft.value = own.value;
	}

	onMounted(check);
	useIntervalFn(check, 20_000);
</script>

<style>
.local-name {
	display: grid;
	gap: var(--space-2);
}

.local-name__field {
	display: flex;
	align-items: center;
	color: var(--ui-text-muted);
}

.local-name__field:focus-within {
	outline: 0.3rem solid var(--ui-focus);
	outline-offset: 0.1rem;
}

.local-name__field input {
	inline-size: 4ch;
	padding: 0;
	border: 0;
	outline: 0;
	background: none;
	color: var(--ui-text);
	font: inherit;
	font-weight: 700;
	font-variant-numeric: tabular-nums;
}

.local-name__ids {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: var(--space-2);
}
</style>
