# Magic Resume for Windows

The Windows desktop app packages the existing Magic Resume editor and its local AI/export features with a Node server hosted inside Electron. It runs offline for editing, previewing and exporting; AI writing/import features still call the configured provider over the network.

## Download and install

Download the latest installer from:

<https://github.com/Xzavier-zjf/magic-resume/releases>

1. Download `Magic-Resume-Setup-<version>-x64.exe`.
2. Verify its SHA-256 with the attached `SHA256SUMS.txt`:

   ```powershell
   Get-FileHash .\Magic-Resume-Setup-2.5.0-x64.exe -Algorithm SHA256
   ```

3. Run the installer. It installs per user (no administrator elevation is requested) and creates a desktop and Start-menu shortcut.
4. SmartScreen may warn because this build is **not code-signed**. Only continue after checking that the checksum matches the one on the same GitHub Release. Do not disable antivirus or SmartScreen globally.
5. Uninstall from **Windows Settings → Installed apps → Magic Resume**. Resume data is intentionally kept on uninstall.

Supported for this release: Windows 10/11 x64. No macOS/Linux/ARM build, automatic updater, or Android package is included.

### Upgrading an existing installation

Releases from v2.1.0 onward keep the same Windows application identifier, product name and per-user installer identity. Close the running old version, then run the newer installer: it updates the existing installation in place, keeps the installation folder and leaves `%APPDATA%\MagicResume` (resume data, backups, exports, config and AI settings) untouched. Each release must have a higher package version; do not publish a new build under the previous version number. Uninstalling still keeps resume data unless you remove it yourself.

## Using the editor

- The app loads the production build from a loopback-only HTTP server on a random free port (`127.0.0.1`). The port is not exposed to the network.
- Resumes are stored as individual JSON files in `%APPDATA%\MagicResume\data\resumes`.
- **Settings → 数据存储 → 更改目录** lets you choose a custom data folder for this desktop app. When the new folder has no resumes, the app moves resumes, backups and exports there after copying and verifying them; if it already has resumes, the app offers to use that existing data instead. The preference is saved in `%APPDATA%\MagicResume\config.json` and the app restarts automatically. **恢复默认目录** returns to `%APPDATA%\MagicResume\data` using the same rules.
- `MAGIC_RESUME_DATA_DIR` is an advanced per-process override. While it is set, the in-app directory controls are disabled and the environment path takes precedence over the saved preference.
- Previous versions are kept under the selected data directory's `backups\<resume-id>` (bounded per resume). Exports are written to `exports`.
- The desktop app watches only its own selected directory. If another tool writes compatible resume JSON there, the desktop view refreshes; if both sides edit the same resume at once, the repository revision check prevents silent overwrite: your local edits are saved as a new **conflict copy** and the external version is reloaded.
- **Export** uses the existing native JSON, Markdown/PDF browser export; Electron shows a Save dialog for downloads.
- **JPG image resume export** is available from the editor's Export dialog (**图片简历 JPG**). It renders the full resume preview locally with html2canvas at up to 2x scale and downloads a `.jpg` file, useful for job platforms that accept image resumes. It can also be used with the optional external project get_jobs by saving the image as `resume.jpg` in its resources directory.
- **PDF import** uses PDF.js to render the first three pages and sends them to the configured multimodal model. The model also identifies the profile-photo rectangle, and the desktop app crops that rectangle from the locally rendered page into `basic.photo`. JSON import preserves an exported avatar and certificate images exactly. If the model reports an avatar but its coordinates cannot be cropped safely, the import is cancelled with an actionable error instead of creating an avatar-less resume.
- **AI tailored resume** (**AI 定制简历** in the sidebar, or **按岗位定制简历** on the resumes page) takes a pasted job description plus target role and generates a new resume version. Pick an existing resume to reuse name, contact details, profile photo, certificates, custom sections and layout; text-only facts are sent to the configured AI provider and media never leaves the device. With no existing resume, real details can be pasted into the notes field instead. The new version is saved as a separate resume with `sourceResumeId`, target role and JD; the original is unchanged, and missing information is listed instead of invented.
- **AI application kit**: the same tailored generation call also returns an AI job match assessment (score 0-100, verdict, strengths and gaps), an opening greeting, a follow-up message and a short self-introduction, all grounded in the same verified resume facts. The result page lets you copy each message, continue editing the tailored resume, or save the job as a pending application in **投递看板**. The application board can edit/copy those messages, store the job URL, and import portable job-kit JSON files exported by MCP (**导入求职包**); a linked resume is kept only when the same resume ID exists in the local app data.
- **JD screenshot recognition** is available in both AI resume generation and job analysis. Upload, paste (Ctrl+V) or drag JPG/PNG/WebP job screenshots (up to 3) onto the job requirements field; the app compresses them locally and sends them to the configured multimodal model, then fills target company, target role and JD. Existing non-empty fields are never silently overwritten: conflicting content shows a preview with explicit replace/keep choices, and an automatic fill can be undone. Unsupported images, oversized files and non-vision models show clear messages. Screenshots are used only for this recognition request and are not saved to resumes or server disk; for image recognition enable multimodal support for a vision-capable model such as DeepSeek `deepseek-flash` or Gemini in AI settings.
- **Generate page draft**: form text is kept in memory while navigating to AI settings or other dashboard pages and back, so a pasted JD is not lost while configuring a provider. It is cleared after a successful generation and when the app closes; screenshots are never persisted.
- **Editor backup badge**: the amber browser "未备份" badge refers to the web build's browser directory-handle backup and never applies to the desktop file repository. In the desktop app the editor header shows **已本地保存** instead; the badged state in the web build refreshes when you return to the editor, focus the window or change the backup folder in Settings.
- **AI settings and API keys** are saved in the stable Electron user-data directory as file-backed desktop preferences (`desktop-preferences/ai-config-storage.json`), not in the random-port page origin and not in resume files. They survive app restarts, in-place overwrite installs and resume data-directory changes. Keys are never shared with MCP or other Agents. Existing pre-v2.1.4 desktop keys could not persist across the random-port restart and must be entered once after upgrading; subsequent restarts and upgrades keep them.
- For PDF/profile-photo import, use a model that accepts image input and enable multimodal support in AI settings. DeepSeek's current official vision model is `deepseek-flash`; text-only models such as `deepseek-v4-pro` cannot read PDF page images.
- The old browser **Sync Directory** card is hidden in the desktop app because the native file repository replaces it. Browser resume localStorage is not read by the desktop app.

### Migrating resumes from the web version

1. In the browser, open the resume and export it as JSON.
2. In the desktop app, use **Import Resume → Import JSON**.
3. Verify text, images and templates, then optionally remove the old browser copy. There is no automatic multi-device sync between browser, desktop and future mobile clients.

## Relationship with MCP

The desktop app and MCP are **independent products**:

- The Windows installer does not bundle or install the MCP server, and the desktop settings no longer contain Agent/MCP connection controls.
- MCP is distributed separately as `magic-resume-mcp-<version>.zip` and runs with Node.js. It has its own `--data-dir` / `MAGIC_RESUME_DATA_DIR` configuration.
- The desktop app's **Settings → 数据存储** preference is used only by the desktop app. MCP does not read or change it.
- They share a compatible JSON resume format. If you deliberately want both to use the same custom folder, configure that absolute folder in both places. With default settings on Windows both use `%APPDATA%\MagicResume\data`, so they can interoperate without extra configuration. See [mcp.md](./mcp.md) for standalone MCP setup.

## Architecture

- `electron/main.ts` starts the production TanStack Start server on an ephemeral `127.0.0.1` port and opens a sandboxed `BrowserWindow` with context isolation and no Node integration. The preload bridge exposes only typed resume repository IPC.
- `electron/appMenu.ts` builds a localized native menu. The renderer reports its current Chinese/English locale so the File/Edit/View/Window labels follow the app language.
- `electron/dataDirManager.ts` handles the native folder chooser, confirmation dialogs, transactional migration, preference persistence and relaunch. The renderer flushes pending edits before migration.
- `packages/resume-core` contains the shared schema, factory, validation, Markdown export, file repository and desktop-only directory preference/migration helpers. The existing web editor keeps its localStorage/IndexedDB behavior and re-exports shared types/utilities.
- `packages/mcp-server` is a separately built stdio MCP server. `pnpm build:mcp` creates `packages/mcp-server/dist/index.mjs`; it is packaged only into the independent MCP zip.
- The Electron main bundle includes its server runtime so the installed desktop app does not ship build-only or browser-only dependency trees.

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
