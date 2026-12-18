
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
