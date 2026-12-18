<template>
	<Teleport to="body">
		<dialog
			ref="dialogEl"
			class="ui-dialog"
			:class="`ui-dialog--${variant}`"
			:aria-labelledby="titleId"
			closedby="any"
			@close="onNativeClose"
		>
			<!-- bare: the content brings its own visible close button; the title stays for screen readers -->
			<h2 v-if="bare" :id="titleId" class="visually-hidden">
				{{ title }}
			</h2>
			<header v-else class="ui-dialog__header">
				<h2 :id="titleId" class="ui-dialog__title">
					{{ title }}
				</h2>
				<form method="dialog">
					<UiIconButton icon="close" :label="t('common.close')" type="submit" value="cancel" />
				</form>
			</header>
			<div class="ui-dialog__body">
				<slot />
			</div>
			<footer v-if="$slots.actions" class="ui-dialog__actions">
				<slot name="actions" />
			</footer>
		</dialog>
	</Teleport>
</template>

<script lang="ts" setup>
	/**
	 * Native modal <dialog> (ui-components/dialog):
	 * showModal() gives focus trapping, inert background, Esc handling and
	 * focus return for free; closedby="any" adds backdrop light-dismiss.
	 * Put `autofocus` on the element that should receive focus when opened.
	 */
	const props = withDefaults(defineProps<{
		open: boolean
		title: string
		variant?: "center" | "sheet"
		/** No header row: the slot content must render its own visible close button */
		bare?: boolean
	}>(), {
		variant: "center",
		bare: false
	});

	const emit = defineEmits<{ close: [] }>();

	const { t } = useI18n();
	const titleId = useId();
	const dialogEl = ref<HTMLDialogElement | null>(null);

	function sync(open: boolean) {
		const el = dialogEl.value;
		if (!el) return;
		if (open && !el.open) el.showModal();
		else if (!open && el.open) el.close();
	}

	function onNativeClose() {
		// Closed by the user (Esc, backdrop, X button) while the parent still thinks it's open
		if (props.open) emit("close");
	}

	watch(() => props.open, (open) => nextTick(() => sync(open)));
	onMounted(() => sync(props.open));
	onBeforeUnmount(() => dialogEl.value?.open && dialogEl.value.close());
</script>

<style>
.ui-dialog {
	inline-size: min(52rem, calc(100vw - var(--space-5)));
	max-block-size: calc(100dvh - var(--space-6));
	padding: 0;
	border: 0.1rem solid var(--ui-border-subtle);
	border-radius: var(--radius-l);
	background: var(--ui-surface);
	color: var(--ui-text);
	box-shadow: var(--ui-shadow);
	/* Only the body scrolls */
	overflow: hidden;
	font-family: var(--ui-font);
	font-size: var(--fs-md);
}

.ui-dialog[open] {
	display: flex;
	flex-direction: column;
}

.ui-dialog::backdrop {
	background: var(--ui-backdrop);
	backdrop-filter: blur(0.3rem);
}

.ui-dialog__header {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: var(--space-3);
	padding: var(--space-3) var(--space-4) var(--space-3) var(--space-5);
	border-block-end: 0.1rem solid var(--ui-border-subtle);
}

.ui-dialog__header form {
	margin: 0;
}

.ui-dialog__title {
	margin: 0;
	font-size: var(--fs-lg);
	font-weight: 700;
	text-wrap: balance;
}

.ui-dialog__body {
	display: flex;
	flex-direction: column;
	gap: var(--space-3);
	/* Hidden texts (position: absolute) belong to the scrolled content, not to the dialog around it */
	position: relative;
	min-block-size: 0;
	padding: var(--space-5);
	overflow-y: auto;
	line-height: 1.5;
}

.ui-dialog__body p {
	margin: 0;
}

.ui-dialog__actions {
	display: flex;
	flex-wrap: wrap;
	justify-content: flex-end;
	gap: var(--space-2);
	padding: var(--space-3) var(--space-5) var(--space-5);
}

/* Bottom sheet (mobile settings) */
.ui-dialog--sheet {
	inline-size: 100vw;
	max-inline-size: 100vw;
	max-block-size: 88dvh;
	margin: auto 0 0;
	border-end-start-radius: 0;
	border-end-end-radius: 0;
}

@media (prefers-reduced-motion: no-preference) {
	.ui-dialog[open],
	.ui-dialog[open]::backdrop {
		transition: opacity var(--ui-duration) ease, translate var(--ui-duration) ease;
	}
	@starting-style {
		.ui-dialog[open] {
			opacity: 0;
			translate: 0 0.8rem;
		}
		.ui-dialog[open]::backdrop {
			opacity: 0;
		}
	}
}
</style>
