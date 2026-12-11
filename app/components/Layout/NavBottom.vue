<template>
	<div class="nav-bottom">
		<UiIconButton
			icon="dashboard"
			variant="solid"
			size="lg"
			:label="t('nav.dashboard')"
			@click="goToDashboard()"
		/>
	</div>
</template>

<script lang="ts" setup>
	const { t } = useI18n();
	const { goToDashboard } = useTelecatServer();
</script>
