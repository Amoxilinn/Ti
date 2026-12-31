# 硯题

硯题是自托管的个人复习与模拟考试系统。React 界面、Hono 服务和 SQLite 数据库运行在自己的电脑或服务器上。电脑、手机和 iPad 访问同一服务，共用题库、作答记录与学习偏好。

## 主要功能

- **主动回忆**　按科目和章节整理知识点，支持 Markdown、公式、代码、图片、挖空与间隔复习。
- **练习与考试**　支持单选、多选、判断、填空、主观和材料综合题。可手动选题设分，或按章节与题型随机抽题。考试自动保存，支持答题卡、疑难标记、倒计时交卷和纸上作答自评。
- **成绩与复盘**　按章节和知识点查看失分、得分率与原题，直接复习或重刷。错题本和收藏夹分别管理，材料题合并展示，支持子题笔记。
- **内容与设置**　管理科目、题目和试卷，粘贴或上传文件导入。支持暖纸浅色、护眼深色和跟随系统，提供局域网二维码和整库备份。

## 本地启动

使用 Node.js 22.12+（推荐 24）和 npm，在仓库根目录执行。

```sh
npm install && npm run dev
```

打开 [开发页面](http://localhost:5173)。Vite 在后端就绪后启动，代理 `/api` 和 `/uploads`。首次运行会在空库加载《计算机网络》和一套六题型模拟卷。可在「题库」直接开考，或在「概览」新建科目。

## 生产启动

安装依赖后执行以下命令。构建顺序为 shared、client、server。

```sh
npm run build && npm run start
```

打开 [生产页面](http://localhost:3000)。单个 Node 进程提供网页、API 和图片。在「设置 → 局域网同步」选择与手机处于同一 Wi-Fi 的网卡地址，扫码或复制网址。两端都需要能访问该端口，电脑需保持运行。开发模式二维码使用当前 Vite 端口。

| 环境变量 | 用途 |
| --- | --- |
| `PORT` | 后端端口，默认 3000 |
| `DATA_DIR` | 默认 `./data`，存放 `exam.db` 和 `uploads/`。测试可用 `:memory:` 和临时图片目录 |
| `DISABLE_SEED=1` | 空库启动时不添加示例 |
| `APP_PASSWORD` | 启用访问口令。签名登录 Cookie 有效期七天，服务重启后需重新登录 |

默认监听所有网卡，未设置口令时可直接访问。口令保护业务 API，静态图片地址仍公开。仅在可信网络使用开发服务器。公网部署请启用 HTTPS，通过反向代理同时限制 `/uploads/` 的访问。

## 手机版（Android APK 与 PWA）

- **Android 安装包（双模式）**：每次推送 `v*` 版本标签（如 `v1.0.0`），GitHub Actions 会自动编译 `yanti-vX.Y.Z-android.apk` 并发布到仓库 **Releases** 页面供直接下载安装。
  - **默认本地离线模式**：内置 IndexedDB 离线题库引擎，断网也能完整使用知识点复习、挖空背诵、六题型刷题、模拟考试、错题本、JSON/Markdown/ZIP 导入与备份。
  - **随时切换联机同步**：在手机端「设置 → 数据源与同步模式」切换为「连接远程服务器」，填入电脑局域网地址（如 `http://192.168.x.x:3000`）或公网地址并测试连接，即可与电脑实时共享同一份 SQLite 题库与刷题记录。
- **PWA（Android / iPhone 通用）**：手机浏览器打开服务地址后，点击浏览器菜单中的「添加到主屏幕」，即可以无地址栏全屏模式使用。

## Docker 部署

先在宿主机环境中设置强口令 `APP_PASSWORD`。容器使用非 root 的 node 用户，确保宿主机的 `data/` 对容器用户可写。

```sh
docker build -t yanti .
mkdir -p data
docker run -d --name yanti --restart unless-stopped \
  -p 3000:3000 -e APP_PASSWORD \
  -v "$PWD/data:/app/data" yanti
```

若 Docker 桥接网络只显示容器内部地址，请在手机浏览器使用宿主机的局域网 IP 和映射端口。更换设备前，在「设置」导出完整 ZIP 备份。恢复会覆盖数据库和全部图片，请先备份当前数据。

## AI 转换与导入

1. 在「导入管理 → AI 转换模板」复制试卷 JSON 或笔记 Markdown 模板，附上允许分享的原始资料交给所选 AI 工具。硯题本身不向模型发送资料。
2. 核对答案、分值和知识点标题。将生成的一份或多份 `.md` / `.json` 文档与对应图片文件夹（支持 `images/`、`assets/`、`xxx.assets/` 等任意相对目录）放在同一目录，**统一打包成单个 `.zip` 文件**（无图内容也支持单文件上传或直接粘贴文本）。
3. 选择目标科目和重复题策略，拖入 `.zip` 后点击「预览校验」。检查文档数、图片数、重复题、未匹配知识点和富文本抽样，确认无误后一键入库。带 `paper` 的导入可立即开考。

详见[导入格式与完整示例](docs/IMPORT_SPEC.md)和[架构规范](docs/ARCHITECTURE.md)。

## 测试

```sh
npm run typecheck
npm run test
npm run build
npx playwright install chromium --only-shell
npm run test:e2e
npm audit
```

Vitest 使用临时数据库。Playwright 用生产构建在 43821 和 43822 端口启动独立内存服务，以 1440 × 960 和 390 × 844 两种视口检查组卷、考试、自评、复盘、错题、导入、二维码解码和备份恢复。二维码用例需要可用的非回环 IPv4 网卡。设置 `CAPTURE=1` 可保留关键步骤截图。测试不读取或替换正式题库。

## API 使用约定

所有路径以 `/api` 开头，返回 JSON 对象或数组，备份下载返回 ZIP。字段使用 camelCase，时间戳使用 UTC ISO 字符串，考试日期按服务端本地日历日计算。校验失败返回 400，认证失败 401，资源缺失 404，状态冲突 409。共享 Zod 模型和对应类型由 `@yanti/shared` 导出。

- `GET /health`、`GET /auth/status` 查询状态。登录用 `POST /auth/login` 并传 `{"password":"…"}`，退出用 `POST /auth/logout`。
- `/subjects`、`/knowledge`、`/questions`、`/papers` 支持列表、创建、详情、部分更新和删除。章节使用 `/subjects/:subjectId/chapters` 与 `/chapters/:id`，排序向 `PUT /subjects/:subjectId/chapters/reorder` 提交完整 `chapterIds`。
- 创建知识点、题目和卷子时传 `subjectId`。题目使用 `defaultScore` 和 `knowledgeIds`，知识点可反向设置 `questionIds`。编辑材料题时通过父题提交有序 `subQuestions`，保留已有子题的 `id` 以延续历史。试卷的 `questions` 为有序的 `{questionId,score?}` 数组。题目筛选支持科目、章节、题型、知识点、标签、来源、难度、收藏、错题和关键词。
- `POST /questions/:id/favorite` 可传 `isFavorite`，`POST /questions/:id/wrong-book` 可传 `inWrongBook`，不传则切换状态。用 `POST /knowledge/:id/review` 提交 `rating`，可选 `unknown`、`fuzzy`、`mastered`。
- `GET /dashboard/summary?subjectId=…` 返回 `subjects`、`today` 和最近十次已完成模拟考试的 `trend`。掌握率和正确率取值 0 到 1。正确率按已结算的独立题与子题作答次数计算，材料父题不重复计入。省略科目可查看全部。
- `GET/PATCH /settings` 管理 `multipleChoiceScoring`、`wrongBookAutoRemoveStreak` 和 `theme`。通过 `GET /system/network-info` 获取后端局域网地址。

## 作答与结算

1. 向 `POST /sessions` 传 `{"mode":"exam","paperId":"…"}`。也可指定 `subjectId`、有序顶层 `questionIds`，或用 `config` 的 `random`、`limit`、`durationMinutes`、`chapterId`、`type`、`difficulty`、`knowledgeId`、`favorite`、`tag` 组卷。试卷固定多选规则，材料题按子题原始分值比例分配卷面分，踩分点同步折算。会话冻结开考题目和评分规则。
2. `practice` 即时判分，`wrong` 重刷错题，`review` 提供到期知识点、到期题及错题，知识点沿用独立复习接口。首页单列 `today.unlearnedKnowledgePoints`，通过 `config.includeUnlearned` 将未学项加入复习。`recite` 直接显示答案，结束时不更新错次。用 `GET /sessions/:id` 恢复会话，用 `GET /sessions` 查历史。
3. `POST /sessions/:id/answer` 使用 `{"questionId":"…","answer":["A","C"]}`。材料题传子题 ID。单选与主观题传字符串，判断传布尔值，多选和填空传字符串数组。单独传 `flagged` 标记疑难时也支持材料父题 ID。未判分的填空题返回 `blankCount`。练习填空可再次提交 `override` 或逐空 `corrections`，数组中 null 表示沿用自动判断。多选空答为零分。
4. `exam` 交卷前只保存答案，超时拒绝改答，由客户端调用 `POST /sessions/:id/submit` 交卷。客观题缺答按零分处理。考试页提交 `{"assessOnPaper":true}`，未输入文字的主观题也进入自评，未作答请选「不会」。省略该参数时缺答直接计零分。其他练习提前结束只结算实际作答的分值与错次，材料题全部作答后才更新父题进度。有待自评题时返回 `grading`。向 `POST /sessions/:id/grade-subjective` 传 `questionId`，并选用 `checkedPoints` 踩分点 ID 数组、`score` 或 `selfRating`（unknown、partial、mastered）之一。部分掌握按一半分值计算。
5. 全部批改完成后状态变为 `submitted`。按子题统计 `report.weakChapters` 与 `report.weakKnowledgePoints` 的失分，按失分降序排列。错题和 SRS 仅结算一次，默认连续两次答对移出错题本，设置范围为 1 到 5 次。

## 导入、图片与备份

- `POST /import/preview` 与 `POST /import/commit` 使用相同输入。推荐用 multipart 的 `file` 上传统一打包的 `.zip`（支持内含多份 `.md` / `.json` 文档及 `images/`、`assets/`、`xxx.assets/` 等任意相对图片目录，自动忽略 `__MACOSX/` 与 `.DS_Store`）；也兼容单个 `.md`、`.json` 文件或原始文本。单个导入文件最多 32 MiB，解包上限 64 MiB。
- 预览返回 `errors`、`warnings`、标准化内容和 ZIP 图片预览映射 `images`，不落盘。提交时重传原始输入，存在错误则整批拒绝。优先使用指定科目，否则按科目名匹配或新建。同名章节与知识点复用。按同一科目内题型、题干、选项与有序子题计算哈希，默认跳过重复题，`overwrite` 更新题目并保留笔记、收藏和作答历史。带试卷元数据的每次提交都会创建一份卷子。
- `POST /uploads/image` 接收 multipart 的 `file`，支持 PNG、JPEG、GIF、WebP、SVG，单图上限 8 MiB。返回的 `url` 可直接写入 Markdown。
- `GET /backup/export` 下载数据库快照和全部图片。向 `POST /backup/restore` 上传 multipart 的 `file` 或原始 ZIP，建议先导出现状。恢复会替换当前数据和图片，上传上限 256 MiB，解包上限 512 MiB。
- 中文模板位于 `shared/src/prompts.ts`，导出 `examPrompt` 与 `notesPrompt`。
