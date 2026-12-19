import type { Lang } from "../lib/site";

const en = {
	title: "TeleCat – the open source teleprompter for you and your cat",
	description: "Free, open source teleprompter for Windows, macOS, Linux, Android and the browser. Write, prompt, sync and remote control your script.",
	hero: {
		h1: "The open source teleprompter for you and your cat.",
		script: [
			"Write your script.",
			"Click or press space to pause.",
			"Look into the camera and talk.",
			"Lost your place? Scroll back.",
			"Reading through glass? Mirror it.",
			"Your phone is the remote.",
			"Purr."
		],
		play: "Play",
		pause: "Pause",
		screen: "Prompter demo",
		lede: "TeleCat is free and runs on Windows, macOS, Linux, Android and in your browser.",
		download: "Download TeleCat",
		demo: "Try it in your browser"
	},
	demo: {
		title: "Take it for a walk",
		text: "This is the real app. It runs right here, needs no account and keeps your scripts in this browser.",
		start: "Start TeleCat here",
		open: "Open in a new tab",
		frame: "TeleCat web app",
		alt: "The TeleCat editor with a script about a cat"
	},
	features: {
		title: "What it can do",
		write: {
			title: "Write and prompt in one window",
			text: "Format your script with headings, highlights and images, then switch to the preview and press space. Type Markdown if you like, it turns into formatting as you go.",
			alt: "A script in the TeleCat editor with the formatting toolbar",
			alt2: "The same script as large prompter text with a reading arrow"
		},
		pages: {
			title: "One project, many pages",
			text: "Give every scene or speaker a page with its own speed and text size. Bookmarks take you straight back to the spot you need.",
			alt: "The page menu with several pages of a project"
		},
		sync: {
			title: "Every screen on the same line",
			text: "Share a project on your network and edit it together. Screens that show the same page scroll in step, so the talent and the director read the same line."
		},
		remote: {
			title: "Your phone is the remote",
			text: "Open TeleCat on your phone and control play, speed, position and pages. Pick one screen or all of them at once.",
			alt: "The remote control page on a phone with a big play area and the active screens above it"
		},
		projector: {
			title: "Projectors for every monitor",
			text: "Put the script full screen on any connected monitor. Each projector has its own page, mirroring and rotation, which is what prompter glass needs."
		},
		controls: {
			title: "Press whatever you have",
			text: "Keyboard, MIDI faders, game controllers, Stream Deck through Bitfocus Companion, and lighting desks through OSC. Every key and button can be reassigned.",
			alt: "The controls settings with keyboard shortcuts for play, direction and speed",
			list: "Supported input devices",
			items: ["Keyboard", "MIDI", "Game controller", "Stream Deck", "OSC"]
		},
		themes: {
			title: "27 themes, or your own",
			text: "From plain black and white to Catppuccin, Nord and Synthwave. Change any colour and save the result as your own theme.",
			alt: "TeleCat in the {name} theme",
			stop: "Stop the moving themes",
			go: "Let the themes move",
			previous: "Previous themes",
			next: "Next themes"
		},
		files: {
			title: "Bring your script, take it with you",
			text: "Drop Word, PDF, Markdown or TeleCat files on the dashboard, done. Export to Word, PDF, ODT or Markdown, one file per page or everything in one.",
			alt: "The export dialog with a format for each page"
		}
	},
	closing: {
		title: "Ready when you are. The cat is already sitting on the keyboard.",
		download: "Download TeleCat",
		github: "View on GitHub"
	},
	docsLink: {
		sync: "How sync works",
		remote: "Connect your phone",
		projector: "Set up projectors",
		controls: "All shortcuts and devices",
		files: "Files and formats"
	}
};

const de: typeof en = {
	title: "TeleCat – der Open-Source-Teleprompter für dich und deine Katze",
	description: "Kostenloser Open-Source-Teleprompter für Windows, macOS, Linux, Android und den Browser. Skripte schreiben, prompten, synchronisieren und fernsteuern.",
	hero: {
		h1: "Der Open-Source-Teleprompter für dich und deine Katze.",
		script: [
			"Schreib dein Skript.",
			"Klick oder Leertaste: Pause.",
			"Schau in die Kamera und sprich.",
			"Zeile verpasst? Scroll zurück.",
			"Du liest durch Glas? Spiegel es.",
			"Dein Handy ist die Fernbedienung.",
			"Schnurr."
		],
		play: "Abspielen",
		pause: "Pause",
		screen: "Prompter-Demo",
		lede: "TeleCat ist kostenlos und läuft auf Windows, macOS, Linux, Android und in deinem Browser.",
		download: "TeleCat herunterladen",
		demo: "Im Browser ausprobieren"
	},
	demo: {
		title: "Lass die Katze aus dem Sack",
		text: "Das hier ist die echte App. Sie läuft direkt auf dieser Seite, braucht kein Konto und speichert deine Skripte in diesem Browser.",
		start: "TeleCat hier starten",
		open: "In neuem Tab öffnen",
		frame: "TeleCat Web-App",
		alt: "Der TeleCat-Editor mit einem Skript über eine Katze"
	},
	features: {
		title: "Was TeleCat kann",
		write: {
			title: "Schreiben und prompten in einem Fenster",
			text: "Gestalte dein Skript mit Überschriften, Markierungen und Bildern, wechsle in die Vorschau und drück die Leertaste. Markdown geht auch und wird beim Tippen zur Formatierung.",
			alt: "Ein Skript im TeleCat-Editor mit der Formatierungsleiste",
			alt2: "Dasselbe Skript als großer Prompter-Text mit Lesepfeil"
		},
		pages: {
			title: "Ein Projekt, viele Pages",
			text: "Gib jeder Szene oder Person eine eigene Page mit eigenem Tempo und eigener Schriftgröße. Lesezeichen bringen dich direkt zurück an die richtige Stelle.",
			alt: "Das Page-Menü mit mehreren Pages eines Projekts"
		},
		sync: {
			title: "Alle Bildschirme in derselben Zeile",
			text: "Gib ein Projekt im Netzwerk frei und bearbeitet es gemeinsam. Bildschirme mit derselben Page scrollen im Gleichschritt, vor der Kamera und in der Regie."
		},
		remote: {
			title: "Dein Handy ist die Fernbedienung",
			text: "Öffne TeleCat auf dem Handy und steuere Wiedergabe, Tempo, Position und Pages. Wähle einen Bildschirm oder alle gleichzeitig.",
			alt: "Die Fernbedienung auf dem Handy mit einer großen Play-Fläche und den aktiven Bildschirmen darüber"
		},
		projector: {
			title: "Projektoren für jeden Monitor",
			text: "Zeig das Skript im Vollbild auf jedem angeschlossenen Monitor. Jeder Projektor hat eine eigene Page, Spiegelung und Rotation, genau das braucht Prompter-Glas."
		},
		controls: {
			title: "Drück, was du gerade hast",
			text: "Tastatur, MIDI-Fader, Gamecontroller, Stream Deck über Bitfocus Companion und Lichtpulte über OSC. Jede Taste und jeder Regler lässt sich neu belegen.",
			alt: "Die Steuerungs-Einstellungen mit Tastenkürzeln für Wiedergabe, Richtung und Tempo",
			list: "Unterstützte Eingabegeräte",
			items: ["Tastatur", "MIDI", "Gamecontroller", "Stream Deck", "OSC"]
		},
		themes: {
			title: "27 Themes oder dein eigenes",
			text: "Von schlichtem Schwarz-Weiß bis Catppuccin, Nord und Synthwave. Ändere jede Farbe und speichere das Ergebnis als eigenes Theme.",
			alt: "TeleCat im Theme {name}",
			stop: "Themes anhalten",
			go: "Themes laufen lassen",
			previous: "Vorherige Themes",
			next: "Nächste Themes"
		},
		files: {
			title: "Skript mitbringen, Skript mitnehmen",
			text: "Zieh Word-, PDF-, Markdown- oder TeleCat-Dateien aufs Dashboard, fertig. Exportiere als Word, PDF, ODT oder Markdown, eine Datei pro Page oder alles zusammen.",
			alt: "Der Export-Dialog mit einem Format für jede Page"
		}
	},
	closing: {
		title: "Bereit, wenn du es bist. Die Katze sitzt schon auf der Tastatur.",
		download: "TeleCat herunterladen",
		github: "Auf GitHub ansehen"
	},
	docsLink: {
		sync: "So funktioniert der Sync",
		remote: "Handy verbinden",
		projector: "Projektoren einrichten",
		controls: "Alle Kürzel und Geräte",
		files: "Dateien und Formate"
	}
};

export const landing: Record<Lang, typeof en> = { en, de };
