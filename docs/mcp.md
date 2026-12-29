# Magic Resume MCP

Magic Resume MCP is a **standalone local [Model Context Protocol](https://modelcontextprotocol.io/) server over stdio**. It reads and writes resume JSON files and lets a connected Agent's own model create, update and validate resumes. It does **not** require the Magic Resume desktop app to be installed or running, does **not** call an AI provider, and does not need a second API key.

The MCP package and the Windows desktop app are distributed and installed separately. They use the same resume file format, so they can optionally work on the same folder, but neither controls the lifecycle, installation or directory preference of the other.

> This is a local single-user integration. There is no remote MCP endpoint, account system or cloud sync.

## Requirements

- Node.js **20.19+** available as `node` to the Agent.
- An MCP-capable Agent that supports stdio servers.
- The standalone `magic-resume-mcp-*.zip` from GitHub Releases, or this repository built locally.

## Quick start

1. Download and extract the standalone MCP package, for example to `D:\tools\magic-resume-mcp`.
2. Add its `magic-resume-mcp.mjs` path to your Agent configuration (examples below), then restart/refresh the Agent and allow the `magic-resume` tools when prompted.
3. Optionally choose a data directory with `--data-dir` or `MAGIC_RESUME_DATA_DIR`. Without either, the standalone server uses its own default:

   ```text
   %APPDATA%\MagicResume\data
   ```

   Layout:

   ```text
   data\
     resumes\<id>.json
     backups\<id>\...
     exports\...
   ```

4. Ask the Agent, for example:

   > 先用 list_templates 看模板，然后根据我下面提供的信息创建一份中文简历并逐项写入。不要编造公司、时间或数据。写完后调用 validate_resume，把需要我补充的内容列出来。

   To tailor an existing resume to a job posting, ask the Agent to reuse your profile and keep the original untouched:

   > 先用 list_resumes 找到我的基础简历，再根据下面这份招聘要求（JD）调用 create_resume_variant 新建一个岗位定制版本，然后在新版本上用 update_resume 调整经历、项目和技能的侧重点。只使用基础简历和我在下面提供的真实信息，不要编造经历、时间或数据，原简历不要修改。

   If the base resume is not in local MCP storage yet but the user can provide a Magic Resume native JSON export (which contains the profile photo and certificate images), ask the Agent to import it first:

   > 我会发一份 Magic Resume 导出的 JSON。请先调用 import_resume_json，把完整 JSON（不要删除图片字段）作为 content 原样导入，拿到新的简历 id 和 revision；再用 list_resumes/get_resume 核对 basic.hasPhoto、证书数量和个人信息，最后按下面的 JD 调用 create_resume_variant 生成岗位定制版本，只修改新版本文字，不修改原简历。

The server works whether or not the desktop app is running. The desktop app watches only the folder selected in its own settings. **MCP does not read or change the desktop app's custom-directory preference.** To use both tools on the same custom folder, configure that absolute folder separately in both places:

```powershell
# MCP invocation or Agent configuration
node D:\tools\magic-resume-mcp\magic-resume-mcp.mjs --data-dir "D:\ResumeData"

# Or set MAGIC_RESUME_DATA_DIR for the MCP process
$env:MAGIC_RESUME_DATA_DIR = "D:\ResumeData"
```

In the desktop app, choose `D:\ResumeData` under **Settings → 数据存储 → 更改目录**. Only the desktop app writes its UI preference; the MCP server's directory is independent.

## Client configuration

Replace the example path with the extracted standalone `magic-resume-mcp.mjs`. JSON on Windows requires double backslashes; forward slashes also work.

### Claude Desktop

Edit `%APPDATA%\Claude\claude_desktop_config.json` (merge with existing servers):

```json
{
  "mcpServers": {
    "magic-resume": {
      "command": "node",
      "args": ["D:\\tools\\magic-resume-mcp\\magic-resume-mcp.mjs"]
    }
  }
}
```

To pin a custom MCP data directory, add `--data-dir` after the script path in `args`, or add an `env` object with `MAGIC_RESUME_DATA_DIR`. Quit Claude Desktop completely and start it again.

### Codex

Add this to `%USERPROFILE%\.codex\config.toml` (or the corresponding Codex IDE configuration):

```toml
[mcp_servers.magic-resume]
command = "node"
args = ["D:/tools/magic-resume-mcp/magic-resume-mcp.mjs"]
```

Use forward slashes in TOML paths to avoid escape sequences. Add `"--data-dir", "D:/ResumeData"` to `args` if needed.

### Cursor

Use the same `mcpServers` JSON as Claude Desktop in `.cursor/mcp.json` (project) or the global MCP configuration.

### VS Code

Add to `.vscode/mcp.json`:

```json
{
  "servers": {
    "magic-resume": {
      "type": "stdio",
      "command": "node",
      "args": ["D:\\tools\\magic-resume-mcp\\magic-resume-mcp.mjs"]
    }
  }
}
```

Other clients use the same stdio command and arguments. Exact configuration keys differ slightly between Agent products.

### DeepSeek Harness

This repository includes an optional configuration-only bundle at `integrations/dsh/magic-resume-mcp`. A copy is installed in the local desktop profile for this workspace, with its own stdio command pointing at the separately extracted MCP entry. The bundle is not part of the Windows desktop installer.

## Tools

| Tool | Purpose |
| --- | --- |
| `list_resumes` | List stored IDs, titles, templates, revision numbers and timestamps, plus `versionName` and `sourceResumeId` for tailored variants so an Agent can tell a variant from its base resume. Also reports unreadable files without modifying them. |
| `get_resume` | Read the editable content and `revision` of one resume. Profile photos and certificate images are omitted; only `hasPhoto` / `hasImage` flags are returned. |
| `list_templates` | Return valid template IDs and names. |
| `create_resume` | Create a blank localized resume with generated UUID, timestamps, revision `0` and standard sections. Optional verified contact/basic fields are accepted. |
| `import_resume_json` | Import a Magic Resume native JSON export (raw JSON text or a parsed object) as a new local resume. Preserves all text, template, custom fields/sections, global settings, analysis history, and embedded base64 profile photo, `photoConfig` and certificate images. Always assigns a fresh UUID, timestamps and revision `0`, so it never overwrites an existing resume. Returns sanitized metadata (`hasPhoto` / certificate count) and never returns image data. Rejects malformed JSON (`INVALID_INPUT`) and invalid resume schema (`INVALID_RESUME`); maximum 12,000,000 characters. Does not parse PDF/DOCX/image files. |
| `create_resume_variant` | Copy an existing resume into a new tailored version for a job. Preserves personal information, profile photo, certificate images, custom sections and layout; the copy gets a new ID at revision `0`, sets `sourceResumeId`, accepts `targetRole`/`jobDescription`/`versionName`/`title`, and clears the old analysis history. Media stays on disk and is omitted from the response. The source resume is never modified. |
| `update_resume` | Apply a partial update using the expected `revision`. See overwrite and conflict rules below. |
| `validate_resume` | Return structural errors, warnings and informational suggestions. |
| `export_resume` | Write native JSON or rendered Markdown to the `exports` directory and return its absolute path. |
| `export_job_application_kit` | Export a portable job-kit JSON written under `exports/job-kits`. The Agent supplies job details and AI-generated materials (greeting, follow-up, self-introduction, match score/verdict, strengths, gaps, notes) plus an optional existing `resumeId`; the server validates and stores them without calling a model. Import the JSON in Magic Resume's Applications page via **导入求职包 / Import job kit**; the resume link is kept only when the same resume ID exists there. |

There is intentionally **no delete tool**. PDF and final page-count checks are done by a desktop/browser renderer, not by MCP.

### Update semantics

`update_resume` requires `{ id, expectedRevision, patch }`.

- It rejects a stale revision with `REVISION_CONFLICT`. The Agent must call `get_resume`, merge its intended changes into the new content, then retry with the new revision.
- `education`, `experience`, `projects`, `menuSections` and each `customData[section]` array are **replaced as a whole**. Send the complete desired array. Existing items keep their IDs; new items without an `id` get a UUID.
- `basic` is merged field by field. `photo`, `photoConfig`, certificate images, and unknown fields in unmodified sections are preserved. The tool does not accept image uploads.
- Successful updates validate content and increment `revision`; an invalid update is rejected without writing.
- Profile photos, certificate images and provider API keys are never exposed by the MCP tools.

### Tailoring a resume to a job (MCP)

MCP does not call a model itself. The connected Agent does the reasoning and writing. A reliable tailoring flow is:

1. `list_resumes` and `get_resume` on the candidate's base resume. The Agent receives text facts only; photos and certificates are represented by flags. If the base resume is not in MCP storage yet and the user supplies a native Magic Resume JSON export, call `import_resume_json` with the complete JSON first; it preserves embedded photos and certificates on disk and returns the new resume ID.
2. `create_resume_variant` with `sourceResumeId`, the job's `targetRole` and the pasted `jobDescription`. This creates a separate resume with the candidate's verified identity, media and layout intact. The original is unchanged. Subsequent `list_resumes` calls show the clone's `versionName` and `sourceResumeId`.
3. `get_resume` on the new ID, then `update_resume` with the returned revision to reorder and rewrite experience, projects and skills for the job. Keep all facts truthful; list job requirements the resume cannot support instead of inventing them.
4. `validate_resume` and `export_resume` as usual. Final PDF layout and page count are checked in the desktop app.
5. Using its own model, the Agent may produce a job match assessment (0-100 score, verdict, strengths, gaps), an opening greeting, a follow-up message and a self-introduction from the same verified facts. Save them with `export_job_application_kit`, optionally passing the tailored resume ID. Import the returned JSON in the Magic Resume **投递看板 / Applications** page to track the application and copy the messages.

If no base resume exists yet, the Agent should first collect the candidate's real details with `create_resume` and `update_resume`, then create a variant for each job posting. Resumes created or changed through MCP are picked up by the desktop app only when both tools intentionally point at the same data directory; MCP never reads the desktop directory preference.

**Job screenshots in MCP workflows:** the web/desktop app can extract a job description from screenshots with the app's configured multimodal model. That recognition feature belongs to the app; MCP tools intentionally do not call a model or read the app's AI key. If you use an MCP client whose Agent supports image input, attach the job screenshot to the conversation and ask the Agent to extract the company, target role and requirements, then pass that text to `create_resume_variant`/`update_resume`. The Agent remains responsible for only using facts it can verify.

**Importing a resume the user sends:** the lossless MCP import path is a native Magic Resume JSON export (from the desktop app's Export JSON). The Agent reads that JSON file and passes its complete content to `import_resume_json`; base64 profile photo and certificate images travel inside that JSON and are saved locally, then omitted from responses. PDF, DOCX and plain image files are not parsed by MCP: either import them in the desktop app first (PDF import can crop a profile photo with the configured multimodal model), or have the Agent extract only verifiable text and use `create_resume`/`update_resume` (those tools cannot write profile photos or certificate images). If both the desktop app and MCP use the same data directory, imported resumes are immediately visible in the app; MCP still never reads the desktop app's directory preference.

**Using Magic Resume with get_jobs:** [get_jobs](https://github.com/loks666/get_jobs) is a separate Java/Playwright job-platform automation project; Magic Resume does not bundle it, copy its source, automate BOSS/Liepin/Zhaopin/51job applications or control its cookies/blacklist. Its current license is PolyForm Noncommercial 1.0.0 (commercial use needs the author's separate license), while Magic Resume has its own license. They can be used together manually: export the tailored resume as a JPG image resume in the app and save it as get_jobs' `resume.jpg`; ask the Agent for `greeting`/`selfIntroduction` via `export_job_application_kit` and paste those into get_jobs' own AI/greeting configuration. The Magic Resume job-kit JSON is for Magic Resume's Applications page, not an official get_jobs import format.

### Errors

Tool failures set `isError: true` and return JSON with `error.code`, `error.message` and optional details. Important codes are `INVALID_ID`, `NOT_FOUND`, `INVALID_RESUME`, `REVISION_CONFLICT`, `LOCK_TIMEOUT`, `INVALID_INPUT`, and `INTERNAL_ERROR`.

## Files, backups and safety

- Resume files are native `ResumeData` JSON with optional `schemaVersion` and monotonic `revision`. Existing exported JSON can be imported in the desktop app.
- Writes use a per-resume inter-process lock, atomic temp-file replacement, and bounded automatic backups. A malformed JSON file is reported and left untouched, never silently replaced by an empty resume.
- The Agent receives only tools, not arbitrary filesystem access. IDs are validated and every path stays under the selected MCP data directory.
- Resume processing is local. The prompts and content are sent to whichever Agent/model you connected; review your Agent's data policy and only provide information you are comfortable sharing with it.
- Treat resume data as personal information: do not put API keys in resume fields and do not commit your resume data folder.

## Directory precedence

The standalone MCP server resolves its data directory in this order:

1. An explicit `--data-dir` argument.
2. The `MAGIC_RESUME_DATA_DIR` environment variable.
3. The default `%APPDATA%\MagicResume\data` (platform-standard user config locations on macOS/Linux).

It does **not** read the desktop app's saved custom-directory preference. This keeps the two products independently configurable. If they intentionally target the same non-default folder, set both explicitly to the same absolute path. On Windows they use the same default folder only as a convenience so separately installed tools can interoperate when the user keeps defaults.

## Development

```powershell
pnpm install
pnpm build:mcp
node packages/mcp-server/dist/index.mjs --help
node packages/mcp-server/dist/index.mjs --version
```

Use `--data-dir D:\temp\resume-data` or `MAGIC_RESUME_DATA_DIR` for an isolated test directory. Diagnostics are written to stderr so they do not corrupt the MCP stdio protocol on stdout. Automated protocol tests launch this exact bundled entry through the official MCP TypeScript client.

`pnpm dev` starts the web app. The Windows desktop app is built with `pnpm desktop` or packaged with `pnpm dist:win`; the MCP bundle is built separately with `pnpm build:mcp`.
