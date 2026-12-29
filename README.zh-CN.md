<div align="center">

# ✨ Magic Resume ✨

[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](https://opensource.org/licenses/Apache-2.0)
![TanStack Start](https://img.shields.io/badge/TanStack_Start-latest-black)
![Framer Motion](https://img.shields.io/badge/Framer_Motion-10.0-purple)

<a href="https://trendshift.io/repositories/13077" target="_blank"><img src="https://trendshift.io/api/badge/repositories/13077" alt="Magic Resume | Trendshift" style="width: 250px; height: 55px;" width="250" height="55"/></a>


简体中文 | [English](./README.md)

</div>

Magic Resume 是一个现代化的在线简历编辑器，让创建专业简历变得简单有趣。基于 TanStack Start 和 Motion 构建，支持实时预览和自定义主题。

## 📸 项目截图

<img width="1920" height="1440" alt="85_1x_shots_so" src="https://github.com/user-attachments/assets/4667e49a-7bf2-4379-9390-725e42799dc7" />


## ✨ 特性

- 🚀 基于 TanStack Start 构建
- 💫 流畅的动画效果 (Motion)
- 🎨 自定义主题支持
- 🌙 深色模式
- 📤 导出为 PDF
- 🔄 实时预览
- 💾 自动保存
- 🔒 硬盘级存储

## 🛠️ 技术栈

- TanStack Start
- TypeScript
- Motion
- Tiptap
- Tailwind CSS
- Zustand
- Shadcn/ui
- Lucide Icons

## 🚀 快速开始

1. 克隆项目

```bash
git clone git@github.com:JOYCEQL/magic-resume.git
cd magic-resume
```

2. 安装依赖

```bash
pnpm install
```

3. 启动开发服务器

```bash
pnpm dev
```

4. 打开浏览器访问 `http://localhost:3000`

## 🪟 Windows 桌面版与 MCP（本分支新增）

本分支提供本地优先的 Windows 桌面应用和 stdio MCP 服务，可让支持 MCP 的 Agent 用自己的模型直接创建、修改和校验结构化简历。

- 从 [GitHub Releases](https://github.com/Xzavier-zjf/magic-resume/releases) 下载 Windows 安装包和 MCP 压缩包。
- 网页版和桌面版都内置 **AI 定制简历**：粘贴 BOSS 直聘、智联招聘等平台的岗位职责与任职要求，选择一份已有简历作为个人资料库，AI 会保留姓名、联系方式、头像、教育和真实经历，按岗位调整重点与措辞，另存为新的定制版本，原简历不变。首次使用没有旧简历时，可在“补充个人信息与经历”中粘贴真实资料后直接生成。生成结果中缺失的信息会单独列出，不会编造经历、时间或数据。
- “AI 定制简历”和“岗位分析”的招聘要求输入框支持**图片识别自动填写**：点击“图片识别自动填写”、粘贴截图或把 BOSS 直聘/智联招聘等岗位截图拖入输入框，应用会用当前配置的多模态模型识别并填入目标公司、目标岗位和招聘要求（最多 3 张 JPG/PNG/WebP）。已有内容不会被静默覆盖，可确认替换或撤销；未配置 AI 或模型不支持图片时会给出提示。截图仅用于本次识别，不会保存到简历，也不会提供给 MCP。请使用支持图片输入的模型（DeepSeek 当前为 `deepseek-flash`、Gemini，或开启“多模态支持”的兼容模型）。
- 在生成页填写时跳转到“AI服务商”配置后再返回，已填写的公司、岗位、招聘要求（JD）和补充说明仍会保留；生成成功后自动清空，方便接着处理下一个岗位。
- MCP 新增 **`import_resume_json`**：Agent 可以导入完整的 Magic Resume 原生 JSON 导出（含 base64 头像、照片配置和证书图片），保留全部文字、模板、自定义板块和样式并生成新的本地简历，然后直接调用 `create_resume_variant` 按招聘要求生成定制版本。MCP 不解析 PDF/Word/图片，也不调用模型、不读取桌面/应用 AI Key；其他格式请先导出原生 JSON，或在桌面版导入后让两端指向同一数据目录。
- 借鉴开源项目 [get_jobs](https://github.com/loks666/get_jobs) 的“AI 求职助手”思路，网页版和桌面版的 **AI 定制简历**现在一次生成：**岗位匹配评分与优势/差距、定制简历、第一条打招呼语、跟进语、自我介绍**。结果页可逐条复制、继续编辑简历，或一键保存到**投递看板**；投递看板可编辑和复制这些素材、记录岗位链接，并通过 **导入求职包** 接收 MCP 生成的可移植 JSON。
- 编辑器导出对话框新增 **图片简历 JPG**：本地渲染整份简历为 `.jpg`，适用于只接受图片简历的招聘平台，也可作为 get_jobs 的 `resume.jpg` 图片简历。get_jobs 的自动投递、Cookie/黑名单和其 AI 配置仍由该外部项目自行管理；本项目不复制其源码，使用时请遵守其 PolyForm Noncommercial 许可。
- MCP 新增 **`export_job_application_kit`**：连接的 Agent 用自身模型根据真实简历生成匹配评估、打招呼语、跟进语和自我介绍后，可将它们与岗位信息、关联的定制简历 ID 一起导出为求职包 JSON；在应用的投递看板导入即可沉淀到本地记录中。MCP 仍不调用模型，写作与事实真实性由 Agent 负责。
- 想复用个人信息时，直接选择已有简历即可：头像、照片配置、证书图片、自定义字段、自定义板块和模板样式都会保留，只需在定制版本中修改文字内容。这也适用于后续为不同岗位生成多个版本。
- 安装、本地存储、备份、冲突保护、网页数据迁移和未签名说明见 [Windows 桌面版指南](./docs/desktop.md)。
- Claude Desktop、Codex、Cursor、VS Code 的配置示例和工具说明见 [MCP 指南](./docs/mcp.md)。

桌面版默认把每份简历保存为 `%APPDATA%\MagicResume\data\resumes` 下的 JSON 文件，也可以在 **设置 → 数据存储 → 更改目录** 选择自定义目录。PDF 导入会使用支持图片输入的多模态模型（DeepSeek 当前使用 `deepseek-flash`），并尝试保留简历头像；JSON 导入会保留已有头像和证书图片。桌面版填写的 AI API Key 保存在独立的用户数据文件中，应用重启和覆盖安装不会丢失。桌面版与 MCP 是两个独立产品：桌面安装包不再捆绑 MCP，MCP 也不会读取桌面版的目录偏好；MCP 通过 `--data-dir` 或 `MAGIC_RESUME_DATA_DIR` 独立配置，只有你主动把两边指向同一个文件夹时才会共用数据。MCP 的写作由你连接的 Agent 完成，不需要再配置模型 Key。网页版仍使用浏览器本地存储，**不会自动与桌面版同步**：请在网页导出 JSON，再导入桌面版。

本地构建与测试：

```powershell
pnpm install
pnpm test
pnpm typecheck
pnpm build:all
pnpm dist:win
```

Windows 安装包目前未做代码签名，安装前请按 Release 中的 `SHA256SUMS.txt` 校验文件。本次不包含安卓安装包。

## 📦 构建打包

```bash
pnpm build
```

## 🐳 Docker 部署

### Docker Compose

1. 确保你已经安装了 Docker 和 Docker Compose

2. 在项目根目录运行：

```bash
docker compose up -d
```

这将会：

- 自动构建应用镜像
- 在后台启动容器



## 📝 开源协议与商业授权

本项目源代码基于 **Apache 2.0** 协议开源，但附带**严格的商业使用限制**：

- **个人免费**：仅限个人非商业目的（如个人学习交流、制作个人简历）免费使用。
- **商用需授权**：严禁未经授权的商业化使用。任何组织或个人，若将其作为服务（SaaS/PaaS等）向公众提供以获取利益，或作为企业商业运营使用，或进行二次商业化开发，**无论是否修改源代码，均须获取商业授权**。

详情请查看 [LICENSE](LICENSE) 文件。

## 🗺️ 路线图

- [x] AI 辅助编写
- [x] 多语言支持
- [ ] 支持更多简历模板
- [ ] 更多格式导出
- [x] 自定义模型
- [x] 自动一页纸
- [ ] 导入 PDF, Markdown 等
- [ ] 在线简历托管

## 📈 Star History

<a href="https://star-history.com/#JOYCEQL/magic-resume&Date">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=JOYCEQL/magic-resume&type=Date&theme=dark" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=JOYCEQL/magic-resume&type=Date" />
   <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=JOYCEQL/magic-resume&type=Date" />
 </picture>
</a>

## 📞 联系方式

可以通过以下方式关注最新动态:

- 作者：SiYue
- X: @GuangzhouY81070
- Discord: 欢迎加入群组 https://discord.gg/9mWgZrW3VN
- 邮箱：18806723365@163.com
  

- 项目主页：https://github.com/JOYCEQL/magic-resume

## 🌟 支持项目

<img src="https://github.com/JOYCEQL/picx-images-hosting/raw/master/pintu-fulicat.com-1741081632544.26lmg2uc2m.webp" width="320"  alt="图片描述">

## ❤️ 赞助名单

<div align="center">
  <h3>Sponsors</h3>
  <p>如果您赞助了本项目，但没展示在这里，请联系我。</p>
  <p>
    <a href="https://github.com/yj147">
      <img src="https://github.com/yj147.png?size=40" width="40" height="40" alt="@yj147" />
    </a>
    <a href="https://github.com/someone1128">
      <img src="https://github.com/someone1128.png?size=40" width="40" height="40" alt="@someone1128" />
    </a>
    <!-- 在这里继续添加赞助者：
    <a href="https://github.com/<username>">
      <img src="https://github.com/<username>.png?size=40" width="40" height="40" alt="@<username>" />
    </a>
    -->
  </p>
</div>
