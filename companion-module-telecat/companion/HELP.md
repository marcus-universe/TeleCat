## TeleCat

Remote control for the [TeleCat](https://github.com/marcus-universe/TeleCat) teleprompter.

### Setup

1. In TeleCat open **Settings → Controls → Companion** and switch on access. The tab shows the address, the name and (if set) the password.
2. Add this connection in Companion. TeleCat instances on the same network are listed under **TeleCat instance**. Pick one, or choose **Manual** and enter the address and port shown in TeleCat (default port 4000).
3. Enter the password only if one is set in TeleCat.

One connection reaches every TeleCat that uses the same server: the desktop app you connect to, other desktop apps and browsers that opened a project from it, and their projector windows.

Discovery uses mDNS. A TeleCat Docker server only announces itself with `TELECAT_MDNS=1` and host networking; otherwise enter its address manually.

### Targets

Every action and feedback has a **Target**:

- **All TeleCat instances**
- one instance, by the name shown in TeleCat (e.g. `Studio A`)
- one projector of an instance

Instances are addressed by name, so buttons keep working after TeleCat restarts. Give each computer its own name in the TeleCat dashboard.

Projectors showing their own page support Play, Stop, speed, direction, jump to start/end, bookmarks and page selection. Step scrolling and next/previous page act on main windows only.

### Actions

Play, Stop, Play/Stop, speed faster/slower, set speed, scroll up/down, jump to start/end, change direction, next/previous page, show page (by name or `#position`), jump to bookmark (by name), toggle preview, toggle mirroring, set rotation.

### Feedbacks

Playing, scrolling backwards, page is shown, instance is online.

### Variables

`$(telecat:instances)`, `$(telecat:playing_count)` and per instance (name in lower case, other characters as `_`): `…_playing`, `…_speed`, `…_page`, `…_project`, e.g. `$(telecat:studio_a_speed)`.
