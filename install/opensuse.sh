#!/usr/bin/env bash
# Installs TeleCat on openSUSE (.rpm)
# Usage: curl -fsSL https://marcus-universe.github.io/TeleCat/install/opensuse.sh | bash
# Only show what would happen: curl -fsSL … | bash -s -- --dry-run
set -euo pipefail

REPO="marcus-universe/TeleCat"
RELEASES="https://github.com/$REPO/releases"
API="${TELECAT_API:-https://api.github.com/repos/$REPO/releases/latest}"
DRY_RUN=0
TMP=""

say() { printf '\033[1;35m%s\033[0m %s\n' "TeleCat" "$*"; }
die() { printf '\033[1;31mTeleCat\033[0m %s\n' "$*" >&2; exit 1; }
run() { if [ "$DRY_RUN" = 1 ]; then say "would run: $*"; else "$@"; fi; }
need() { command -v "$1" >/dev/null 2>&1 || die "\"$1\" is missing. Please install it and try again."; }
cleanup() { if [ -n "$TMP" ]; then rm -rf -- "$TMP"; fi; }
trap cleanup EXIT

as_root() {
	if [ "$(id -u)" = 0 ]; then run "$@"
	elif [ "$DRY_RUN" = 1 ]; then run sudo "$@"
	else need sudo; sudo "$@"
	fi
}

# Sets URL to the newest file with the given ending that fits this computer
find_file() {
	local ending="$1" json links arch
	case "$(uname -m)" in
		x86_64|amd64) arch='(amd64|x86_64|x64)' ;;
		aarch64|arm64) arch='(arm64|aarch64)' ;;
		*) die "There is no TeleCat package for $(uname -m) computers." ;;
	esac
	need curl
	json="$(curl -fsSL "$API")" || die "Could not reach GitHub. Try again later or download by hand: $RELEASES"
	links="$(printf '%s' "$json" | grep -o '"browser_download_url": *"[^"]*"' | cut -d '"' -f 4 || true)"
	URL="$(printf '%s\n' "$links" | grep -E "${arch}[^/]*\\.${ending}\$" | head -n 1 || true)"
	[ -n "$URL" ] || die "The current release has no .$ending file for this computer yet. See $RELEASES"
}

# Sets FILE to the downloaded file
download() {
	TMP="$(mktemp -d)"
	chmod 755 "$TMP"
	FILE="$TMP/${URL##*/}"
	say "Downloading $URL"
	run curl -fL --progress-bar -o "$FILE" "$URL"
}

done_message() {
	if [ "$DRY_RUN" = 1 ]; then say "Dry run finished, nothing was changed."; else say "$*"; fi
}

install_zypper() {
	need zypper
	find_file rpm
	download
	# The package itself is not signed, it comes straight from the GitHub release
	as_root zypper --non-interactive install --allow-unsigned-rpm "$FILE"
	done_message "Installed. Start TeleCat from your app menu."
}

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
	install_zypper
}
main "$@"
