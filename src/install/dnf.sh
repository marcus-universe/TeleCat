
install_dnf() {
	need dnf
	find_file rpm
	download
	as_root dnf install -y "$FILE"
	done_message "Installed. Start TeleCat from your app menu."
}
