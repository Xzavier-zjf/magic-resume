# Magic Resume for Windows

The Windows desktop app packages the existing Magic Resume editor and its local AI/export features with a Node server hosted inside Electron. It runs offline for editing, previewing and exporting; AI writing/import features still call the configured provider over the network.

## Download and install

Download the latest installer from:

<https://github.com/Xzavier-zjf/magic-resume/releases>

1. Download `Magic-Resume-Setup-<version>-x64.exe`.
2. Verify its SHA-256 with the attached `SHA256SUMS.txt`:

   ```powershell
   Get-FileHash .\Magic-Resume-Setup-2.1.1-x64.exe -Algorithm SHA256
   ```

3. Run the installer. It installs per user (no administrator elevation is requested) and creates a desktop and Start-menu shortcut.
4. SmartScreen may warn because this build is **not code-signed**. Only continue after checking that the checksum matches the one on the same GitHub Release. Do not disable antivirus or SmartScreen globally.
5. Uninstall from **Windows Settings → Installed apps → Magic Resume**. Resume data is intentionally kept on uninstall.

Supported for this release: Windows 10/11 x64. No macOS/Linux/ARM build, automatic updater, or Android package is included.

### Upgrading an existing installation

Releases from v2.1.1 onward keep the same Windows application identifier, product name and per-user installer identity. Close the running old version, then run the newer installer: it updates the existing installation in place, keeps the installation folder and leaves `%APPDATA%\MagicResume` (resume data, backups, exports, config and AI settings) untouched. Each release must have a higher package version; do not publish a new build under the previous version number. Uninstalling still keeps resume data unless you remove it yourself.

## Using the editor

- The app loads the production build from a loopback-only HTTP server on a random free port (`127.0.0.1`). The port is not exposed to the network.
- Resumes are stored as individual JSON files in `%APPDATA%\MagicResume\data\resumes`.
- **Settings → Agent / MCP 连接 → 更改目录** lets you choose a custom data folder. When the new folder has no resumes, the app moves resumes, backups and exports there after copying and verifying them; if it already has resumes, the app offers to use that existing data instead. The preference is saved in `%APPDATA%\MagicResume\config.json` and the app restarts automatically. Restart any Agent using the MCP server so it re-reads the new directory. **恢复默认目录** returns to `%APPDATA%\MagicResume\data` using the same rules.
- `MAGIC_RESUME_DATA_DIR` is an advanced per-process override. While it is set, the in-app directory controls are disabled and the environment path takes precedence over the saved preference.
- Previous versions are kept under the selected data directory's `backups\<resume-id>` (bounded per resume). Exports are written to `exports`.
- The data directory is the same one used by the bundled MCP server. The MCP server reads the saved directory preference automatically when `MAGIC_RESUME_DATA_DIR` is unset. The desktop app watches it for Agent writes. If both sides edit a resume at once, the repository revision check prevents silent overwrite: your local edits are saved as a new **conflict copy** and the external version is reloaded.
- **Export** uses the existing native JSON, Markdown/PDF browser export; Electron shows a Save dialog for downloads.
- **AI settings** remain local to the desktop app. API keys are never written into resume files, not exposed through MCP, and are not shared with your Agent. The Agent uses its own model to write via MCP and needs no key from Magic Resume.
- The old browser **Sync Directory** card is hidden in the desktop app because the native file repository replaces it. Browser resume localStorage is not read by the desktop app.

### Migrating resumes from the web version

1. In the browser, open the resume and export it as JSON.
2. In the desktop app, use **Import Resume → Import JSON**.
3. Verify text, images and templates, then optionally remove the old browser copy. There is no automatic multi-device sync between browser, desktop and future mobile clients.

## Connect an Agent over MCP

Open **Settings → Agent / MCP 连接**. It shows the data directory, the installed MCP entry path and a copyable stdio configuration. Full client examples and tool behavior are in [mcp.md](./mcp.md).

The MCP entry is bundled at `<installation directory>\resources\mcp\magic-resume-mcp.mjs`. Connecting it from an Agent requires Node.js **20.19+** available as `node` in the Agent's environment. The desktop editor does not need a global Node installation.

The copied configuration intentionally omits `MAGIC_RESUME_DATA_DIR` so the Agent follows the directory selected in the desktop app. Existing configurations that hardcoded this variable should remove it to follow future directory changes; restart the Agent after the directory changes.

## Architecture

- `electron/main.ts` starts the production TanStack Start server on an ephemeral `127.0.0.1` port and opens a sandboxed `BrowserWindow` with context isolation and no Node integration. The preload bridge exposes only typed resume repository IPC.
- `electron/dataDirManager.ts` handles the native folder chooser, confirmation dialogs, transactional migration, preference persistence and relaunch. The renderer flushes pending edits before migration.
- `packages/resume-core` contains the shared schema, factory, validation, Markdown export, data-directory preference, migration and file repository used by both MCP and desktop. The existing web editor keeps its localStorage/IndexedDB behavior and re-exports shared types/utilities.
- `packages/mcp-server` is a bundled stdio MCP server. `pnpm build:mcp` creates `packages/mcp-server/dist/index.mjs`; electron-builder copies it into the installer as an extra resource.
- The Electron main bundle includes the server runtime so the installed app does not ship the large build-only/browser-only dependency tree.

## Local development

```powershell
pnpm install
pnpm dev                 # ordinary web development, http://127.0.0.1:3000
pnpm build:all           # web + MCP bundle + Electron main/preload
pnpm desktop             # build all and start Electron from the checkout
pnpm test                # core and MCP protocol tests
pnpm typecheck
pnpm exec tsx scripts/electron-smoke.ts   # optional real Electron storage smoke test
pnpm dist:win            # unsigned NSIS installer in release\
```

If your agent/IDE shell globally sets `ELECTRON_RUN_AS_NODE=1`, unset it before launching Electron manually; the smoke script removes it for its child process. This is a shell environment issue, not an app requirement.

The packaged build is intentionally unsigned until a Windows code-signing certificate is configured. Do not claim signed/verified publisher status without that certificate.
