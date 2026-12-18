import type { Rotation } from "@/composables/useRotation";
import { acceptHMRUpdate, defineStore } from "pinia";
import { applyThemeFromStore } from "@/composables/applyThemeFromStore";
import { persistClientOverrides } from "@/composables/useClientStylePersistence";
import { normalizeRotation } from "@/composables/useRotation";
import { useNetworkStore } from "@/stores/network";

export const useStore = defineStore("store", {
	state: () => {
		return {
			previewState: true,
			playState: false,
			fullscreen: false,
			isClientMode: false,
			clientOverrides: null as Record<string, unknown> | null,
			speed: 80,
			settings: {
				open: false,
				mirroredX: false,
				mirroredY: false,
				/** Rotation of the prompter view in preview/projector: 0 | 90 | 180 | 270 */
				rotation: 0 as Rotation,
				colorText: "#eeeeee",
				colorTheme: "#eeeeee",
				colorBackground: "0, 0, 0",
				colorHighlight: "#6038FF",
				direction: true,
				fontScale: 3,
				h1Scale: 4.5,
				h2Scale: 3.5,
				h3Scale: 2.5,
				pSize: 1.5,
				pLineHeight: 1.5,
				pSpacing: 1,
				sidePadding: 6.4
			}
		};
	},
	actions: {
		switchPreviewState() {
			this.previewState = !this.previewState;
		},
		/** Play/stop as triggered by the user: playing always switches to the preview. */
		togglePlayback() {
			this.playState = !this.playState;
			if (!this.previewState) this.previewState = true;
		},
		setSpeed(newSpeed: number) {
			this.speed = Math.min(Math.max(Math.round(newSpeed), 1), 150);
		},
		setSettingsOpen() {
			this.settings.open = true;
		},
		setSettingsClosed() {
			this.settings.open = false;
		},

		toggleDirection() {
			this.settings.direction = !this.settings.direction;
		},
		toggleMirroredX() {
			this.settings.mirroredX = !this.settings.mirroredX;
		},
		toggleMirroredY() {
			this.settings.mirroredY = !this.settings.mirroredY;
		},
		toggleFullscreen() {
			this.fullscreen = !this.fullscreen;
		},
		exportSettings() {
			return {
				speed: this.speed,
				mirroredX: this.settings.mirroredX,
				mirroredY: this.settings.mirroredY,
				rotation: this.settings.rotation,
				colorText: this.settings.colorText,
				colorTheme: this.settings.colorTheme,
				colorBackground: this.settings.colorBackground,
				colorHighlight: this.settings.colorHighlight,
				fontScale: this.settings.fontScale,
				h1Scale: this.settings.h1Scale,
				h2Scale: this.settings.h2Scale,
				h3Scale: this.settings.h3Scale,
				pSize: this.settings.pSize,
				pLineHeight: this.settings.pLineHeight,
				pSpacing: this.settings.pSpacing,
				sidePadding: this.settings.sidePadding,
				direction: this.settings.direction
			};
		},

		applyClientOverrides(payload: Record<string, unknown>) {
			this.clientOverrides = { ...(this.clientOverrides ?? {}), ...payload };
			this.applyValues(payload);
			applyThemeFromStore(this);

			if (import.meta.client && this.isClientMode) {
				const network = useNetworkStore();
				if (network.projectId && network.instanceId) {
					persistClientOverrides(network.projectId, network.instanceId, this.clientOverrides);
				}
			}
		},

		applyValues(data: Record<string, unknown>) {
			if (data.speed !== undefined) this.speed = data.speed as number;
			if (data.mirroredX !== undefined) this.settings.mirroredX = data.mirroredX as boolean;
			if (data.mirroredY !== undefined) this.settings.mirroredY = data.mirroredY as boolean;
			if (data.rotation !== undefined) this.settings.rotation = normalizeRotation(data.rotation);
			if (data.colorText !== undefined) this.settings.colorText = data.colorText as string;
			if (data.colorTheme !== undefined) this.settings.colorTheme = data.colorTheme as string;
			if (data.colorBackground !== undefined) this.settings.colorBackground = data.colorBackground as string;
			if (data.colorHighlight !== undefined) this.settings.colorHighlight = data.colorHighlight as string;
			if (data.fontScale !== undefined) this.settings.fontScale = data.fontScale as number;
			if (data.h1Scale !== undefined) this.settings.h1Scale = data.h1Scale as number;
			if (data.h2Scale !== undefined) this.settings.h2Scale = data.h2Scale as number;
			if (data.h3Scale !== undefined) this.settings.h3Scale = data.h3Scale as number;
			if (data.pSize !== undefined) this.settings.pSize = data.pSize as number;
			if (data.pLineHeight !== undefined) this.settings.pLineHeight = data.pLineHeight as number;
			if (data.pSpacing !== undefined) this.settings.pSpacing = data.pSpacing as number;
			if (data.sidePadding !== undefined) this.settings.sidePadding = data.sidePadding as number;
		},

		/** Takes over values of the open document (a client's own overrides win) */
		importSettings(data: Record<string, unknown>) {
			this.applyValues(data);
			if (data.direction !== undefined) this.settings.direction = data.direction as boolean;
			if (this.isClientMode && this.clientOverrides) this.applyValues(this.clientOverrides);
			applyThemeFromStore(this);
		},

		setClientMode(value: boolean) {
			this.isClientMode = value;
			if (value) {
				this.previewState = true;
			} else {
				this.clientOverrides = null;
			}
		}
	}
});

if (import.meta.hot) {
	import.meta.hot.accept(acceptHMRUpdate(useStore, import.meta.hot));
}
