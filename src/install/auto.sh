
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
