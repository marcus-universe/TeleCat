<template>
	<ul class="session-list">
		<li v-for="session in sorted" :key="session.connectionId" class="session-row">
			<DesignIcons :icon="iconOf(session)" customclass="session-row__icon" />
			<div class="session-row__main">
				<p class="session-row__name">
					<strong>{{ session.instanceName }}</strong>
					<span v-if="isMe(session)" class="ui-badge">{{ t("dashboard.you") }}</span>
					<span v-if="session.status?.playing" class="ui-badge ui-badge--success">{{ t("remote.playing") }}</span>
				</p>
				<p class="session-row__meta">
					<span v-if="session.projectName">{{ session.projectName }}</span>
					<span v-if="session.ip">{{ session.ip }}</span>
					<time :datetime="new Date(session.openedAt).toISOString()" :title="`${t('dashboard.opened')}: ${absolute(session.openedAt)}`">{{ relative(session.openedAt) }}</time>
				</p>
			</div>
			<span class="ui-badge session-row__role" :class="{ 'ui-badge--accent': session.role === 'host' }">{{ roleLabel(session) }}</span>
			<UiIconButton
				v-if="!isMe(session)"
				icon="kick"
				size="sm"
				variant="danger"
				:label="`${t('dashboard.kickSession')}: ${session.instanceName}`"
				@click="emit('kick', session)"
			/>
		</li>
	</ul>
</template>

<script lang="ts" setup>
	import type { NetworkSession } from "~/stores/network";
	import { useNetworkStore } from "~/stores/network";

	const props = defineProps<{ sessions: NetworkSession[] }>();
	const emit = defineEmits<{ kick: [session: NetworkSession] }>();

	const { t } = useI18n();
	const network = useNetworkStore();
	const { relative, absolute } = useRelativeTime();

	/** Windows with a project first, dashboards and remotes after them; otherwise in the order they joined */
	const sorted = computed(() => [...props.sessions].sort((a, b) =>
		Number(!a.projectId) - Number(!b.projectId) || a.openedAt - b.openedAt
	));

	function isMe(session: NetworkSession) {
		return session.instanceId === network.instanceId;
	}

	function iconOf(session: NetworkSession) {
		if (session.client === "companion") return "companion";
		if (session.role === "projector") return "monitor";
		if (session.role === "host") return "edit";
		return session.role === "client" ? "preview" : "dashboard";
	}

	function roleLabel(session: NetworkSession) {
		if (session.client === "companion") return t("controls.sources.companion");
		if (session.role === "host") return t("dashboard.host");
		if (session.role === "projector") return t("projector.title");
		if (session.role === "client") return t("dashboard.client");
		return t("dashboard.controlRole");
	}
</script>
