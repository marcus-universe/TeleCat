#!/usr/bin/env bash
# Installs TeleCat and picks the right package for your Linux distribution
# Usage: curl -fsSL https://marcus-universe.github.io/TeleCat/install/install.sh | bash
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

install_deb() {
	need apt-get
	find_file deb
	download
	as_root apt-get install -y "$FILE"
	done_message "Installed. Start TeleCat from your app menu."
}

install_dnf() {
	need dnf
	find_file rpm
	download
	as_root dnf install -y "$FILE"
	done_message "Installed. Start TeleCat from your app menu."
}

install_zypper() {
	need zypper
	find_file rpm
	download
	# The package itself is not signed, it comes straight from the GitHub release
	as_root zypper --non-interactive install --allow-unsigned-rpm "$FILE"
	done_message "Installed. Start TeleCat from your app menu."
}

install_appimage() {
	local data="${XDG_DATA_HOME:-$HOME/.local/share}" app="$HOME/.local/bin/TeleCat.AppImage" entry
	find_file AppImage
	download
	run mkdir -p "$HOME/.local/bin" "$data/applications" "$data/icons/hicolor/scalable/apps"
	run install -m 755 "$FILE" "$app"
	run curl -fsSL -o "$data/icons/hicolor/scalable/apps/telecat.svg" "https://marcus-universe.github.io/TeleCat/logo.svg"
	entry="$data/applications/telecat.desktop"
	if [ "$DRY_RUN" = 1 ]; then
		say "would write: $entry"
	else
		printf '%s\n' "[Desktop Entry]" "Type=Application" "Name=TeleCat" "Comment=Teleprompter" \
			"Exec=\"$app\" %F" "Icon=telecat" "Terminal=false" "Categories=AudioVideo;" > "$entry"
	fi
	done_message "Installed to $app. Start TeleCat from your app menu. If it does not start, install FUSE 2 (Arch: fuse2, Debian: libfuse2)."
}

install_auto() {
	local ID="" ID_LIKE=""
	if [ -r /etc/os-release ]; then
		# shellcheck disable=SC1091
		. /etc/os-release
	fi
	say "Found: ${PRETTY_NAME:-unknown Linux}"
	case " $ID $ID_LIKE " in
		*" debian "*|*" ubuntu "*) install_deb ;;
		*suse*) install_zypper ;;
		*" fedora "*|*" rhel "*) install_dnf ;;
		*) install_appimage ;;
	esac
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
	install_auto
}
main "$@"
