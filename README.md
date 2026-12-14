# Windhawk Configuration Manager

Experimental Windows-only prototype. Use Git Bash: `npm install`, then `npm start`. For saving, launch Git Bash as administrator. Start with a noncritical mod. No application bundler; postinstall generates a browser import map for installed ESM dependencies. Dependency compatibility has not been tested on Windows or with npm installation in the development environment.

## Architecture
- main.cjs: privileged registry access, source discovery, YAML parsing, backups and IPC.
- preload.cjs: narrow context bridge.
- renderer.mjs: Vue Composition API, reactive state, computed filtering, BootstrapVueNext components and runtime template.
- index.html: shell and small layout stylesheet.
- setup.cjs: import map generation (not compilation).

## Use
Select a mod, edit settings, apply. Existing raw values are available even when source discovery fails. Load source lets you select a .wh.cpp manually. Defaults stages known scalar defaults; Revert discards staged changes. Backups are JSON in Electron userData/backups; restore is manual in this version. Only changed REG_SZ and REG_DWORD values are written; removed array registry values are deleted after backup. Writes are sequential, not atomic. A failed write may leave partial changes; reload and inspect. SettingsChangeTime is written after successful writes. The actual engine response must be verified locally.

## Limitations
Registry layout assumes standard 64-bit Windhawk 1.x installation. Source discovery checks common locations only. Array entries are grouped by index. Add, duplicate, remove and reorder top-level arrays; nested arrays support add/remove. The final entry cannot be removed because Windhawk may restore defaults. Empty schemas cannot be expanded. Raw values are available as fallback. Enable/disable, snapshot restore UI, color/file pickers and portable installations are not implemented. No live Windows or dependency testing was possible. Do not treat this as production-ready.

## Interface preferences

Choose Font size in the header (10–22 px). Changes apply immediately and are saved locally. The interface uses Rubik430 with Segoe UI fallback. CSS is in styles.css. Launch with electron . after installing dependencies; startup regenerates the import map.

### Window persistence
Window size, position and maximized state are saved automatically in `window-state.json` in Electron userData. Restored bounds are clamped to an available display. Delete that file while the app is closed to reset window geometry.

## Administrator access

On startup the app checks its Windows access token and requests elevation through UAC if needed. Declining elevation closes the app without writing settings. Saves also check elevation before writing. Registry writes remain sequential, not transactional.

## Application icon

Place `default.ico` or `default.png` beside `main.cjs` and restart Electron.
The ICO takes precedence when both exist. If neither exists, Electron uses its
normal default icon. This sets the window/taskbar icon; a Windows shortcut's
icon or a packaged executable's embedded icon must be configured separately.

A ready-to-use default.ico is included in the project root. Replace it to customize the application icon.

## Packaging

Use the updated `package` utility, which runs the `prepare:package` script automatically before packaging. Packaged apps do not regenerate the import map or change into the ASAR archive.
