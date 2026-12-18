
# Everything runs from here, so a half-loaded script does nothing
main() {
	local arg
	for arg in "$@"; do
		case "$arg" in
			--dry-run) DRY_RUN=1 ;;
			*) die "Unknown option: $arg (only --dry-run is supported)" ;;
		esac
	done
	[ "$(uname -s)" = Linux ] || die "This script is for Linux. Other systems: https://marcus-universe.github.io/TeleCat/download/"
	__INSTALL__
}
main "$@"
