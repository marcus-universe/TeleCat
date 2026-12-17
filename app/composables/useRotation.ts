export type Rotation = 0 | 90 | 180 | 270;

export const ROTATIONS: Rotation[] = [0, 90, 180, 270];

/** Any stored/remote value → a valid rotation (−90 is stored as 270) */
export function normalizeRotation(value: unknown): Rotation {
	const n = ((Math.round(Number(value) / 90) * 90) % 360 + 360) % 360;
	return (ROTATIONS as number[]).includes(n) ? n as Rotation : 0;
}

/** Options for a rotation picker; 270° is shown as −90° */
export function rotationOptions() {
	return ROTATIONS.map((value) => ({ value, label: value === 270 ? "−90°" : `${value}°` }));
}
