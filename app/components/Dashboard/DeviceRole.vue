<template>
	<section class="device-role" :aria-labelledby="titleId">
		<h2 :id="titleId">
			{{ t("start.title") }}
		</h2>
		<ul class="device-role__list">
			<li>
				<NuxtLink to="/control" class="device-role__card">
					<DesignIcons icon="joystick" />
					<strong>{{ t("start.remote") }}</strong>
					<span>{{ t("start.remoteHint") }}</span>
				</NuxtLink>
			</li>
			<li>
				<NuxtLink to="/screen" class="device-role__card">
					<DesignIcons icon="monitor" />
					<strong>{{ t("start.projector") }}</strong>
					<span>{{ t("start.projectorHint") }}</span>
				</NuxtLink>
			</li>
			<li>
				<button type="button" class="device-role__card" @click="emit('dashboard')">
					<DesignIcons icon="dashboard" />
					<strong>{{ t("start.dashboard") }}</strong>
					<span>{{ t("start.dashboardHint") }}</span>
				</button>
			</li>
		</ul>
	</section>
</template>

<script lang="ts" setup>
	/** First screen in a browser that opened the address of a TeleCat server */
	const emit = defineEmits<{ dashboard: [] }>();
	const { t } = useI18n();
	const titleId = useId();
</script>

<style>
.device-role {
	max-inline-size: 96rem;
	margin: clamp(var(--space-4), 8vh, 8rem) auto 0;
	text-align: center;
}

.device-role h2 {
	margin: 0 0 var(--space-5);
	font-size: var(--fs-xl);
}

.device-role__list {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(min(24rem, 100%), 1fr));
	gap: var(--space-4);
	margin: 0;
	padding: 0;
	list-style: none;
}

.device-role__card {
	display: grid;
	grid-template-rows: auto auto 1fr;
	justify-items: center;
	gap: var(--space-2);
	box-sizing: border-box;
	inline-size: 100%;
	block-size: 100%;
	padding: var(--space-5) var(--space-4);
	border: 0.1rem solid var(--ui-border);
	border-radius: var(--radius-l);
	background: var(--ui-surface);
	color: var(--ui-text);
	font: inherit;
	font-size: var(--fs-md);
	text-decoration: none;
	cursor: pointer;
}

.device-role__card .tc-icon {
	--icon-size: 4.8rem;
	color: var(--ui-accent);
}

.device-role__card strong {
	font-size: var(--fs-lg);
}

.device-role__card span {
	color: var(--ui-text-muted);
}

@media (hover: hover) {
	.device-role__card:hover {
		border-color: var(--ui-accent);
		background: var(--ui-hover);
	}
}

/* Phones: icon beside the text, so all three fit on the screen */
@media (max-width: 599.98px) {
	.device-role__list {
		gap: var(--space-3);
	}

	.device-role__card {
		grid-template: auto auto / auto 1fr;
		justify-items: start;
		gap: 0 var(--space-4);
		padding: var(--space-4);
		text-align: start;
	}

	.device-role__card .tc-icon {
		--icon-size: 3.6rem;
		grid-row: 1 / -1;
		align-self: center;
	}
}
</style>
