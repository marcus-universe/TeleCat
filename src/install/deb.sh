
install_deb() {
	need apt-get
	find_file deb
	download
	as_root apt-get install -y "$FILE"
	done_message "Installed. Start TeleCat from your app menu."
}
