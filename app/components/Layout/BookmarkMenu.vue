<template>
	<div v-if="session.synced && session.pageId" class="bookmark-menu">
		<button
			type="button"
			class="ui-btn ui-btn--ghost nav-text-btn bookmark-menu__trigger"
			v-bind="triggerAttrs"
			:aria-label="t('bookmarks.title')"
			@click="onTriggerClick"
		>
			<DesignIcons icon="bookmark" />
			<span class="bookmark-menu__label">{{ t("bookmarks.title") }}</span>
			<span v-if="pageBookmarks.length" class="bookmark-menu__count">{{ pageBookmarks.length }}</span>
		</button>

		<div
			:id="popoverId"
			ref="popoverEl"
			popover
			class="ui-popover bookmark-menu__panel"
			:aria-labelledby="triggerId"
			@toggle="onToggle"
		>
			<button v-if="canManage" type="button" class="ui-menu-item bookmark-menu__add" :disabled="!bookmarks.canEdit.value" @click="startAddAtScroll">
				<DesignIcons icon="bookmark-add" />
				<span>{{ t("bookmarks.addAtScroll") }}</span>
			</button>

			<p v-if="!bookmarks.all.value.length" class="bookmark-menu__empty">
				{{ canManage ? t("bookmarks.empty") : t("bookmarks.emptyReadonly") }}
			</p>

			<section v-for="group in groups" :key="group.pageId" class="bookmark-menu__group" :aria-label="group.pageName">
				<p class="ui-menu-label">
					{{ group.pageName }}<span v-if="group.pageId === session.pageId" class="bookmark-menu__here"> · {{ t("bookmarks.currentPage") }}</span>
				</p>
				<ul class="bookmark-menu__list">
					<li v-for="bookmark in group.items" :key="bookmark.id" class="bookmark-menu__row">
						<button type="button" class="ui-menu-item bookmark-menu__jump" @click="jump(bookmark)">
							<DesignIcons :icon="bookmark.kind === 'text' ? 'textpos' : 'bookmark'" />
							<span class="bookmark-menu__name">{{ bookmark.name }}</span>
							<span class="visually-hidden">({{ bookmark.kind === "text" ? t("bookmarks.kindText") : t("bookmarks.kindScroll") }})</span>
						</button>
						<div v-if="canManage" class="bookmark-menu__tools" role="group" :aria-label="bookmark.name">
							<UiIconButton icon="rename" size="sm" :label="`${t('bookmarks.rename')}: ${bookmark.name}`" @click="startRename(bookmark)" />
							<UiIconButton icon="trash" size="sm" variant="danger" :label="`${t('bookmarks.delete')}: ${bookmark.name}`" @click="bookmarks.remove(bookmark.id)" />
						</div>
					</li>
				</ul>
			</section>
			<p v-if="canManage" class="bookmark-menu__hint">
				{{ t("bookmarks.hint") }}
			</p>
		</div>

		<NamePromptDialog
			:show="!!draft"
			:title="t('bookmarks.addTitle')"
			:message="t('bookmarks.nameLabel')"
			:placeholder="t('bookmarks.namePlaceholder')"
			:initial-value="draft?.name ?? ''"
			:confirm-text="t('bookmarks.add')"
			:cancel-text="t('common.cancel')"
			@confirm="confirmAdd"
			@cancel="draft = null"
		/>
		<NamePromptDialog
			:show="!!renameTarget"
			:title="t('bookmarks.rename')"
			:message="t('bookmarks.nameLabel')"
			:placeholder="t('bookmarks.namePlaceholder')"
			:initial-value="renameTarget?.name ?? ''"
			:confirm-text="t('dashboard.confirm')"
			:cancel-text="t('common.cancel')"
			@confirm="confirmRename"
			@cancel="renameTarget = null"
		/>
	</div>
</template>

<script lang="ts" setup>
	import type { Bookmark } from "~/composables/project/projectDoc";
	import NamePromptDialog from "~/components/Layout/NamePromptDialog.vue";
	import { useBookmarks } from "~/composables/project/useBookmarks";
	import { useProjectSession } from "~/composables/project/useProjectSession";
	import { usePopoverMenu } from "~/composables/usePopoverMenu";

	/**
	 * Bookmarks of the project, grouped by page (current page first):
	 * jump, rename, delete, and remember the current scroll position.
	 */
	const { t } = useI18n();
	const store = useStore();
	const { state: session } = useProjectSession();
	const bookmarks = useBookmarks();
	const { triggerId, popoverId, popoverEl, triggerAttrs, onTriggerClick, onToggle, close } = usePopoverMenu();

	const canManage = computed(() => !store.isClientMode);
	const draft = ref<Omit<Bookmark, "id" | "createdAt"> | null>(null);
	const renameTarget = ref<Bookmark | null>(null);

	const pageBookmarks = computed(() => bookmarks.all.value.filter((b) => b.pageId === session.pageId));

	const groups = computed(() => {
		const pages = [...session.pages].sort((a, b) => Number(b.id === session.pageId) - Number(a.id === session.pageId));
		return pages
			.map((page) => ({ pageId: page.id, pageName: page.name, items: bookmarks.all.value.filter((b) => b.pageId === page.id) }))
			.filter((group) => group.items.length);
	});

	function startAddAtScroll() {
		draft.value = bookmarks.draftAtScroll();
		close(false);
	}

	function confirmAdd(name: string) {
		if (draft.value) bookmarks.create(draft.value, name);
		draft.value = null;
	}

	function startRename(bookmark: Bookmark) {
		renameTarget.value = bookmark;
	}

	function confirmRename(name: string) {
		if (renameTarget.value) bookmarks.rename(renameTarget.value.id, name);
		renameTarget.value = null;
	}

	function jump(bookmark: Bookmark) {
		close(false);
		bookmarks.jump(bookmark);
	}
</script>

<style>
.bookmark-menu {
	display: inline-flex;
	align-items: center;
}

/* Narrow nav: icon + count only (the button keeps its accessible name) */
@media (max-width: 1100px) {
	.bookmark-menu__label {
		display: none;
	}
}

.bookmark-menu__count {
	min-inline-size: 1.8rem;
	padding: 0 0.5rem;
	border-radius: 99rem;
	background: color-mix(in srgb, var(--ui-accent, #6038ff) 28%, transparent);
	font-size: var(--fs-xs);
	font-variant-numeric: tabular-nums;
	line-height: 1.8rem;
	text-align: center;
}

.bookmark-menu__panel {
	inline-size: min(38rem, calc(100vw - var(--space-4)));
	max-block-size: calc(100vh - var(--navHeight) - var(--space-4));
	overflow-y: auto;
}

.bookmark-menu__add {
	font-weight: 600;
}

.bookmark-menu__add:disabled {
	opacity: 0.45;
	cursor: default;
}

.bookmark-menu__empty,
.bookmark-menu__hint {
	margin: var(--space-2) var(--space-3);
	color: var(--ui-text-muted);
	font-size: var(--fs-sm);
	text-wrap: pretty;
}

.bookmark-menu__group {
	border-block-start: 0.1rem solid var(--ui-border-subtle);
	margin-block-start: var(--space-1);
}

.bookmark-menu__here {
	font-weight: 400;
}

.bookmark-menu__list {
	display: flex;
	flex-direction: column;
	gap: 0.2rem;
	margin: 0;
	padding: 0;
	list-style: none;
}

.bookmark-menu__row {
	display: flex;
	align-items: center;
	gap: var(--space-1);
}

.bookmark-menu__jump {
	flex: 1;
	min-inline-size: 0;
}

.bookmark-menu__jump .tc-icon {
	flex: none;
	color: var(--ui-text-muted);
}

.bookmark-menu__name {
	flex: 1;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.bookmark-menu__tools {
	display: flex;
	opacity: 0.55;
	transition: opacity 0.15s;
}

.bookmark-menu__row:hover .bookmark-menu__tools,
.bookmark-menu__row:focus-within .bookmark-menu__tools {
	opacity: 1;
}
</style>
