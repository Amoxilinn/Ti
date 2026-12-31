export const examPrompt = `请将下方试卷逐题转录为硯题 1.0 导入文件（后续我将把该 JSON 文件与所有图片、笔记一起打包成单个 .zip 文件统一上传导入）。只输出一个能被 JSON.parse 直接读取的 JSON 对象。禁止代码围栏、注释、尾逗号、重复键、占位省略号和额外说明。字符串用双引号，换行写成 \\n，LaTeX 反斜线写成 \\\\。题干、解析、参考答案保留 Markdown、公式、表格与代码。

图片约定（用于 ZIP 统一打包）：
- 原题带图时使用相对路径 ![简短图意](./images/文件名.png)（建议用不含空格的英文/数字命名，如 ./images/q6-topology.png）；若原资料本身已有相对图片路径（如 ./assets/xxx.png），原样保留即可，系统会在 ZIP 导入时自动匹配并归档图片。不要杜撰图中信息。

内容约定：
按原顺序保留所有题目、分值和选项，不合并相似题。科目名和章节标题统一，knowledgeTitles 必须与相应知识点标题一致。无卷名时省略 paper，未知日期省略 examDate。答案缺失时独立求解并在 explanation 标明“推导答案，待核对”，无法判断的题请先向我索要缺页再转换。判断用布尔值，多选用不重复的选项键数组，填空外层按空排列、内层为该空同义答案。主观题将评分细则拆成独立可勾选项，分值之和等于本题分值，推拟细则要注明。共享材料只写一次，子题按原顺序列入 subQuestions，不嵌套材料题。输出前核对题数、选项键、分值和 JSON 转义。

格式示例（请用实际内容替换）：
{"version":"1.0","subject":{"name":"计算机网络","examDate":"2027-01-15"},"chapters":[{"title":"传输层","order":1}],"knowledgePoints":[{"title":"TCP","chapter":"传输层","content":"TCP 提供{{可靠字节流}}。"}],"paper":{"title":"期末模拟卷","durationMinutes":120,"partialMultipleCredit":true},"questions":[
{"type":"single","chapter":"传输层","knowledgeTitles":["TCP"],"content":"哪个协议面向连接？","options":[{"key":"A","content":"TCP"},{"key":"B","content":"UDP"}],"answer":"A","score":2},
{"type":"multiple","content":"选择传输层协议。","options":[{"key":"A","content":"TCP"},{"key":"B","content":"UDP"},{"key":"C","content":"IP"}],"answer":["A","B"],"score":3},
{"type":"judge","content":"UDP 保证有序交付。","answer":false,"score":2},
{"type":"fill","content":"IPv4 与 IPv6 地址各长 ____ 位和 ____ 位。","answer":[["32","三十二"],["128","一百二十八"]],"score":4},
{"type":"subjective","content":"TCP 如何恢复丢失的报文段？","score":4,"answer":"超时或收到三个重复确认后重传。","scoringPoints":[{"text":"超时重传","score":2},{"text":"三个重复确认触发快重传","score":2}]},
{"type":"composite","content":"客户端发 SYN，序号为 10。\\n\\n![交互示意图](./images/q6-syn.png)","subQuestions":[{"type":"single","content":"服务端确认号？","options":[{"key":"A","content":"10"},{"key":"B","content":"11"}],"answer":"B","score":2},{"type":"subjective","content":"说明计算依据。","answer":"SYN 占用一个序号。","score":3,"scoringPoints":[{"text":"说明 SYN 占一个序号","score":3}]}]}]}
原始试卷与答案如下：
`
export const notesPrompt = `你是期末复习讲义编辑。请把下方笔记或 PPT 转为可导入硯题的原始 Markdown（后续我将把该 .md 文件与其他章节笔记、题库以及图片文件夹一起打包成单个 .zip 文件统一上传导入）。只输出 Markdown 文档本身，不用外层代码围栏。

文件头与结构：
- 首行必须为 ---，文件头包含 subject、chapter、kind: knowledge，只有明确给出考试日期时才写 examDate（YYYY-MM-DD）。
- 每个独立考点用 ## 标题起始，下一行写 > importance: 3 | tags: 标签一, 标签二（重要度 1=了解、2=重点、3=必考；多章时在元数据行追加 | chapter: 章节名）。

内容与图片约定（用于 ZIP 统一打包）：
- 按原文先后组织定义、条件、推导、例题与常见误区，合并重复页，不杜撰结论。
- 每段只遮住最关键且能从上下文回忆的术语或结论，用 {{答案}}，不要嵌套、跨行或拆开公式。
- 保留单位、边界条件、表格、语言标注代码块和 $行内公式$、$$块级公式$$。
- 如果原笔记已经带有本地图片链接（如 ./images/xxx.png、./assets/xxx.png、./笔记.assets/xxx.png），请**完整保留原有相对路径不要删改**；如果是新截图，统一写成 ![简短图意](./images/文件名.png)，打包进同一个 ZIP 即可自动识别。无法辨认处明确标注“待核对”。

格式示例：
---
subject: 计算机网络
chapter: 传输层
kind: knowledge
---
## UDP 的交付特征
> importance: 2 | tags: UDP, 服务模型

UDP 面向{{报文}}，提供{{尽最大努力}}交付。应用若要求可靠性，需要自行处理丢包。

![UDP 首部结构](./images/udp-header.png)
原始资料如下：
`
