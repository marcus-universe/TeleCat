<template>
	<ul v-if="bookmarks.length" class="remote-bookmarks">
		<li v-for="bookmark in bookmarks" :key="bookmark.id">
			<button type="button" class="remote-bookmark" @click="gotoBookmark(bookmark)">
				<DesignIcons icon="bookmark" />
				<span class="remote-bookmark__name">{{ bookmark.name }}</span>
				<span class="remote-bookmark__page">{{ bookmark.page }}</span>
			</button>
		</li>
	</ul>
	<p v-else class="control-empty">
		{{ noSelection ? t("remote.noneSelected") : t("remote.noBookmarks") }}
	</p>
</template>

<script lang="ts" setup>
	import { useRemoteTargets } from "~/composables/project/useRemoteTargets";

	const { t } = useI18n();
	const { bookmarks, noSelection, gotoBookmark } = useRemoteTargets();
</script>

<style>
.remote-bookmarks {
	display: grid;
	align-content: start;
	gap: var(--space-2);
	margin: 0;
	padding: 0;
	list-style: none;
}

.remote-bookmark {
	display: flex;
	align-items: center;
	gap: var(--space-3);
	inline-size: 100%;
	min-block-size: 5.2rem;
	padding: var(--space-2) var(--space-3);
	border: 0.1rem solid var(--ui-border-subtle);
	border-radius: var(--radius-m);
	background: var(--ui-surface);
	color: var(--ui-text);
	font: inherit;
	text-align: start;
	cursor: pointer;
	touch-action: manipulation;
}

.remote-bookmark .tc-icon {
	--icon-size: 2.2rem;
	flex: none;
	color: var(--ui-text-muted);
}

.remote-bookmark__name {
	flex: 1;
	min-inline-size: 0;
	font-weight: 600;
	overflow-wrap: anywhere;
}

.remote-bookmark__page {
	max-inline-size: 40%;
	color: var(--ui-text-muted);
	font-size: var(--fs-sm);
	overflow-wrap: anywhere;
}

@media (hover: hover) {
	.remote-bookmark:hover {
		background: var(--ui-hover);
	}
}

.remote-bookmark:active {
	background: var(--ui-accent-soft);
}
</style>
