# 硯题 · Phase 2

个人期末复习系统。当前支持概览、知识点主动回忆、专项练习、背题速览、今日复习和错题重刷。模拟考试、独立错题本、导入管理和设置页保留 Phase 3 入口。数据结构与导入示例见 [架构规范](docs/ARCHITECTURE.md) 和 [导入规范](docs/IMPORT_SPEC.md)。

## 本地运行

使用 Node.js 22.12+ 和 npm，在仓库根目录执行。

```sh
npm ci
npm run dev
```

开发时访问 `http://localhost:5173`，Vite 在后端健康检查通过后启动，代理 `/api` 和 `/uploads`。两端都监听 `0.0.0.0`。局域网设备可使用 Vite 输出的 Network 地址。

```sh
npm run typecheck
npm run test
npm run build
npm run start
```

生产环境由一个 Node 进程在 `http://localhost:3000` 提供 API、图片和 SPA。构建依次编译 shared、client 和 server。可选容器部署使用 `docker build -t yanti .` 与 `docker run --rm -p 3000:3000 -v yanti-data:/app/data yanti`。

| 环境变量 | 作用 |
| --- | --- |
| `PORT` | 后端端口，默认 3000 |
| `DATA_DIR` | 默认在根目录的 `data/` 下保存 `exam.db` 与 `uploads/`。传入 `:memory:` 时数据库驻留内存，图片使用临时目录 |
| `DISABLE_SEED=1` | 禁止启动时加载示例。默认仅在没有科目时加载《计算机网络》和《2026 期末模拟卷 A》 |
| `APP_PASSWORD` | 默认免登录。设置后，除健康和鉴权外的 API 需要登录，签名 HttpOnly Cookie 有效期七天，进程重启后重新登录。静态图片地址公开，向外网开放时应使用 HTTPS 并限制访问 |

测试使用临时目录，不操作正式库。嵌入时调用 `createApp({ dataDir, disableSeed, password, port })`，用完调用 `app.close()`。示例辅助函数在 `server/src/db/seed.ts`，`loadExample(store)` 新建示例，`resetExample(store, id)` 删除指定同名科目及其学习记录再重建。

## API 使用约定

所有路径以 `/api` 开头，返回 JSON 对象或数组，备份下载返回 ZIP。字段使用 camelCase，时间戳使用 UTC ISO 字符串，考试日期按服务端本地日历日计算。校验失败返回 400，认证失败 401，资源缺失 404，状态冲突 409。共享 Zod 模型和对应类型由 `@yanti/shared` 导出。

- `GET /health`、`GET /auth/status` 查询状态。登录用 `POST /auth/login` 并传 `{"password":"…"}`，退出用 `POST /auth/logout`。
- `/subjects`、`/knowledge`、`/questions`、`/papers` 支持列表、创建、详情、部分更新和删除。章节使用 `/subjects/:subjectId/chapters` 与 `/chapters/:id`，排序向 `PUT /subjects/:subjectId/chapters/reorder` 提交完整 `chapterIds`。
- 创建知识点、题目和卷子时传 `subjectId`。题目使用 `defaultScore` 和 `knowledgeIds`，知识点可反向设置 `questionIds`。编辑材料题时通过父题提交有序 `subQuestions`，保留已有子题的 `id` 以延续历史。试卷的 `questions` 为有序的 `{questionId,score?}` 数组。题目筛选支持科目、章节、题型、知识点、标签、来源、难度、收藏、错题和关键词。
- `POST /questions/:id/favorite` 可传 `isFavorite`，`POST /questions/:id/wrong-book` 可传 `inWrongBook`，不传则切换状态。用 `POST /knowledge/:id/review` 提交 `rating`，可选 `unknown`、`fuzzy`、`mastered`。
- `GET /dashboard/summary?subjectId=…` 返回 `subjects`、`today` 和最近十次已完成模拟考试的 `trend`。掌握率和正确率取值 0 到 1。正确率按已结算的独立题与子题作答次数计算，材料父题不重复计入。省略科目可查看全部。
- `GET/PATCH /settings` 管理 `multipleChoiceScoring`、`wrongBookAutoRemoveStreak` 和 `theme`。通过 `GET /system/network-info` 获取后端局域网地址。

## 作答与结算

1. 向 `POST /sessions` 传 `{"mode":"exam","paperId":"…"}`。也可指定 `subjectId`、有序顶层 `questionIds`，或用 `config` 的 `random`、`limit`、`durationMinutes`、`chapterId`、`type`、`difficulty`、`knowledgeId`、`favorite`、`tag` 组卷。试卷固定多选规则，材料题按子题原始分值比例分配卷面分。会话冻结开考题目和评分规则。
2. `practice` 即时判分，`wrong` 重刷错题，`review` 提供到期知识点、到期题及错题，知识点沿用独立复习接口。首页单列 `today.unlearnedKnowledgePoints`，通过 `config.includeUnlearned` 将未学项加入复习。`recite` 直接显示答案，结束时不更新错次。用 `GET /sessions/:id` 恢复会话，用 `GET /sessions` 查历史。
3. `POST /sessions/:id/answer` 使用 `{"questionId":"…","answer":["A","C"]}`。材料题传子题 ID。单选与主观题传字符串，判断传布尔值，多选和填空传字符串数组。单独传 `flagged` 标记疑难时也支持材料父题 ID。未判分的填空题返回 `blankCount`。练习填空可再次提交 `override` 或逐空 `corrections`，数组中 null 表示沿用自动判断。多选空答为零分。
4. `exam` 交卷前只保存答案，超时拒绝改答，由客户端调用 `POST /sessions/:id/submit` 交卷。模拟考缺答按零分处理。其他练习提前结束只结算实际作答的分值与错次，材料题全部作答后才更新父题进度。有待自评题时返回 `grading`。向 `POST /sessions/:id/grade-subjective` 传 `questionId`，并选用 `checkedPoints` 踩分点 ID 数组、`score` 或 `selfRating`（unknown、partial、mastered）之一。部分掌握按一半分值计算。
5. 全部批改完成后状态变为 `submitted`。按子题统计 `report.weakChapters` 与 `report.weakKnowledgePoints` 的失分，按失分降序排列。错题和 SRS 仅结算一次，默认连续两次答对移出错题本。

## 导入、图片与备份

- `POST /import/preview` 与 `POST /import/commit` 使用相同输入。可发送原始文本，或 `{"format":"markdown","content":"…","subjectId":"…","duplicateStrategy":"skip"}`。也可用 multipart 的 `file` 上传 .md、.json、.zip，其他参数用同名表单字段。ZIP 内放一份文档和同级 `images/`，单个导入文件最多 32 MiB，解包上限 64 MiB。
- 预览返回 `errors`、`warnings` 和标准化内容，不落盘。提交时重传原始输入，存在错误则整批拒绝。优先使用指定科目，否则按科目名匹配或新建。同名章节与知识点复用。按同一科目内题型、题干、选项与有序子题计算哈希，默认跳过重复题，`overwrite` 更新题目并保留笔记、收藏和作答历史。带试卷元数据的每次提交都会创建一份卷子。
- `POST /uploads/image` 接收 multipart 的 `file`，支持 PNG、JPEG、GIF、WebP、SVG，单图上限 8 MiB。返回的 `url` 可直接写入 Markdown。
- `GET /backup/export` 下载数据库快照和全部图片。向 `POST /backup/restore` 上传 multipart 的 `file` 或原始 ZIP，建议先导出现状。恢复会替换当前数据和图片，上传上限 256 MiB，解包上限 512 MiB。
- 中文模板位于 `shared/src/prompts.ts`，导出 `examPrompt` 与 `notesPrompt`。
