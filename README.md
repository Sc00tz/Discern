# Discern

A web-based music tagger built on the engine of [MusicBrainz Picard](https://picard.musicbrainz.org/).
Run it in Docker next to your music, then cluster, look up, match, tag and rename files from any browser.

![Discern matching files to an album](docs/screenshot.png)

Discern doesn't stream a desktop app into the browser. It runs Picard's own tagging engine
headlessly: the same clustering, MusicBrainz lookups, matching, tag writing, cover art and file
naming scripts as the desktop app. A web interface laid out like Picard's sits on top.

> Discern is an independent project. It is not made or endorsed by MetaBrainz or the Picard team.

## What works

- **Files and clusters on the left, albums on the right**, as in Picard. Drag files or clusters onto an
  album or track to match them by hand; drag tracks or files back onto the left pane to unmatch them.
- **Match quality as Picard shows it**: each track's icon fills from red to green with how well its file
  matches, poor matches are tinted red, and the Match column gives the percentage.
- **Columns**: right-click a header (or use the ☰ button) to show any of Picard's columns, plus
  Release Type, Release Status, Release Country, Label and Original Year. Click a header to sort; drag
  column edges and the dividers between panes to resize. Your choices are kept in the browser.
- **Cluster**, **Lookup** (MusicBrainz search), **Scan** (AcoustID fingerprints), **Save**, **Remove**
  and **Refresh**.
- **Load a release** by pasting its MusicBrainz link or ID.
- **Choose the release yourself**: **Releases** (toolbar or right-click) searches MusicBrainz for the
  selected cluster, files or album, ranked by Picard's matching, with cover thumbnails. **Other versions**
  lists every release of an album's release group (as Picard's "Other versions" menu does) and switches
  the album to the one you pick, matching the files again.
- **Plugins**: install Picard 3 plugins from their git repository under Options → Plugins.
- **Original value and new value for every tag**, with additions, changes and removals highlighted.
  Double-click a new value to edit it. You can also undo a change, remove a tag or add a tag. Several
  selected items are edited together.
- **Cover art**: fetched from the Cover Art Archive, then embedded in tags or saved as files, as you choose.
- **File naming scripts** in Picard's scripting language, with Picard's presets and a live preview.
  Your existing Picard scripts work unchanged.
- **Options**: the common settings on one page, plus a searchable list of every Picard option.
- **Picard's own messages**, such as a missing AcoustID key, show in the status bar.

Picard itself is pinned to an exact commit (`PICARD_REF` in the [Dockerfile](Dockerfile)). Updating
Discern's Picard means changing that one line.

## Quick start

```sh
mkdir discern && cd discern
curl -O https://raw.githubusercontent.com/Sc00tz/Discern/main/docker-compose.yml
# edit docker-compose.yml: your music folder, PUID/PGID (run `id` to see yours), optionally a password
docker compose up -d
```

Then open `http://<your-server>:8080`, click **Add** and pick a folder.

To build the image yourself: `docker build -t discern .`

### Settings

| Variable | Default | |
|---|---|---|
| `PUID` / `PGID` | `1000` | User and group Discern runs as. Files it writes belong to them. |
| `DISCERN_PASSWORD` | *(none)* | Requires this password (any user name) in the browser. |
| `DISCERN_ACOUSTID_KEY` | *(none)* | Your AcoustID API key, for **Scan**. When set, it can't be changed in Options. |
| `DISCERN_MUSIC_DIRS` | every folder you mount | Folders Discern may read, tag and move files in. By default, every folder mounted into the container (except `/config`). Set it, separated by `:`, to limit Discern to some of them. |
| `DISCERN_PORT` | `8080` | Port inside the container. |
| `TZ` | | Time zone for log timestamps. |

Picard's settings live in `/config/Picard.ini` (the same format the desktop app uses). Discern's
cache and data live next to it.

### Safety

- Discern only reads, writes and moves files inside the music folders you mount. Paths from the
  browser are checked against those folders, symlinks included. **Move files** can't be turned on
  until its destination folder is inside one of them.
- **Remove** only takes items out of Discern. Nothing is deleted from disk.
- Set `DISCERN_PASSWORD`, or keep the port on a trusted network or behind a reverse proxy with
  authentication. Anyone who can reach Discern can retag and move your music.

## Using it

1. **Add** a folder. Its files appear under *Unclustered Files*.
2. **Cluster** groups the files into albums using their existing tags. Then **Lookup** finds each cluster
   on MusicBrainz, or **Scan** identifies single files by their audio fingerprint.
3. Check the matches on the right. Each track's dot shows how well its file matched: green is good, red is
   poor, hollow means no file. Click a track to compare its tags.
4. **Save** writes the tags and, if you've turned on renaming or moving in Options, renames and moves the
   files with your naming script.

Shortcuts: `Ctrl/⌘+S` save, `Ctrl/⌘+U` cluster, `Ctrl/⌘+L` lookup, `Ctrl/⌘+Y` scan, `Delete` remove,
`Ctrl/⌘+A` select all. Shift- and Ctrl/⌘-click select several items.

**Scan** needs a free AcoustID API key from [acoustid.org](https://acoustid.org/api-key). Set it as
`DISCERN_ACOUSTID_KEY` in `docker-compose.yml`, or enter it under Options → Fingerprinting.

## Not there yet

- **Your library and what's missing.** Discern will index the whole music folder and compare it with each
  artist's discography on MusicBrainz. This is the next milestone.
- Plugin menu actions and plugin options pages (their settings show as plain checkboxes and fields instead).
- MusicBrainz login (collections, ratings) and CD lookups.
- The working set lives in memory. Restarting the container forgets unsaved matches (saved files are safe).
- One shared workspace: two browsers open at once see and change the same files.
- English only.

## Plugins

Options → Plugins installs a Picard 3 plugin from its git URL, for example
`https://github.com/izaz4141/picard-lrclib` for lyrics. Plugins and their settings are kept in `/config`.

Picard loads a plugin without its desktop window only if the plugin says it supports that
(`interfaces = ["headless"]` in its `MANIFEST.toml`). Most plugins predate that setting. For those,
Discern offers **Enable anyway**. Their automatic parts, such as LRCLIB fetching lyrics when files are
matched or saved, generally work. Their menu actions and dialogs don't, because there's no desktop window.
A plugin that tries to open a dialog is logged instead, and any question it asks is answered "no".

Plugins are code that runs inside Discern with access to your music folders. Install only ones you trust.

## How it works

```
browser ── HTTP + WebSocket ──▶ FastAPI (web thread)
                                    │  hands every call to ▼
                         Picard's HeadlessTagger + Workspace (Qt event loop, main thread)
                                    │
                         mutagen · MusicBrainz · Cover Art Archive · AcoustID
```

- `backend/discern/engine.py`: runs Picard's headless tagger, which Picard ships for its
  `picard-cli`, on the main thread. Calls from the web thread run there, because Picard's objects
  are Qt objects.
- `backend/discern/model.py`: converts Picard's working set to JSON, and maps the UI's actions,
  tag edits, options and naming scripts onto Picard's own functions.
- `frontend/`: React and TypeScript, built with Vite.

### Development

```sh
# Picard's source, at the commit in the Dockerfile
git clone https://github.com/metabrainz/picard ../picard
python -m venv .venv && . .venv/bin/activate
pip install -r backend/requirements-dev.txt    # on macOS also: pip install pyobjc-framework-Cocoa

# tests
cd backend && PYTHONPATH=../../picard python -m pytest

# run the backend against a test music folder, then the UI with hot reload
cd backend && PYTHONPATH=../../picard DISCERN_MUSIC_DIRS=$HOME/Music DISCERN_CONFIG_DIR=/tmp/discern python -m discern
cd frontend && npm install && npm run dev
```

## License

GPL-2.0-or-later, the same as MusicBrainz Picard, whose code Discern runs. See [LICENSE](LICENSE).
The match and file icons in `frontend/public/picard-icons/` are MusicBrainz Picard's, under the same license.
MusicBrainz and Picard are trademarks of the MetaBrainz Foundation.
