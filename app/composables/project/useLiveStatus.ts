import type { StyleValues } from "@/composables/project/ownStyle";
import type { SessionStatus } from "@/composables/project/remoteProtocol";
import { STYLE_KEYS } from "@/composables/project/ownStyle";
import { isPagePlaying, pagesMap, playbackMap } from "@/composables/project/projectDoc";
import { useBookmarks } from "@/composables/project/useBookmarks";
import { useProjectSession } from "@/composables/project/useProjectSession";
import { useTelecatServer } from "@/composables/useTelecatServer";
import { currentTheme } from "@/composables/useThemes";
import { useStore } from "@/stores/store";

const STATUS_DELAY = 120;

/**
 * Reports the live state of this window to remotes. `extra` adds what only the
 * caller knows; `always` also reports without an open project.
 */
export function useLiveStatus(extra: () => Partial<SessionStatus>, always = false) {
	const store = useStore();
	const session = useProjectSession();
	const bookmarks = useBookmarks();
	const { sendSessionStatus } = useTelecatServer();

	const docTick = ref(0);
	let observed: ReturnType<typeof playbackMap> | null = null;
	let observedPages: ReturnType<typeof pagesMap> | null = null;
	const bump = () => docTick.value++;

	watch(session.doc, (doc) => {
		observed?.unobserve(bump);
		observedPages?.unobserveDeep(bump);
		observed = doc ? playbackMap(doc) : null;
		observedPages = doc ? pagesMap(doc) : null;
		observed?.observe(bump);
		observedPages?.observeDeep(bump);
		bump();
	}, { immediate: true });

	function buildStatus(): SessionStatus {
		void docTick.value;
		const doc = session.doc.value;
		const pages = session.state.pages.map((page) => {
			const settings = doc ? pagesMap(doc).get(page.id) : null;
			return {
				id: page.id,
				name: page.name,
				playing: !!doc && isPagePlaying(doc, page.id),
				speed: session.state.look === "device" ? store.speed : Number(settings?.get("speed") ?? store.speed),
				direction: settings?.get("direction") !== false
			};
		});
		return {
			pageId: session.state.pageId,
			playing: store.playState,
			speed: store.speed,
			direction: store.settings.direction,
			preview: store.previewState,
			rotation: store.settings.rotation,
			mirroredX: store.settings.mirroredX,
			mirroredY: store.settings.mirroredY,
			pages,
			bookmarks: bookmarks.all.value.map((b) => ({ id: b.id, name: b.name, pageId: b.pageId })),
			projectors: [],
			group: session.state.group,
			style: Object.fromEntries(STYLE_KEYS.map((key) => [key, store.settings[key]])) as StyleValues,
			ownStyle: !!session.state.ownStyle,
			theme: currentTheme(),
			...extra()
		};
	}

	let timer: ReturnType<typeof setTimeout> | null = null;
	let lastSent = "";

	watch(buildStatus, (status) => {
		if (!always && !session.state.synced) return;
		if (timer) clearTimeout(timer);
		timer = setTimeout(() => {
			timer = null;
			const json = JSON.stringify(status);
			if (json === lastSent) return;
			lastSent = json;
			sendSessionStatus(status);
		}, STATUS_DELAY);
	}, { deep: true, immediate: true });

	onUnmounted(() => {
		if (timer) clearTimeout(timer);
		observed?.unobserve(bump);
		observedPages?.unobserveDeep(bump);
	});
}
