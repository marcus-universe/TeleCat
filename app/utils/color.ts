/** Shared colour helpers (previously duplicated in several components). */

/** "#rrggbb" → "r, g, b" (the legacy format used for --prompt_bg) */
export function hexToRgbString(hex: string): string {
	const value = Number.parseInt(hex.replace("#", ""), 16);
	if (!Number.isFinite(value)) return "0, 0, 0";
	return `${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}`;
}

/** "r, g, b" or "#rgb"/"#rrggbb" → "#rrggbb" */
export function toHexColor(value: string | null | undefined): string {
	if (!value) return "#000000";
	const trimmed = value.trim();
	if (trimmed.startsWith("#")) {
		if (trimmed.length === 4) {
			return `#${[...trimmed.slice(1)].map((c) => c + c).join("")}`.toLowerCase();
		}
		return trimmed.slice(0, 7).toLowerCase();
	}
	// "r, g, b" (legacy --prompt_bg) or "rgb(r g b / a)" / "rgb(r, g, b)" – alpha is dropped
	const inner = trimmed.replace(/^rgba?\(/i, "").replace(/\)$/, "").split("/")[0]!;
	const parts = inner.split(/[\s,]+/).filter(Boolean).map((part) => Number.parseInt(part, 10));
	if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return "#000000";
	return `#${parts.map((n) => Math.min(255, Math.max(0, n)).toString(16).padStart(2, "0")).join("")}`;
}

function channelToLinear(c: number) {
	const s = c / 255;
	return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(hex: string) {
	const value = Number.parseInt(toHexColor(hex).slice(1), 16);
	const r = channelToLinear((value >> 16) & 255);
	const g = channelToLinear((value >> 8) & 255);
	const b = channelToLinear(value & 255);
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast ratio between two colours (any format accepted by toHexColor) */
export function contrastRatio(a: string, b: string) {
	const la = relativeLuminance(a);
	const lb = relativeLuminance(b);
	return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
