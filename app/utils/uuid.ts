/**
 * `crypto.randomUUID()` only exists in secure contexts. The web UI is also opened over plain
 * HTTP in the local network (http://<ip>:4000), where `getRandomValues()` is all there is.
 */
export function randomUUID(): string {
	if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
	const bytes = crypto.getRandomValues(new Uint8Array(16));
	bytes[6] = (bytes[6]! & 0x0F) | 0x40; // version 4
	bytes[8] = (bytes[8]! & 0x3F) | 0x80; // RFC 4122 variant
	const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
