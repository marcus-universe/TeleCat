<p align="center">
<a href="https://marcus-universe.github.io/TeleCat/" target="_blank">
    <img width="400" src="https://raw.githubusercontent.com/marcus-universe/TeleCat/main/public/SVG/logo_wide.svg" alt="logo">
</a>
</p>
<center>
<div align="center">
<img src="https://img.shields.io/github/license/marcus-universe/TeleCat.svg" />
<img src="https://img.shields.io/github/downloads/marcus-universe/TeleCat/total.svg" />
<img src="https://img.shields.io/github/package-json/v/marcus-universe/TeleCat?style=for-the-badge.svg" />
</div>
</center>
<p align="center">
Open Source Teleprompter App for you and your cat😺!
<br />

<h2>🚀 Features</h2>
<ul>
    <li>📜 Teleprompter</li>
    <li>🪶 Lightweight & Fast</li>
    <li>🔎 Open Source (MIT Licence)</li>
    <li>📝 Rich Text Editor with Markdown Input</li>
    <li>📄 Import & Export (Word, PDF, Markdown, ODT)</li>
    <li>🔄 Real-Time Sync & Remote Control</li>
    <li>🎛️ Keyboard, MIDI, Gamepad, Bitfocus Companion & OSC</li>
    <li>⏩ Speed Control</li>
    <li>🌈 Customizable</li>
</ul>

<h2> ▶️ Latest Releases:</h2>
<a href="https://github.com/marcus-universe/TeleCat/releases/latest" target="_blank">
    <img width="200" src="https://raw.githubusercontent.com/marcus-universe/TeleCat/main/public/SVG/download.svg" alt="logo">
</a>
<a href="https://marcus-universe.github.io/TeleCat/app/" target="_blank">
    <img width="200" src="https://raw.githubusercontent.com/marcus-universe/TeleCat/main/public/SVG/webview.svg" alt="logo">
</a>

<h2>🐳 Docker Compose</h2>

One container serves the web UI and the sync server for all devices in the network.

```bash
git clone https://github.com/marcus-universe/TeleCat.git
cd TeleCat
docker compose up -d
```

Open http://localhost:4000, or http://&lt;ip of the host&gt;:4000 on other devices. Desktop apps find the server with "Scan for servers" on the dashboard.

The included [docker-compose.yml](docker-compose.yml) stores the projects in Postgres. These variables can be set in a `.env` file next to it:

| Variable | Default | Meaning |
| :-- | :-- | :-- |
| `TELECAT_PORT` | `4000` | Port on the host |
| `TELECAT_NAME` | `TeleCat Server` | Name shown in the app |
| `TELECAT_PASSWORD` | none | Clients have to enter this password once |
| `POSTGRES_PASSWORD` | `telecat` | Password of the database |
| `TELECAT_OSC_PORT` | off | UDP port for OSC, usually `8000`. Also enable the `8000:8000/udp` line under `ports` |
| `TELECAT_OSC_FEEDBACK` | none | `host:port` that receives the state over OSC |

Without Postgres the server uses a SQLite file in `/data`:

```yaml
services:
  telecat:
    build: .
    restart: unless-stopped
    ports:
      - "4000:4000"
    volumes:
      - telecat-data:/data

volumes:
  telecat-data:
```

## ⌨️Default Keyboard Shortcuts

| Keys                                              | Action                        |
| :------------------------------------------------ | :---------------------------- |
| <kbd>Spacebar</kbd> | Play/Pause Scroll |
| <kbd>Enter</kbd> | Toggle Scroll-Direction |
| <kbd>Tab</kbd> | Switch to Edit-Mode |
| <kbd>F11</kbd> | Toggle Fullscreen-Mode |
| <kbd>Page Up</kbd> | Increase Scrollspeed by +10 |
| <kbd>Page Down</kbd> | Decrease Scrollspeed by -10 |

[More Markdown Shortcuts](https://tiptap.dev/docs/editor/core-concepts/keyboard-shortcuts)

<div align="center">

## IDE Tools used

<img src="https://img.shields.io/github/package-json/dependency-version/marcus-universe/TeleCat/nuxt.svg?logo=nuxt" />
<img src="https://img.shields.io/github/package-json/dependency-version/marcus-universe/TeleCat/@tauri-apps/api.svg?logo=tauri" />
<img src="https://img.shields.io/github/package-json/dependency-version/marcus-universe/TeleCat/pinia.svg" />
<br>
<img src="https://img.shields.io/github/package-json/dependency-version/marcus-universe/TeleCat/vue.svg?logo=vuedotjs" />
<img src="https://img.shields.io/github/package-json/dependency-version/marcus-universe/TeleCat/marked.svg?logo=markdown" />
<img src="https://img.shields.io/badge/typescript--blue?logo=typescript&logoColor=eeeeee" />
<br>
<img src="https://img.shields.io/badge/eslint--blue?logo=eslint&logoColor=eeeeee" />
<img src="https://img.shields.io/badge/rust--blue?logo=rust" />
</div>

<div align="center">

## License

MIT License © 2025-PRESENT [MarcusUniverse](https://github.com/marcus-universe)
</div>
