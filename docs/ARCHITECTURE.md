# 期末复习与题库系统 — 架构与视觉设计规范（Architecture & Design Spec）

> 本文档是项目的唯一架构事实源（Source of Truth）。所有前后端实现、数据库结构、接口契约、视觉风格与测试验收均以此为准。

---

## 1. 产品定位与核心目标

面向个人（电脑 + iPad + 手机跨端）的**期末复习与刷题系统**（暂定名 **硯题 / YanTi** 或 **ExamDesk**，界面简洁克制，聚焦学习效率），将「知识点主动回忆」与「多题型刷题 / 模拟卷 / 错题闭环 / 期末版遗忘曲线」深度打通。

### 核心能力清单
1. **多科目与章节管理**：按科目设置考试日期倒计时，按章节组织知识点与题目。
2. **知识点复习模式**：Markdown + KaTeX 数学公式 + 代码高亮 + 图片缩放 + `{{挖空遮罩}}` 背诵模式 + 熟练度（未学/模糊/已掌握）+ 双向关联题目。
3. **全题型题库**：单选、多选（支持严格全对 / 少选得半分配置）、判断、填空（支持多空 + 手动纠偏）、主观题（带踩分点 Checklist 自评）、**材料综合题 / 一题多问（`composite`，共享题干与图表 + 多个有序独立子题）**。
4. **多种刷题形态**：
   - 专项练习（多维筛选，逐题立即判题看解析与关联知识点）
   - 模拟考试（按老师模拟卷或随机组卷，限时倒计时、答题卡、疑难标记、客观题自动算分 + 主观题 Checklist 自评 → 成绩单与薄弱章节/知识点分析）
   - 背题速览模式（直接高亮答案与解析）
5. **错题本、收藏夹与个人批注**：错题自动入库、记录历史错选与错次、支持连续答对 N 次自动移出；任意知识点/题目可添加个人批注与 `Ctrl+V` 粘贴截图。
6. **期末压缩版简化遗忘曲线**：按掌握度排程（不会=当天/次日，模糊=1天，掌握=2→4→7天），结合科目考试日期自动收束复习间隔，首页生成「今日推荐复习队列」。
7. **双格式导入（JSON + Markdown）与备份**：支持文本粘贴、文件上传、含 `images/` 的 `.zip` 导入；提供导入前预览校验、重复提示，以及内置一键复制的 AI 转换 Prompt 模板；支持整库 ZIP 导出备份与恢复。
8. **跨端与部署**：单进程单端口运行，局域网二维码直连手机/iPad 同步刷题；支持通过环境变量 `APP_PASSWORD` 开启公网轻量口令保护（本地默认留空免密）。

---

## 2. 技术栈与工程结构

### 技术选型
- **Runtime**：Node.js 22+（纯 TypeScript，单语言栈，零额外守护进程）
- **Frontend** (`client/`)：React 19 + TypeScript + Vite + Tailwind CSS v4 + `lucide-react` + `react-router-dom`
  - 富文本渲染：`react-markdown` + `remark-gfm` + `remark-math` + `rehype-katex` + `katex` + `rehype-highlight`（或 `shiki`）+ 自定义 `{{...}}` 挖空遮罩扩展 + 图片全屏缩放 Lightbox
  - 图表/二维码：轻量纯 SVG 趋势图/热力图 + `qrcode` 生成局域网访问二维码
- **Backend** (`server/`)：TypeScript + `hono` + `@hono/node-server` + `better-sqlite3` + `zod` + `adm-zip` (或 `fflate`/`jszip`)
- **Testing**：`vitest`（后端 API/DB/导入解析/遗忘曲线单元测试 + 集成测试）+ 前端组件/渲染测试 + 端到端冒烟验证
- **Monorepo / 单仓结构**：
  ```text
  /
  ├── package.json              # 根 scripts: dev, build, start, test, typecheck
  ├── shared/                   # 前后端共享的 TypeScript 类型、Zod Schema、判分与遗忘曲线纯函数
  │   └── src/
  │       ├── types.ts
  │       ├── schemas.ts
  │       ├── grading.ts        # 客观题/多选/填空/复合题判分规则
  │       ├── srs.ts            # 期末压缩版遗忘曲线调度算法
  │       └── parsers/          # JSON & Markdown 导入解析与校验器
  ├── server/                   # Hono API + SQLite + 静态资源 & 图片托管
  │   └── src/
  │       ├── index.ts
  │       ├── app.ts
  │       ├── db/
  │       │   ├── connection.ts
  │       │   ├── migrations.ts
  │       │   └── seed.ts       # 可选示例数据（含公式、代码、SVG示意图、材料综合题、模拟卷）
  │       ├── middleware/
  │       │   └── auth.ts       # 可选 APP_PASSWORD 轻量口令鉴权
  │       └── routes/
  │           ├── subjects.ts
  │           ├── chapters.ts
  │           ├── knowledge.ts
  │           ├── questions.ts
  │           ├── papers.ts
  │           ├── sessions.ts
  │           ├── review.ts     # 今日队列 & 统计看板
  │           ├── imports.ts    # JSON / Markdown / ZIP 预览与入库
  │           ├── uploads.ts    # 图片粘贴上传与 /uploads 静态访问
  │           ├── backup.ts     # 整库 ZIP 导出与恢复
  │           └── settings.ts   # 全局设置 & 局域网 IP 信息
  ├── client/                   # React + Vite SPA
  │   └── src/
  │       ├── styles/           # 设计 Token、排版样式、KaTeX 适配、代码高亮主题
  │       ├── components/
  │       │   ├── layout/       # 桌面极简侧栏 + 移动底部导航
  │       │   ├── markdown/     # 统一富文本渲染器（公式/代码/表格/图片放大/挖空遮罩）
  │       │   ├── question/     # 题型渲染、主观题 Checklist、材料综合题分栏视图
  │       │   └── common/       # 轻量 Modal、Toast、快捷键提示、二维码弹窗
  │       ├── pages/
  │       │   ├── DashboardPage.tsx
  │       │   ├── KnowledgePage.tsx
  │       │   ├── PracticeHubPage.tsx
  │       │   ├── PracticeSessionPage.tsx
  │       │   ├── MockExamPage.tsx
  │       │   ├── WrongBookPage.tsx
  │       │   ├── ImportManagePage.tsx
  │       │   └── SettingsPage.tsx
  │       └── api/              # 类型安全的 API Client
  ├── data/                     # 运行时数据目录（.gitignore 忽略）
  │   ├── exam.db
  │   └── uploads/
  ├── docs/
  │   ├── ARCHITECTURE.md
  │   └── IMPORT_SPEC.md
  ├── Dockerfile                # 一键容器化部署
  └── README.md
  ```

---

## 3. 视觉、排版与美学规范（严格反“AI 味”）

> **核心原则**：像一本印刷考究的现代学术笔记本与精密的桌面工具（参考 Notion / Linear / Readwise / 纸质精装讲义），在**高度实用与信息清晰**的前提下保持克制、协调、耐看。

### 3.1 严格禁止的“AI 味”反模式
- **禁止**蓝紫/青紫渐变背景、发光阴影（glow）、大面积毛玻璃特效。
- **禁止**在标题、导航、按钮、空状态中滥用 Emoji 装饰（如 `🚀✨🔥🎯📚`），所有图标统一使用细线条 `lucide-react`（`strokeWidth={1.75}`）。
- **禁止**过度圆角（如到处 `rounded-3xl`）与厚重弥散阴影（`shadow-xl`）；卡片采用克制圆角（`8px`–`10px`）与 `1px` 清晰细边框。
- **禁止**色彩杂乱的“彩虹标签墙”；标签默认采用低饱和中性灰底，仅在语义状态（正确/模糊/错题/必考）处克制使用语义色。
- **禁止**在 Dashboard 顶部堆砌无意义的大横幅/欢迎语 Hero Banner，首屏直接呈现有用的倒计时、今日队列与复习入口。

### 3.2 色彩系统（温润纸感浅色 + 护眼深岩暗色）

| 语义角色 | 浅色模式（Warm Paper，默认） | 深色模式（Calm Ink，护眼夜间） |
| :--- | :--- | :--- |
| 页面画布 Canvas | `#F7F6F2`（温润米白，久看不刺眼） | `#131416` |
| 卡片/浮层 Surface | `#FFFFFF` | `#1B1D20` |
| 次级底色 Surface Subtle | `#F0EEE8` | `#23262A` |
| 边框 Border | `#E4E0D8`（清晰 1px 细线） | `#2C3036` |
| 主文字 Ink Primary | `#1C1B18`（暖炭黑） | `#E8E6E0` |
| 次文字 Ink Secondary | `#5F5C54` | `#A09D95` |
| 弱文字 Ink Muted | `#8D897F` | `#6E6C66` |
| 主强调色 Accent（墨青蓝） | `#1F4E68`（hover `#173B4F`，淡底 `#EBF2F6`） | `#6BA4C4`（淡底 `#1B2A34`） |
| 掌握/正确 Semantic Sage | `#2B6A42`（淡底 `#ECF5EF`） | `#64B582`（淡底 `#192B20`） |
| 模糊/标记 Semantic Ochre | `#9A601E`（淡底 `#FBF3E6`） | `#D9A15B`（淡底 `#2E2417`） |
| 错误/紧急 Semantic Terracotta | `#B23A30`（淡底 `#FCEEEA`） | `#DE7268`（淡底 `#311B1A`） |

### 3.3 字体与阅读排版规范
- **中文 + 英文混排字体栈**：
  - 正文与 UI：`"Inter", "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
  - 代码与公式辅助等宽：`"JetBrains Mono", "SF Mono", "Menlo", "Consolas", monospace`
  - 数字对齐：所有倒计时、分数、题号、百分比统一启用 `font-variant-numeric: tabular-nums`（等宽数字，倒计时绝不抖动）。
- **正文可读性**：
  - 知识点阅读区与题干区正文字号 `15px`–`16px`，行高 `1.75`，段落间距 `0.85em`，长文阅读宽度限制在 `max-w-[74ch]` 防止超宽屏视线疲劳。
  - **KaTeX 公式**：行内公式与中文字高自然对齐；块级公式（`$$...$$`）居中展示，配备 `overflow-x: auto` 避免手机端撑破页面。
  - **代码块**：自带语言标注与一键复制按钮，浅/深模式切换对应配色，横向可滚动。
  - **挖空遮罩（Cloze）**：背诵模式开启时，`{{...}}` 渲染为温润底纹的虚线圆角胶囊（不刺眼、保留原位置长度提示），点击单个平滑显隐；关闭背诵模式时以浅墨青下划线/柔和高亮呈现重点。
  - **图片**：限制最大高度并居中带浅色细框，点击触发全屏 Lightbox 支持放大查看细节（适配 PPT 截图、电路/拓扑图）。

### 3.4 关键交互布局（以“好用”为核心）
- **材料综合题 / 一题多问（`composite`）专属布局**：
  - **桌面 / iPad 横屏（`>= 1024px`）**：采用**左右双栏分屏**——左侧为可独立滚动的共享材料区（题干、图表、代码、公式始终可见），右侧为独立滚动的子题列表 `(1)` `(2)` `(3)...`，彻底解决做第 3 小问时反复上下翻找题干的痛点。
  - **手机 / 竖屏**：顶部固定可折叠的「查看共享材料」抽屉/卡片，随时一键展开或收起，不影响下方作答进度。
- **手机端刷题体验**：底部固定简洁操作栏（上一题 / 答题卡抽屉 / 收藏 / 提交或下一题），触控热区不小于 `44px`。
- **桌面端键盘效率**：支持快捷键（`1-6` 选 A-F、`Enter` 提交/下一题、`Space` 展开答案或切换遮罩、`F` 收藏/标记），并在右下角提供低调可折叠的快捷键说明。

---

## 4. SQLite 数据库表设计

所有主键使用短随机 ID（如 `nanoid` 或 `crypto.randomUUID()`），时间统一存 ISO-8601 UTC 字符串，外键开启 `PRAGMA foreign_keys = ON`，使用 `PRAGMA journal_mode = WAL` 提升并发稳定性。

### 4.1 核心表结构
1. **`subjects`**
   - `id TEXT PK`, `name TEXT NOT NULL`, `description TEXT`, `exam_date TEXT`（`YYYY-MM-DD` 或 NULL）, `sort_order INTEGER DEFAULT 0`, `created_at TEXT`, `updated_at TEXT`
2. **`chapters`**
   - `id TEXT PK`, `subject_id TEXT NOT NULL FK -> subjects(id) ON DELETE CASCADE`, `title TEXT NOT NULL`, `sort_order INTEGER DEFAULT 0`, `description TEXT`, `created_at TEXT`, `updated_at TEXT`
3. **`knowledge_points`**
   - `id TEXT PK`, `subject_id TEXT NOT NULL FK -> subjects(id) ON DELETE CASCADE`, `chapter_id TEXT FK -> chapters(id) ON DELETE SET NULL`, `title TEXT NOT NULL`, `content TEXT NOT NULL`, `importance INTEGER DEFAULT 2` (`1=了解, 2=重点, 3=必考`), `mastery TEXT DEFAULT 'unlearned'` (`unlearned | fuzzy | mastered`), `tags_json TEXT DEFAULT '[]'`, `personal_note TEXT DEFAULT ''`, `review_count INTEGER DEFAULT 0`, `interval_days REAL DEFAULT 0`, `next_review_at TEXT`, `last_reviewed_at TEXT`, `created_at TEXT`, `updated_at TEXT`
4. **`questions`**
   - `id TEXT PK`, `subject_id TEXT NOT NULL FK -> subjects(id) ON DELETE CASCADE`, `chapter_id TEXT FK -> chapters(id) ON DELETE SET NULL`
   - `parent_id TEXT FK -> questions(id) ON DELETE CASCADE`（顶层题为 `NULL`；材料综合题的子题指向父题 `id`）
   - `sub_order INTEGER DEFAULT 0`（子题顺序：`1, 2, 3...`）
   - `type TEXT NOT NULL`（`single | multiple | judge | fill | subjective | composite`）
   - `content TEXT NOT NULL`（题干或共享材料 Markdown）
   - `options_json TEXT DEFAULT '[]'`（单选/多选选项数组 `[{ key: "A", content: "..." }]`）
   - `answer_json TEXT`（统一 JSON 表达：单选 `"A"`，多选 `["A","C"]`，判断 `true/false`，填空 `["空1答案", "空2答案"]` 或支持同义候选 `[["ans1a","ans1b"], ["ans2"]]`，主观题 `"参考答案 Markdown"`，复合题为 `null`）
   - `scoring_points_json TEXT DEFAULT '[]'`（主观题踩分点数组 `[{ id, text, score }]`）
   - `explanation TEXT DEFAULT ''`（解析 Markdown）
   - `difficulty INTEGER DEFAULT 2` (`1=基础, 2=中等, 3=难题`)
   - `default_score REAL DEFAULT 2`
   - `source TEXT DEFAULT ''`（来源，如 `2026模拟卷A`）
   - `tags_json TEXT DEFAULT '[]'`
   - `personal_note TEXT DEFAULT ''`
   - `is_favorite INTEGER DEFAULT 0`
   - `wrong_count INTEGER DEFAULT 0`
   - `consecutive_correct INTEGER DEFAULT 0`
   - `in_wrong_book INTEGER DEFAULT 0`
   - `mastery TEXT DEFAULT 'unlearned'` (`unlearned | fuzzy | mastered`)
   - `review_count INTEGER DEFAULT 0`
   - `interval_days REAL DEFAULT 0`
   - `next_review_at TEXT`
   - `last_reviewed_at TEXT`
   - `content_hash TEXT`（用于导入时重复题检测）
   - `created_at TEXT`, `updated_at TEXT`
5. **`question_knowledge`**
   - `question_id TEXT NOT NULL FK -> questions(id) ON DELETE CASCADE`
   - `knowledge_id TEXT NOT NULL FK -> knowledge_points(id) ON DELETE CASCADE`
   - `PRIMARY KEY (question_id, knowledge_id)`
6. **`papers`**
   - `id TEXT PK`, `subject_id TEXT NOT NULL FK -> subjects(id) ON DELETE CASCADE`, `title TEXT NOT NULL`, `description TEXT DEFAULT ''`, `duration_minutes INTEGER DEFAULT 120`, `total_score REAL DEFAULT 100`, `partial_multiple_credit INTEGER DEFAULT 1`, `created_at TEXT`, `updated_at TEXT`
7. **`paper_questions`**
   - `id TEXT PK`, `paper_id TEXT NOT NULL FK -> papers(id) ON DELETE CASCADE`, `question_id TEXT NOT NULL FK -> questions(id) ON DELETE CASCADE`, `sort_order INTEGER DEFAULT 0`, `score REAL NOT NULL`
8. **`exam_sessions`**
   - `id TEXT PK`, `subject_id TEXT FK -> subjects(id) ON DELETE SET NULL`, `paper_id TEXT FK -> papers(id) ON DELETE SET NULL`, `mode TEXT NOT NULL` (`practice | exam | wrong | review | recite`), `title TEXT NOT NULL`, `status TEXT DEFAULT 'in_progress'` (`in_progress | grading | submitted`), `started_at TEXT`, `submitted_at TEXT`, `duration_seconds INTEGER DEFAULT 0`, `total_score REAL DEFAULT 0`, `earned_score REAL DEFAULT 0`, `config_json TEXT DEFAULT '{}'`
9. **`attempts`**
   - `id TEXT PK`, `session_id TEXT FK -> exam_sessions(id) ON DELETE CASCADE`, `question_id TEXT NOT NULL FK -> questions(id) ON DELETE CASCADE`, `user_answer_json TEXT`, `result TEXT` (`correct | partial | wrong | pending`), `self_rating TEXT` (`unknown | partial | mastered`), `checked_points_json TEXT DEFAULT '[]'`, `earned_score REAL DEFAULT 0`, `max_score REAL DEFAULT 0`, `created_at TEXT`
10. **`app_settings`**
    - `key TEXT PK`, `value_json TEXT NOT NULL`
    - 默认配置项：`multipleChoiceScoring` (`"partial"` | `"strict"`), `wrongBookAutoRemoveStreak` (`2`), `theme` (`"light"` | `"dark"` | `"system"`).

---

## 5. 核心算法规格

### 5.1 判分规则 (`shared/src/grading.ts`)
- **单选题 (`single`)**：严格等于标准选项 key → 满分，否则 0 分。
- **判断题 (`judge`)**：布尔一致 → 满分，否则 0 分。
- **多选题 (`multiple`)**：
  - 严格模式 (`strict`)：集合完全一致 → 满分，否则 0 分。
  - 部分得分模式 (`partial`，默认)：包含任何错误选项 → 0 分；无错误选项且全部选全 → 满分；无错误选项且为真子集（漏选）→ `50%` 分数，结果标记为 `partial`。
- **填空题 (`fill`)**：逐空对比（自动忽略首尾空白与英文字母大小写，支持标准答案数组中的同义答案）；按答对空数比例计分；允许用户在判题后手动点击「判定为正确/错误」纠偏（应对数学等价表达如 `1/2` vs `0.5`）。
- **主观题 (`subjective`)**：若存在 `scoringPoints`，每勾选一个踩分点自动累加其 `score`（上限为本题分值）；用户也可选择自评「不会 / 部分掌握 / 完全掌握」或直接输入自评分数。
- **材料综合题 (`composite`)**：总分为所有子题 `earned_score` 之和；只要有任意子题错/部分掌握，可将对应子题（或整道材料题）计入错题复习，并在错题本中连同共享材料一起展示。

### 5.2 期末压缩版遗忘曲线 (`shared/src/srs.ts`)
- 输入：当前 `review_count`、`interval_days`、本次反馈 `rating` (`unknown | fuzzy | mastered`)、可选科目 `exam_date`、当前时间 `now`。
- 基准间隔规则：
  - `unknown`（不会/答错）：`next_interval = 0.25` 天（6 小时后，即当天稍晚/次日再次推送），`review_count` 归 0。
  - `fuzzy`（模糊/部分掌握）：`next_interval = 1` 天。
  - `mastered`（掌握/答对）：阶梯 `[2, 4, 7, 12]` 天递增。
- **考前收束规则**：若该科目设置了 `exam_date` 且距离考试剩余 `D` 天（`D > 1`），当计算出的 `next_interval >= D` 时，将 `next_interval` 收束为 `max(0.5, floor(D * 0.6))`，确保考前所有重点都会再次进入复习队列。

---

## 6. REST API 概览

所有 API 位于 `/api/*`，统一返回 JSON：
- `GET /api/health` — 健康检查 + 是否开启密码保护
- `POST /api/auth/login` / `POST /api/auth/logout` / `GET /api/auth/status` — 可选口令会话（HttpOnly Cookie）
- `GET/POST /api/subjects`, `PATCH/DELETE /api/subjects/:id`
- `GET/POST /api/subjects/:subjectId/chapters`, `PATCH/DELETE /api/chapters/:id`, `PUT /api/subjects/:subjectId/chapters/reorder`
- `GET/POST /api/knowledge`, `GET/PATCH/DELETE /api/knowledge/:id`, `POST /api/knowledge/:id/review`
- `GET/POST /api/questions`, `GET/PATCH/DELETE /api/questions/:id`, `POST /api/questions/:id/favorite`, `POST /api/questions/:id/wrong-book`（支持返回/编辑复合题及其 `subQuestions`）
- `GET/POST /api/papers`, `GET/PATCH/DELETE /api/papers/:id`
- `POST /api/sessions`, `GET /api/sessions/:id`, `POST /api/sessions/:id/answer`, `POST /api/sessions/:id/submit`, `POST /api/sessions/:id/grade-subjective`, `GET /api/sessions`（历史记录）
- `GET /api/dashboard/summary` — 科目倒计时、进度统计、今日推荐复习队列、近期模拟考成绩趋势
- `POST /api/import/preview` & `POST /api/import/commit` — 支持 JSON 文本、Markdown 文本、以及 `multipart/form-data` 上传 `.json` / `.md` / `.zip`（含 `images/`）
- `POST /api/uploads/image` — 粘贴/拖拽单图上传，返回 `/uploads/<filename>`
- `GET /api/backup/export` & `POST /api/backup/restore` — 整库 ZIP 导出与恢复
- `GET/PATCH /api/settings` & `GET /api/system/network-info` — 设置与本机局域网访问 URL（供生成扫码二维码）

---

## 7. 验收标准（QA Checklist）

项目验收必须全部通过以下检查：
1. `npm run typecheck`、`npm run test`、`npm run build` 全部通过，零错误。
2. 内置一套高质量演示数据（例如《计算机网络》或《数据结构》示例科目），涵盖：公式（LaTeX）、代码块、内嵌 SVG/PNG 示意图、挖空知识点、单选/多选/判断/填空/主观题（含踩分点）、**材料综合题（含多子题）**、以及 1 套完整模拟卷。
3. JSON 导入、Markdown 导入、含图片 ZIP 导入三种路径均有自动化测试覆盖且页面预览校验正常。
4. 模拟考试全流程（计时 → 作答客观题与材料综合题 → 交卷 → 主观题 Checklist 自评 → 生成薄弱知识点报告 → 错题自动入错题本）端到端验证通过。
5. 桌面端（1440px）与移动端（390px）实机浏览器截图目视验收：排版舒适、字号行高协调、无 AI 渐变/Emoji 廉价感、深浅双色模式清晰、复合题桌面双栏与手机折叠抽屉体验流畅。
