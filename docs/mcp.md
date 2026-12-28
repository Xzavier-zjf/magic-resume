# Magic Resume MCP

Magic Resume ships a local [Model Context Protocol](https://modelcontextprotocol.io/) server over **stdio**. Connect a compatible Agent (Codex, Claude Desktop, Cursor, VS Code, …) and let its own model read, write and validate structured resumes. The MCP server does **not** call an AI provider and does not need another API key.

> This is a local single-user integration. There is no remote MCP endpoint, account system or cloud sync.

## Requirements

- Windows 10/11 x64 desktop app (the MCP entry is bundled in its `resources\mcp` directory), or
- This repository built locally with Node.js **20.19+** and pnpm 10.3.0.
- An MCP-capable Agent that supports stdio servers.

The desktop editor itself does not require a separately installed Node.js. Only running the MCP entry as a Node script from an Agent does. The one-click **Agent / MCP 连接** card in **Desktop → Settings** shows the exact paths for the installed app.

## Quick start

1. Install and open **Magic Resume** once. It creates the shared resume data directory, by default:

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

   Set `MAGIC_RESUME_DATA_DIR` to use another directory. The desktop app and MCP process must point at the same directory.

2. In the desktop app open **Settings → Agent / MCP 连接** and use **复制配置**.
3. Add the configuration to your Agent (examples below), restart/refresh the Agent, and allow the `magic-resume` tools when prompted.
4. Ask the Agent, for example:

   > 先用 list_templates 看模板，然后根据我下面提供的信息创建一份中文简历，并逐项写入。不要编造公司、时间或数据。写完后调用 validate_resume，把需要我补充的内容列出来。

5. The desktop app watches the data directory. A resume created or updated by the Agent appears there automatically; if you have unsaved edits to the same resume, your edits are preserved as a **conflict copy** instead of being overwritten.

The settings card produces this generic JSON (the actual installed path is filled in for you):

```json
{
  "mcpServers": {
    "magic-resume": {
      "command": "node",
      "args": ["C:\\Users\\<you>\\AppData\\Local\\Programs\\Magic Resume\\resources\\mcp\\magic-resume-mcp.mjs"],
      "env": {
        "MAGIC_RESUME_DATA_DIR": "C:\\Users\\<you>\\AppData\\Roaming\\MagicResume\\data"
      }
    }
  }
}
```

## Client configuration

The key is always the installed **MCP entry path** and optionally the **data directory** from the settings card. Replace the paths in these examples with the values shown there. JSON on Windows requires double backslashes; forward slashes also work in these paths.

### Claude Desktop

Edit `%APPDATA%\Claude\claude_desktop_config.json` (merge with existing servers):

```json
{
  "mcpServers": {
    "magic-resume": {
      "command": "node",
      "args": ["<MCP 入口文件绝对路径>"],
      "env": { "MAGIC_RESUME_DATA_DIR": "<数据目录绝对路径>" }
    }
  }
}
```

Quit Claude Desktop completely and start it again.

### Codex

Add this to `%USERPROFILE%\.codex\config.toml` (or the corresponding Codex IDE configuration):

```toml
[mcp_servers.magic-resume]
command = "node"
args = ["<MCP 入口文件绝对路径>"]
env = { MAGIC_RESUME_DATA_DIR = "<数据目录绝对路径>" }
```

Use forward slashes in TOML paths, for example `"C:/Users/you/AppData/Roaming/MagicResume/data"`, to avoid escape sequences.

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
      "args": ["<MCP 入口文件绝对路径>"],
      "env": { "MAGIC_RESUME_DATA_DIR": "<数据目录绝对路径>" }
    }
  }
}
```

Other clients use the same stdio command and arguments. Exact configuration keys differ slightly between Agent products.

## Tools

| Tool | Purpose |
| --- | --- |
| `list_resumes` | List stored IDs, titles, templates, revision numbers and timestamps. Also reports unreadable files without modifying them. |
| `get_resume` | Read the editable content and `revision` of one resume. Profile photos and certificate images are omitted; only `hasPhoto` / `hasImage` flags are returned. |
| `list_templates` | Return valid template IDs and names. |
| `create_resume` | Create a blank localized resume with generated UUID, timestamps, revision `0` and standard sections. Optional verified contact/basic fields are accepted. |
| `update_resume` | Apply a partial update using the expected `revision`. See overwrite and conflict rules below. |
| `validate_resume` | Return structural errors, warnings and informational suggestions. |
| `export_resume` | Write native JSON or rendered Markdown to the `exports` directory and return its absolute path. |

There is intentionally **no delete tool**. Deleting a resume is a user action in the desktop app. PDF and final page-count checks are done by the desktop/browser renderer, not by MCP.

### Update semantics

`update_resume` requires `{ id, expectedRevision, patch }`.

- It rejects a stale revision with `REVISION_CONFLICT`. The Agent must call `get_resume`, merge its intended changes into the new content, then retry with the new revision.
- `education`, `experience`, `projects`, `menuSections` and each `customData[section]` array are **replaced as a whole**. Send the complete desired array. Existing items keep their IDs; new items without an `id` get a UUID.
- `basic` is merged field by field. `photo`, `photoConfig`, certificate images, and unknown fields in unmodified sections are preserved. The tool does not accept image uploads.
- Successful updates validate content and increment `revision`; an invalid update is rejected without writing.
- Profile photos, certificate images and provider API keys are never exposed by the MCP tools.

### Errors

Tool failures set `isError: true` and return JSON with `error.code`, `error.message` and optional details. Important codes are `INVALID_ID`, `NOT_FOUND`, `INVALID_RESUME`, `REVISION_CONFLICT`, `LOCK_TIMEOUT`, `INVALID_INPUT`, and `INTERNAL_ERROR`.

## Files, backups and safety

- Resume files are native `ResumeData` JSON with optional `schemaVersion` and monotonic `revision`. Existing exported JSON can be imported in the desktop app.
- Writes use a per-resume inter-process lock, atomic temp-file replacement, and bounded automatic backups. A malformed JSON file is reported and left untouched, never silently replaced by an empty resume.
- The Agent receives only tools, not arbitrary filesystem access. IDs are validated and every path stays under the chosen data directory.
- Resume processing is local. The prompts and content are sent to whichever Agent/model you connected; review your Agent's data policy and only provide information you are comfortable sharing with it.
- Treat resume data as personal information: do not put API keys in resume fields and do not commit `%APPDATA%\MagicResume`.

## Development

```powershell
pnpm install
pnpm build:mcp
node packages/mcp-server/dist/index.mjs --help
node packages/mcp-server/dist/index.mjs --version
```

Use `--data-dir D:\temp\resume-data` or `MAGIC_RESUME_DATA_DIR` for an isolated test directory. Diagnostics are written to stderr so they do not corrupt the MCP stdio protocol on stdout. Automated protocol tests launch this exact bundled entry through the official MCP TypeScript client.

`pnpm dev` starts the web app; the desktop app is built with `pnpm desktop` (development checkout) or packaged with `pnpm dist:win`.
