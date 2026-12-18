
install_zypper() {
	need zypper
	find_file rpm
	download
	# The package itself is not signed, it comes straight from the GitHub release
	as_root zypper --non-interactive install --allow-unsigned-rpm "$FILE"
	done_message "Installed. Start TeleCat from your app menu."
}
