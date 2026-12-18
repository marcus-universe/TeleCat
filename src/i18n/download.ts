import type { Lang } from "../lib/site";

const en = {
	title: "Download TeleCat for Windows, macOS, Linux, Android and iOS",
	description: "Free downloads for every platform, install scripts for Linux, and Docker commands for your own TeleCat server.",
	h1: "Get TeleCat",
	intro: "Free, no account, no trial. Pick your device and go.",
	version: "Version {version} from {date}",
	forYou: "Download for {os}",
	toLinux: "Install on Linux",
	all: "All releases",
	notes: "Release notes",
	missing: "Not part of version {version} yet",
	desktop: "On your computer",
	mobile: "On your phone or tablet",
	platforms: {
		windows: { name: "Windows", text: "Windows 10 and 11, 64-bit. The installer is right for most people, the MSI is for managed computers." },
		macos: { name: "macOS", text: "Open the DMG and drag TeleCat into Applications." },
		linux: { name: "Linux", text: "Packages and install scripts for your distribution are further down." },
		android: { name: "Android", text: "Download the APK on your phone and tap it. Android asks once whether apps from this source are allowed." },
		ios: { name: "iPhone and iPad", text: "TeleCat is not in the App Store. You install the IPA file from a computer." }
	},
	buttons: { exe: "Installer", msi: "MSI", dmg: "DMG", apk: "APK", ipa: "IPA", deb: "deb package", rpm: "rpm package", appimage: "AppImage", companion: "Companion module" },
	linux: {
		title: "Linux",
		text: "Pick your distribution, copy the line into a terminal, done. The script downloads the package from the GitHub release and installs it.",
		tabs: "Distribution",
		distros: [
			{ id: "auto", label: "Any distro", script: "install", kinds: ["deb", "rpm", "appimage"], text: "Detects your distribution and takes the matching package, or the AppImage if there is none." },
			{ id: "debian", label: "Debian, Ubuntu, Mint", script: "debian", kinds: ["deb"], text: "Installs the deb package with apt." },
			{ id: "fedora", label: "Fedora, RHEL", script: "fedora", kinds: ["rpm"], text: "Installs the rpm package with dnf." },
			{ id: "opensuse", label: "openSUSE", script: "opensuse", kinds: ["rpm"], text: "Installs the rpm package with zypper." },
			{ id: "arch", label: "Arch", script: "appimage", kinds: ["appimage"], text: "Puts the AppImage into ~/.local/bin and adds it to your app menu. It updates itself and needs the fuse2 package." },
			{ id: "other", label: "AppImage", script: "appimage", kinds: ["appimage"], text: "Works on almost every distribution, without root. The AppImage goes into ~/.local/bin and updates itself." }
		],
		read: "Read the script first",
		direct: "Or download the package yourself:",
		warn: "Version {version} has no Linux packages yet. Until the next release the script stops with a message and changes nothing.",
		terminal: "Terminal"
	},
	docker: {
		title: "Your own server with Docker",
		text: "One container with the web app and the sync server. Every device on your network opens it in the browser, desktop apps can connect too.",
		tabs: "Way to start the container",
		compose: "Docker Compose",
		postgres: "Compose with Postgres",
		run: "docker run",
		composeText: "Save this as docker-compose.yml and run “docker compose up -d” in the same folder. Projects stay in the telecat-data volume.",
		postgresText: "The same server with a Postgres database. Set POSTGRES_PASSWORD in an .env file next to it before the first start.",
		runText: "Starts the server right away. Projects stay in the telecat-data volume.",
		after: "Then open http://localhost:4000, or the address of the server from any other device.",
		docs: "Docker guide: settings, updates and backups"
	},
	companion: {
		title: "Stream Deck",
		text: "The module for Bitfocus Companion puts play, speed, pages and bookmarks on your buttons.",
		docs: "Set up Companion"
	},
	next: {
		title: "Installed? Here is what comes next",
		links: [["docs/getting-started/", "Write and prompt your first script"], ["docs/network/", "Share projects on your network"], ["docs/remote-control/", "Use your phone as the remote"], ["docs/projector/", "Set up projectors and prompter glass"]]
	}
};

const de: typeof en = {
	title: "TeleCat herunterladen für Windows, macOS, Linux, Android und iOS",
	description: "Kostenlose Downloads für jede Plattform, Install-Scripts für Linux und Docker-Befehle für deinen eigenen TeleCat-Server.",
	h1: "Hol dir TeleCat",
	intro: "Kostenlos, ohne Konto, ohne Testphase. Gerät aussuchen und los.",
	version: "Version {version} vom {date}",
	forYou: "Für {os} herunterladen",
	toLinux: "Unter Linux installieren",
	all: "Alle Releases",
	notes: "Versionshinweise",
	missing: "In Version {version} noch nicht enthalten",
	desktop: "Für deinen Rechner",
	mobile: "Für Handy und Tablet",
	platforms: {
		windows: { name: "Windows", text: "Windows 10 und 11, 64 Bit. Für die meisten passt der Installer, die MSI ist für verwaltete Rechner gedacht." },
		macos: { name: "macOS", text: "Öffne die DMG und zieh TeleCat in den Ordner Programme." },
		linux: { name: "Linux", text: "Pakete und Install-Scripts für deine Distribution findest du weiter unten." },
		android: { name: "Android", text: "Lade die APK auf dem Handy herunter und tippe sie an. Android fragt einmal, ob Apps aus dieser Quelle erlaubt sind." },
		ios: { name: "iPhone und iPad", text: "TeleCat gibt es nicht im App Store. Du installierst die IPA-Datei von einem Rechner aus." }
	},
	buttons: { exe: "Installer", msi: "MSI", dmg: "DMG", apk: "APK", ipa: "IPA", deb: "deb-Paket", rpm: "rpm-Paket", appimage: "AppImage", companion: "Companion-Modul" },
	linux: {
		title: "Linux",
		text: "Distribution auswählen, Zeile ins Terminal kopieren, fertig. Das Script lädt das Paket aus dem GitHub-Release und installiert es.",
		tabs: "Distribution",
		distros: [
			{ id: "auto", label: "Jede Distro", script: "install", kinds: ["deb", "rpm", "appimage"], text: "Erkennt deine Distribution und nimmt das passende Paket. Gibt es keines, nimmt es das AppImage." },
			{ id: "debian", label: "Debian, Ubuntu, Mint", script: "debian", kinds: ["deb"], text: "Installiert das deb-Paket mit apt." },
			{ id: "fedora", label: "Fedora, RHEL", script: "fedora", kinds: ["rpm"], text: "Installiert das rpm-Paket mit dnf." },
			{ id: "opensuse", label: "openSUSE", script: "opensuse", kinds: ["rpm"], text: "Installiert das rpm-Paket mit zypper." },
			{ id: "arch", label: "Arch", script: "appimage", kinds: ["appimage"], text: "Legt das AppImage in ~/.local/bin ab und trägt es ins App-Menü ein. Es aktualisiert sich selbst und braucht das Paket fuse2." },
			{ id: "other", label: "AppImage", script: "appimage", kinds: ["appimage"], text: "Läuft auf fast jeder Distribution, ohne Root-Rechte. Das AppImage landet in ~/.local/bin und aktualisiert sich selbst." }
		],
		read: "Script vorher lesen",
		direct: "Oder lade das Paket selbst herunter:",
		warn: "Version {version} enthält noch keine Linux-Pakete. Bis zum nächsten Release bricht das Script mit einer Meldung ab und ändert nichts.",
		terminal: "Terminal"
	},
	docker: {
		title: "Dein eigener Server mit Docker",
		text: "Ein Container mit Web-App und Sync-Server. Jedes Gerät in deinem Netzwerk öffnet ihn im Browser, auch Desktop-Apps können sich verbinden.",
		tabs: "Startart des Containers",
		compose: "Docker Compose",
		postgres: "Compose mit Postgres",
		run: "docker run",
		composeText: "Speichere das als docker-compose.yml und starte im selben Ordner „docker compose up -d“. Die Projekte liegen im Volume telecat-data.",
		postgresText: "Derselbe Server mit einer Postgres-Datenbank. Setze vor dem ersten Start POSTGRES_PASSWORD in einer .env-Datei daneben.",
		runText: "Startet den Server sofort. Die Projekte liegen im Volume telecat-data.",
		after: "Öffne danach http://localhost:4000 oder von einem anderen Gerät die Adresse des Servers.",
		docs: "Docker-Anleitung: Einstellungen, Updates und Backups"
	},
	companion: {
		title: "Stream Deck",
		text: "Das Modul für Bitfocus Companion legt Play, Tempo, Pages und Lesezeichen auf deine Tasten.",
		docs: "Companion einrichten"
	},
	next: {
		title: "Installiert? So geht es weiter",
		links: [["docs/getting-started/", "Dein erstes Skript schreiben und prompten"], ["docs/network/", "Projekte im Netzwerk freigeben"], ["docs/remote-control/", "Dein Handy als Fernbedienung nutzen"], ["docs/projector/", "Projektoren und Prompter-Glas einrichten"]]
	}
};

export const downloadText: Record<Lang, typeof en> = { en, de };
