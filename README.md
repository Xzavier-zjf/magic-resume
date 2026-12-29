<div align="center">

# ✨ Magic Resume ✨

[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](https://opensource.org/licenses/Apache-2.0)
![TanStack Start](https://img.shields.io/badge/TanStack_Start-latest-black)
![Framer Motion](https://img.shields.io/badge/Framer_Motion-10.0-purple)

<a href="https://trendshift.io/repositories/13077" target="_blank"><img src="https://trendshift.io/api/badge/repositories/13077" alt="Magic Resume | Trendshift" style="width: 250px; height: 55px;" width="250" height="55"/></a>

[简体中文](./README.zh-CN.md) | English

</div>

Magic Resume is a modern online resume editor that makes creating professional resumes simple and enjoyable. Built with TanStack Start and Framer Motion, it supports real-time preview and custom themes.

## 📸 Screenshots

<img width="1920" height="1440" alt="336_1x_shots_so" src="https://github.com/user-attachments/assets/18969a17-06f8-4a4b-94eb-284ba8442620" />


## ✨ Features

- 🚀 Built with TanStack Start
- 💫 Smooth animations (Framer Motion)
- 🎨 Custom theme support
- 📱 Responsive design
- 🌙 Dark mode
- 📤 Export to PDF
- 🔄 Real-time preview
- 💾 Auto-save
- 🔒 Local storage

## 🛠️ Tech Stack

- TanStack Start
- TypeScript
- Motion
- Tiptap
- Tailwind CSS
- Zustand
- Shadcn/ui
- Lucide Icons

## 🚀 Quick Start

1. Clone the project

```bash
git clone git@github.com:JOYCEQL/magic-resume.git
cd magic-resume
```

2. Install dependencies

```bash
pnpm install
```

3. Start development server

```bash
pnpm dev
```

4. Open browser and visit `http://localhost:3000`

## 🪟 Windows Desktop & MCP (this fork)

This fork also ships a local-first Windows desktop app and a stdio MCP server that let your own Agent write structured resumes.

- Download the Windows installer and MCP package from [GitHub Releases](https://github.com/Xzavier-zjf/magic-resume/releases).
- Both the web app and the desktop app include an **AI resume builder for a job**: paste the responsibilities and requirements from a posting (for example BOSS Zhipin or Zhaopin), choose an existing resume as your profile, and AI keeps your name, contact details, photo, education and real experience while adjusting emphasis and wording for the role. It saves a new tailored version and never changes the original. With no old resume yet, paste your real details into the notes field and generate from those. Missing information is listed separately; experience, dates and metrics are never invented.
- The job requirements field in both AI resume generation and job analysis supports **image recognition auto-fill**: click “Auto-fill from image”, paste a screenshot or drag job screenshots from platforms such as BOSS Zhipin or Zhaopin onto the field. The configured multimodal model extracts the target company, target role and job description (up to 3 JPG/PNG/WebP images). Existing non-empty content is never overwritten silently; you can explicitly replace it or undo the fill. A clear message appears when AI is not configured or the selected model cannot read images. Screenshots are used only for that recognition request and are not saved to resumes or shared with MCP. Use a vision-capable model (for DeepSeek, currently `deepseek-flash`; Gemini; or a compatible model with multimodal support enabled).
- While filling the generation form, navigating to AI settings or another dashboard page and back keeps the company, target role, job description and notes in memory; a successful generation clears them for the next job.
- MCP adds **`import_resume_json`**: an Agent can import a complete native Magic Resume JSON export (including base64 profile photo, photo settings and certificate images), keep all text, template, custom sections and styling in a new local resume, then call `create_resume_variant` to build a job-tailored version. MCP still does not parse PDF/Word/image files, call a model or read the app's AI key; for other formats export native JSON first or import in the desktop app and point both tools at the same data directory.
- Inspired by the AI job-assistant workflow of the open-source project [get_jobs](https://github.com/loks666/get_jobs), **AI resume builder** in both the web and desktop apps now generates a complete job application kit in one request: **job match score with strengths/gaps, the tailored resume, an opening greeting, a follow-up message and a short self-introduction**. Each message can be copied, the resume can be opened for editing, or the job can be saved to the **Applications** board; the board can edit/copy the materials, store a job URL, and import portable job-kit JSON via **Import job kit**.
- The editor's Export dialog adds **Image resume JPG**: the resume preview is rendered locally to `.jpg` at up to 2x scale for platforms that accept image resumes, and can be used as get_jobs' `resume.jpg`. get_jobs' own auto-apply automation, cookies, blacklist and AI configuration remain managed by that external project; no get_jobs source is copied here, and its PolyForm Noncommercial license applies to its own use.
- MCP adds **`export_job_application_kit`**: an Agent using its own model can turn verified resume facts into a match assessment, greeting, follow-up and self-introduction, then export them with the job details and optional linked resume ID as a job-kit JSON; import that JSON in the app's Applications board to save it locally. MCP still never calls a model; the Agent remains responsible for truthful writing.
- Pick an existing resume to reuse personal information: profile photo, photo settings, certificate images, custom fields, custom sections and template styling are preserved in the tailored version; only textual content is rewritten.
- Read [Windows desktop guide](./docs/desktop.md) for installation, local storage, backups, conflict handling, browser-data migration and unsigned-build notes.
- Read [MCP guide](./docs/mcp.md) for Claude Desktop, Codex, Cursor and VS Code configuration and the available tools.

The desktop app stores resumes as JSON files in `%APPDATA%\MagicResume\data` by default; you can choose another folder under **Settings → 数据存储 → 更改目录**. PDF import uses a multimodal model (currently `deepseek-flash` for DeepSeek) and crops the detected profile photo from the rendered page; JSON import preserves existing avatar and certificate images. Desktop AI API keys are kept in a stable file-backed user-data preference, so they survive restarts and in-place upgrades. Desktop and MCP are independent products: the desktop installer does not bundle MCP, and MCP does not read the desktop directory preference. Configure MCP separately with `--data-dir` or `MAGIC_RESUME_DATA_DIR`; they can optionally point to the same folder. The web editor keeps its existing browser-local storage. Automatic browser↔desktop sync is not included — export JSON from the browser and import it into the desktop app.

Build and test locally:

```powershell
pnpm install
pnpm test
pnpm typecheck
pnpm build:all
pnpm dist:win
```

The Windows installer is currently unsigned; verify its SHA-256 against the release notes before installing.

## 📦 Build and Deploy

```bash
pnpm build
```


## 🐳 Docker Deployment

### Docker Compose

1. Ensure you have Docker and Docker Compose installed

2. Run the following command in the project root directory:

```bash
docker compose up -d
```

This will:

- Automatically build the application image
- Start the container in the background


## 📝 License and Commercial Use

The source code of this project is open-sourced under the **Apache 2.0** license, but with **strict commercial use restrictions**:

- **Free for Personal Use**: Free to use purely for personal, non-commercial purposes (e.g., personal learning, creating your own resume).
- **Commercial License Required**: Unauthorized commercial use is strictly prohibited. Any organization or individual that provides it as a service (SaaS/PaaS, etc.) to the public for profit, uses it for enterprise commercial operations, or conducts secondary commercial development, **must obtain a commercial license, regardless of whether the source code has been modified**.

Please see the [LICENSE](LICENSE) file for detailed terms.

## 🗺️ Roadmap

- [x] AI-assisted writing
- [x] Multi-language support
- [ ] Support for more resume templates
- [ ] Support for more export formats
- [ ] Import PDF, Markdown, etc.
- [x] Custom model
- [x] Auto one page
- [ ] Online resume hosting

## 📈 Star History

<a href="https://star-history.com/#JOYCEQL/magic-resume&Date">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=JOYCEQL/magic-resume&type=Date&theme=dark" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=JOYCEQL/magic-resume&type=Date" />
   <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=JOYCEQL/magic-resume&type=Date" />
 </picture>
</a>

## 📞 Contact

You can follow the latest updates via:

- Author: Siyue
- X: @GuangzhouY81070
- Discord: Join our community https://discord.gg/9mWgZrW3VN
- Email: 18806723365@163.com


- Project Homepage: https://github.com/JOYCEQL/magic-resume

## 🌟 Support

If you find this project helpful, please give it a star ⭐️

## ❤️ Sponsors

<div align="center">
  <h3>Sponsors</h3>
  <p>If you sponsored this project but are not listed here, please contact me.</p>
  <p>
    <a href="https://github.com/yj147">
      <img src="https://github.com/yj147.png?size=40" width="40" height="40" alt="@yj147" />
    </a>
    <a href="https://github.com/someone1128">
      <img src="https://github.com/someone1128.png?size=40" width="40" height="40" alt="@someone1128" />
    </a>
    <!-- Add more sponsors here:
    <a href="https://github.com/<username>">
      <img src="https://github.com/<username>.png?size=40" width="40" height="40" alt="@<username>" />
    </a>
    -->
  </p>
</div>
