<template>
	<div v-if="session.synced && session.pageId" class="page-menu">
		<button
			type="button"
			class="ui-icon-btn ui-icon-btn--lg page-menu__trigger"
			v-bind="triggerAttrs"
			:aria-label="`${t('pages.page')}: ${currentName}`"
			:title="`${t('pages.page')}: ${currentName}`"
			@click="onTriggerClick"
		>
			<DesignIcons icon="pages" />
			<span v-if="session.pages.length > 1" class="page-menu__badge" aria-hidden="true">{{ currentIndex }}</span>
		</button>

		<div
			:id="popoverId"
			ref="popoverEl"
			popover
			class="ui-popover page-menu__panel"
			:aria-labelledby="triggerId"
			@toggle="onToggle"
		>
			<p class="ui-menu-label page-menu__heading">
				<span>{{ t("pages.title") }}</span>
				<span class="page-menu__current">{{ currentName }}</span>
			</p>
			<ul class="page-menu__list" role="listbox" :aria-label="t('pages.title')">
				<li
					v-for="(page, index) in session.pages"
					:key="page.id"
					class="page-menu__row"
					:class="{ 'is-current': page.id === session.pageId }"
				>
					<button
						type="button"
						role="option"
						class="ui-menu-item page-menu__select"
						:aria-selected="page.id === session.pageId"
						@click="select(page.id)"
					>
						<span class="page-menu__index">{{ index + 1 }}</span>
						<span class="page-menu__name">{{ page.name }}</span>
						<span v-if="viewers(page.id)" class="page-menu__viewers" :title="t('pages.viewers', { n: viewers(page.id) })">
							<DesignIcons icon="monitor" />{{ viewers(page.id) }}
						</span>
						<span v-if="isPlaying(page.id)" class="page-menu__playing" :title="t('pages.playing')">
							<DesignIcons icon="play" />
						</span>
					</button>
					<div class="page-menu__tools" role="group" :aria-label="page.name">
						<UiIconButton icon="scrollup" size="sm" :label="`${t('pages.moveUp')}: ${page.name}`" :disabled="index === 0" @click="movePage(page.id, -1)" />
						<UiIconButton icon="scrolldown" size="sm" :label="`${t('pages.moveDown')}: ${page.name}`" :disabled="index === session.pages.length - 1" @click="movePage(page.id, 1)" />
						<UiIconButton icon="rename" size="sm" :label="`${t('pages.rename')}: ${page.name}`" @click="startRename(page.id, page.name)" />
						<UiIconButton icon="copy" size="sm" :label="`${t('pages.duplicate')}: ${page.name}`" @click="duplicate(page.id)" />
						<UiIconButton
							icon="trash"
							size="sm"
							variant="danger"
							:label="`${t('pages.delete')}: ${page.name}`"
							:disabled="session.pages.length <= 1"
							@click="startDelete(page.id, page.name)"
						/>
					</div>
				</li>
			</ul>
			<hr>
			<button type="button" class="ui-menu-item" @click="onAdd">
				<DesignIcons icon="plus" />{{ t("pages.add") }}
			</button>
		</div>

		<NamePromptDialog
			:show="!!renameId"
			:title="t('pages.rename')"
			:message="t('pages.renameMessage')"
			:placeholder="t('pages.namePlaceholder')"
			:initial-value="renameInitial"
			:confirm-text="t('dashboard.confirm')"
			:cancel-text="t('common.cancel')"
			@confirm="confirmRename"
			@cancel="renameId = null"
		/>
		<ConfirmDialog
			:show="!!deleteId"
			:title="t('pages.delete')"
			:message="deleteMessage"
			:confirm-text="t('pages.delete')"
			:cancel-text="t('common.cancel')"
			destructive
			@confirm="confirmDelete"
			@cancel="deleteId = null"
		/>
	</div>
</template>

<script lang="ts" setup>
	import ConfirmDialog from "~/components/Layout/ConfirmDialog.vue";
	import NamePromptDialog from "~/components/Layout/NamePromptDialog.vue";
	import { playbackMap } from "~/composables/project/projectDoc";
	import { useProjectSession } from "~/composables/project/useProjectSession";
	import { usePopoverMenu } from "~/composables/usePopoverMenu";

	/**
	 * Page selector of the main window: switch pages (each keeps its own scroll
	 * position), add, rename, duplicate, reorder and delete pages.
	 */
	const { t } = useI18n();
	const { state: session, doc, awareness, setPage, addPage, renamePage, duplicatePage, deletePage, movePage } = useProjectSession();
	const { triggerId, popoverId, popoverEl, triggerAttrs, onTriggerClick, onToggle, close } = usePopoverMenu();

	const currentName = computed(() => session.pages.find((p) => p.id === session.pageId)?.name ?? "");
	const currentIndex = computed(() => session.pages.findIndex((p) => p.id === session.pageId) + 1);
	const renameId = ref<string | null>(null);
	const renameInitial = ref("");
	const deleteId = ref<string | null>(null);
	const deleteMessage = ref("");

	/** Number of windows (all clients) showing a page */
	const viewerCounts = computed(() => {
		void session.awarenessTick;
		const counts = new Map<string, number>();
		for (const state of awareness.value?.getStates().values() ?? []) {
			const pageId = (state?.view as { pageId?: string } | undefined)?.pageId;
			if (pageId) counts.set(pageId, (counts.get(pageId) ?? 0) + 1);
		}
		return counts;
	});

	function viewers(pageId: string) {
		return viewerCounts.value.get(pageId) ?? 0;
	}

	function isPlaying(pageId: string) {
		void session.awarenessTick;
		void session.pages;
		return !!(doc.value && playbackMap(doc.value).get(pageId)?.playing);
	}

	function select(pageId: string) {
		setPage(pageId);
		close();
	}

	function onAdd() {
		addPage();
		close(false);
	}

	function duplicate(pageId: string) {
		duplicatePage(pageId);
	}

	function startRename(pageId: string, name: string) {
		renameId.value = pageId;
		renameInitial.value = name;
	}

	function confirmRename(name: string) {
		if (renameId.value) renamePage(renameId.value, name);
		renameId.value = null;
	}

	function startDelete(pageId: string, name: string) {
		deleteId.value = pageId;
		deleteMessage.value = t("pages.deleteMessage", { name });
	}

	function confirmDelete() {
		if (deleteId.value) deletePage(deleteId.value);
		deleteId.value = null;
	}
</script>

<style>
.page-menu {
	display: inline-flex;
	align-items: center;
	gap: var(--space-1);
}

.page-menu__trigger {
	position: relative;
}

/* Number of the current page, bottom corner of the icon */
.page-menu__badge {
	position: absolute;
	inset-block-end: 0.3rem;
	inset-inline-end: 0.2rem;
	min-inline-size: 1.6rem;
	padding-inline: 0.3rem;
	border-radius: 99rem;
	background: var(--ui-accent);
	color: var(--ui-accent-text);
	font-size: 1.1rem;
	font-weight: 700;
	font-variant-numeric: tabular-nums;
	line-height: 1.6rem;
	text-align: center;
	pointer-events: none;
}

.page-menu__heading {
	display: flex;
	justify-content: space-between;
	gap: var(--space-3);
}

.page-menu__current {
	min-inline-size: 0;
	overflow: hidden;
	color: var(--ui-text);
	text-overflow: ellipsis;
	white-space: nowrap;
}

.page-menu__panel {
	inline-size: min(42rem, calc(100vw - var(--space-4)));
	max-block-size: calc(100vh - var(--navHeight) - var(--space-4));
	overflow-y: auto;
}

.page-menu__list {
	display: flex;
	flex-direction: column;
	gap: 0.2rem;
	margin: 0;
	padding: 0;
	list-style: none;
}

.page-menu__row {
	display: flex;
	align-items: center;
	gap: var(--space-1);
	border-radius: var(--radius-sm, 0.6rem);
}

.page-menu__row.is-current {
	background: color-mix(in srgb, var(--ui-accent, #6038ff) 18%, transparent);
}

.page-menu__select {
	flex: 1;
	min-inline-size: 0;
}

.page-menu__index {
	min-inline-size: 2ch;
	color: var(--ui-text-muted);
	font-variant-numeric: tabular-nums;
}

.page-menu__name {
	flex: 1;
	overflow: hidden;
	text-align: start;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.page-menu__viewers,
.page-menu__playing {
	display: inline-flex;
	align-items: center;
	gap: 0.2rem;
	color: var(--ui-text-muted);
	font-size: var(--fs-sm);
}

.page-menu__viewers .tc-icon,
.page-menu__playing .tc-icon {
	inline-size: 1.4rem;
	block-size: 1.4rem;
}

.page-menu__playing {
	color: var(--ui-success, #2ecc71);
}

.page-menu__tools {
	display: flex;
	opacity: 0.55;
	transition: opacity 0.15s;
}

.page-menu__row:hover .page-menu__tools,
.page-menu__row:focus-within .page-menu__tools {
	opacity: 1;
}
</style>
