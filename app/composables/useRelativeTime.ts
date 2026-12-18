/** "5 minutes ago" in the app language, updated every 30 seconds; `absolute` for the tooltip */
export function useRelativeTime() {
	const { locale } = useI18n();
	const now = useNow({ interval: 30_000 });
	const formatter = computed(() => new Intl.RelativeTimeFormat(locale.value, { numeric: "auto" }));

	const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
		["year", 31_536_000],
		["month", 2_592_000],
		["week", 604_800],
		["day", 86_400],
		["hour", 3600],
		["minute", 60]
	];

	function relative(value: number) {
		const seconds = Math.min(0, (value - now.value.getTime()) / 1000);
		const [unit, size] = UNITS.find(([, size]) => -seconds >= size) ?? ["second", 1];
		// Under a minute: "now"
		return formatter.value.format(unit === "second" ? 0 : Math.trunc(seconds / size), unit);
	}

	function absolute(value: number) {
		return new Date(value).toLocaleString(locale.value);
	}

	return { relative, absolute };
}
