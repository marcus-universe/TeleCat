# companion-module-telecat

Bitfocus Companion module for the TeleCat teleprompter. User documentation: [companion/HELP.md](companion/HELP.md).

It talks to the TeleCat sync server (desktop app with network sharing enabled, or the Docker server) over the session channel `/ws`; the protocol is described in `app/composables/project/remoteProtocol.ts`. TeleCat instances on the LAN are found through the mDNS service `_telecat._tcp` (`bonjourQueries` in `companion/manifest.json`).

Built on `@companion-module/base` 1.14, which runs in Companion 4.0 and newer.

## Install

```bash
cd companion-module-telecat
npm install
npm run package        # writes telecat-<version>.tgz
```

In Companion: **Modules → Import module package** and choose the `.tgz`.

For development, set **Developer modules path** in the Companion launcher to the folder that contains `companion-module-telecat`; Companion reloads the module when files change.

## Test

```bash
TELECAT_URL=http://127.0.0.1:4000 npm test
```

Runs the module's connection and actions against a running TeleCat server with two simulated instances. Set `TELECAT_PASSWORD` if the server has one.
