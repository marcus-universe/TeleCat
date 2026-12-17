<template>
	<div
		v-if="session.synced && session.pageId"
		class="bookmark-fab"
		:class="{ 'is-hidden': !visible }"
		@focusin="focusWithin = true"
		@focusout="focusWithin = false"
	>
		<button
			type="button"
			class="ui-icon-btn ui-icon-btn--lg bookmark-fab__trigger"
			v-bind="triggerAttrs"
			:aria-label="triggerLabel"
			:title="triggerLabel"
			@click="onTriggerClick"
		>
			<DesignIcons icon="bookmark" />
			<span v-if="pageBookmarks.length" class="bookmark-fab__count" aria-hidden="true">{{ pageBookmarks.length }}</span>
		</button>

		<div
			:id="popoverId"
			ref="popoverEl"
			popover
			class="ui-popover bookmark-menu__panel bookmark-fab__panel"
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
	import { useEdgeReveal } from "~/composables/useEdgeReveal";
	import { usePopoverMenu } from "~/composables/usePopoverMenu";

	/**
	 * Bookmarks of the project, grouped by page (current page first):
	 * jump, rename, delete, and remember the current scroll position.
	 * Floating icon button at the inline-end edge, vertically centred. It fades
	 * out while the page scrolls and comes back when the pointer moves to that edge.
	 */
	const { t } = useI18n();
	const store = useStore();
	const { state: session } = useProjectSession();
	const bookmarks = useBookmarks();
	const { triggerId, popoverId, popoverEl, isOpen, triggerAttrs, onTriggerClick, onToggle, close } = usePopoverMenu();

	const canManage = computed(() => !store.isClientMode);
	const draft = ref<Omit<Bookmark, "id" | "createdAt"> | null>(null);
	const renameTarget = ref<Bookmark | null>(null);

	const focusWithin = ref(false);
	// Stay visible while it is in use: menu open, a dialog of it open, or keyboard focus inside
	const { visible } = useEdgeReveal(() => isOpen.value || focusWithin.value || !!draft.value || !!renameTarget.value);

	const pageBookmarks = computed(() => bookmarks.all.value.filter((b) => b.pageId === session.pageId));

	const triggerLabel = computed(() => pageBookmarks.value.length
		? `${t("bookmarks.title")} (${pageBookmarks.value.length})`
		: t("bookmarks.title"));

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
.bookmark-fab {
	position: fixed;
	inset-block-start: calc(50% + var(--navHeight) / 2 - var(--dockHeight, 0px) / 2);
	inset-inline-end: max(var(--space-3), env(safe-area-inset-right, 0px));
	z-index: 97;
	translate: 0 -50%;
	font-family: var(--ui-font);
}

/* Hidden: invisible and click-through, but still in the tab order; focus shows it again */
.bookmark-fab.is-hidden {
	opacity: 0;
	pointer-events: none;
}

@media (prefers-reduced-motion: no-preference) {
	.bookmark-fab {
		transition: opacity 0.25s ease;
	}
}

.bookmark-fab__trigger {
	border-color: var(--ui-border-subtle);
	border-radius: 99rem;
	background: color-mix(in oklab, var(--ui-surface) 92%, transparent);
	box-shadow: var(--ui-shadow);
	backdrop-filter: blur(1rem);
}

.bookmark-fab__count {
	position: absolute;
	inset-block-start: -0.4rem;
	inset-inline-end: -0.4rem;
	min-inline-size: 1.8rem;
	padding-inline: 0.4rem;
	border-radius: 99rem;
	background: var(--ui-accent);
	color: var(--ui-accent-text);
	font-size: 1.1rem;
	font-weight: 700;
	font-variant-numeric: tabular-nums;
	line-height: 1.8rem;
	text-align: center;
	pointer-events: none;
}

/* Opens towards the page, beside the button */
@supports (position-area: inline-start) {
	.ui-popover.bookmark-fab__panel {
		/* span-all: the panel is centred on the button but may be taller than it */
		position-area: inline-start span-all;
		position-try-fallbacks: flip-inline, block-end span-inline-start, block-start span-inline-start;
		margin-block-start: 0;
		margin-inline-end: var(--space-2);
	}
}

.bookmark-menu__panel {
	inline-size: min(38rem, calc(100vw - var(--space-4)));
	max-block-size: calc(100dvh - var(--navHeight) - var(--dockHeight, 0px) - var(--space-4));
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
