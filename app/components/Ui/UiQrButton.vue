<template>
	<UiIconButton icon="qrcode" :size="size" :label="`${t('qr.show')}: ${url}`" @click="open = true" />
	<UiDialog :open="open" :title="t('qr.title')" @close="open = false">
		<div class="ui-qr">
			<!-- Always dark on white with a quiet zone, whatever the theme: scanners need it -->
			<svg v-if="open" class="ui-qr__code" :viewBox="`0 0 ${code.size} ${code.size}`" role="img" :aria-label="t('qr.alt', { url })" shape-rendering="crispEdges">
				<rect :width="code.size" :height="code.size" fill="#fff" />
				<path :d="code.path" fill="#000" />
			</svg>
			<strong>{{ url }}</strong>
			<p class="ui-hint">
				{{ t("qr.hint") }} {{ isLocalName ? t("qr.localHint") : "" }}
			</p>
		</div>
	</UiDialog>
</template>

<script lang="ts" setup>
	import { encode } from "uqr";

	/** Button that shows an address as QR code, to open it on a phone */
	defineOptions({ inheritAttrs: false });
	const props = withDefaults(defineProps<{ url: string, size?: "sm" | "md" }>(), { size: "md" });

	const { t } = useI18n();
	const open = ref(false);
	const isLocalName = computed(() => URL.canParse(props.url) && new URL(props.url).hostname.endsWith(".local"));

	const code = computed(() => {
		const { size, data } = encode(props.url, { ecc: "M", border: 4 });
		const path = data.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : ""))).join("");
		return { size, path };
	});
</script>

<style>
.ui-qr {
	display: grid;
	justify-items: center;
	gap: var(--space-3);
	text-align: center;
}

.ui-qr__code {
	display: block;
	inline-size: min(30rem, 100%, 55dvh);
	border-radius: var(--radius-m);
}

.ui-qr strong {
	font-size: var(--fs-lg);
	overflow-wrap: anywhere;
	user-select: all;
}
</style>
