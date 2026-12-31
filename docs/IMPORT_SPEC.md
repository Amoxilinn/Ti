# 题库与知识点标准导入规范（JSON & Markdown）

本规范专为「**用户先用外部 AI 将老师的模拟卷 / PDF / PPT 转为标准格式，再统一打包为单个 `.zip` 上传导入**」的工作流设计。
系统推荐将所有笔记（`.md`）、题库/模拟卷（`.json` 或 `.md`）与图片文件夹（`images/`、`assets/`、`xxx.assets/` 或任意相对路径目录）放在同一个目录内压缩为 **`.zip`** 统一导入——自动识别多份文档、匹配并归档全部相对图片路径（重写为 `/uploads/...`）、兼容 macOS 访达压缩（自动忽略 `__MACOSX/` 与 `.DS_Store`）；同时也兼容单个 `.json` / `.md` 上传或无图纯文本粘贴。

```text
期末复习包.zip
├── ch01-概述.md
├── ch04-网络层.md
├── mock-exam-a.json
└── images/              # 或 assets/、笔记名.assets/ 等任意相对目录名
    ├── tcp.png
    └── subnet.jpg
```

---

## 一、JSON 导入格式（推荐用于整套模拟卷、含复合题与踩分点）

```json
{
  "version": "1.0",
  "subject": {
    "name": "计算机网络",
    "examDate": "2027-01-15",
    "description": "2026-2027 秋季期末复习"
  },
  "chapters": [
    { "title": "第一章 概述", "order": 1 },
    { "title": "第四章 网络层", "order": 4 },
    { "title": "第五章 传输层", "order": 5 }
  ],
  "knowledgePoints": [
    {
      "title": "TCP 三次握手与连接建立",
      "chapter": "第五章 传输层",
      "importance": 3,
      "tags": ["高频考点", "传输层"],
      "content": "TCP 建立连接采用三次握手：\n1. 客户端发送 `SYN=1, seq=x`\n2. 服务端回复 {{SYN=1, ACK=1, seq=y, ack=x+1}}\n3. 客户端确认 {{ACK=1, seq=x+1, ack=y+1}}\n\n关键目的：{{防止已失效的连接请求报文段突然传送到服务端导致资源浪费}}。\n\n![三次握手](./images/tcp.png)"
    }
  ],
  "paper": {
    "title": "2026 期末模拟卷 A",
    "description": "老师考前发放的模拟试题",
    "durationMinutes": 120,
    "partialMultipleCredit": true
  },
  "questions": [
    {
      "type": "single",
      "chapter": "第一章 概述",
      "score": 2,
      "difficulty": 1,
      "source": "2026 期末模拟卷 A",
      "content": "设某链路带宽为 $R = 10\\text{ Mbps}$，报文长度为 $L = 1000\\text{ bytes}$，其发送时延为：",
      "options": [
        { "key": "A", "content": "$0.8\\text{ ms}$" },
        { "key": "B", "content": "$0.1\\text{ ms}$" },
        { "key": "C", "content": "$8\\text{ ms}$" },
        { "key": "D", "content": "$1\\text{ ms}$" }
      ],
      "answer": "A",
      "explanation": "发送时延 $d_{\\text{trans}} = L / R = (1000 \\times 8)\\text{ bit} / 10^7\\text{ bit/s} = 0.8\\text{ ms}$。",
      "knowledgeTitles": ["时延计算"],
      "tags": ["计算", "基础"]
    },
    {
      "type": "multiple",
      "chapter": "第五章 传输层",
      "score": 3,
      "content": "下列关于 TCP 拥塞控制的说法正确的有：",
      "options": [
        { "key": "A", "content": "慢开始阶段 `cwnd` 每经过一个 RTT 翻倍" },
        { "key": "B", "content": "发生超时时 `ssthresh` 设为当前 `cwnd` 的一半，`cwnd` 重置为 1" },
        { "key": "C", "content": "收到 3 个冗余 ACK 时直接将 `cwnd` 降为 1" },
        { "key": "D", "content": "快恢复阶段 `cwnd` 从新的 `ssthresh` 开始线性增长" }
      ],
      "answer": ["A", "B", "D"],
      "explanation": "收到 3 个冗余 ACK 触发快重传与快恢复，不会降到 1。",
      "tags": ["拥塞控制"]
    },
    {
      "type": "judge",
      "chapter": "第四章 网络层",
      "score": 2,
      "content": "IPv4 首部校验和不仅校验首部，也校验数据部分。",
      "answer": false,
      "explanation": "IPv4 首部校验和仅检验 IP 数据报的首部，不包括数据部分。"
    },
    {
      "type": "fill",
      "chapter": "第四章 网络层",
      "score": 4,
      "content": "IPv4 地址长度为 ____ 位，IPv6 地址长度为 ____ 位。",
      "answer": [["32", "32位"], ["128", "128位"]],
      "explanation": "IPv4 为 32 位（4 字节），IPv6 为 128 位（16 字节）。"
    },
    {
      "type": "subjective",
      "chapter": "第五章 传输层",
      "score": 10,
      "content": "简述 TCP 三次握手的过程，并说明为什么不能采用两次握手。",
      "answer": "三次握手过程为客户端发 SYN，服务端回 SYN+ACK，客户端回 ACK……",
      "scoringPoints": [
        { "text": "完整写出三次握手的报文标志位与序号变化", "score": 4 },
        { "text": "解释防止已失效的连接请求报文段突然到达服务端造成错误连接", "score": 4 },
        { "text": "指出双方确认收发能力均正常", "score": 2 }
      ],
      "explanation": "画状态图辅助记忆更不容易漏要点。",
      "knowledgeTitles": ["TCP 三次握手与连接建立"]
    },
    {
      "type": "composite",
      "chapter": "第四章 网络层",
      "source": "2026 期末模拟卷 A",
      "content": "某单位申请到一个 CIDR 地址块 `192.168.10.0/24`，现需要划分为 3 个子网：研发部（需 100 台主机）、办公部（需 50 台主机）、测试部（需 20 台主机）。\n\n请根据上述材料回答下列问题：",
      "knowledgeTitles": ["CIDR 与子网划分"],
      "tags": ["子网划分", "综合大题"],
      "subQuestions": [
        {
          "type": "single",
          "score": 4,
          "content": "研发部子网最少需要分配的前缀长度是：",
          "options": [
            { "key": "A", "content": "/25" },
            { "key": "B", "content": "/26" },
            { "key": "C", "content": "/27" },
            { "key": "D", "content": "/24" }
          ],
          "answer": "A",
          "explanation": "$2^7 - 2 = 126 \\ge 100$，主机位 7 位，故前缀为 $32 - 7 = 25$。"
        },
        {
          "type": "subjective",
          "score": 8,
          "content": "写出三个部门各自的 CIDR 子网地址、子网掩码及可用主机 IP 范围。",
          "answer": "研发部：`192.168.10.0/25` ... 办公部：`192.168.10.128/26` ... 测试部：`192.168.10.192/27` ...",
          "scoringPoints": [
            { "text": "研发部子网与范围正确（192.168.10.0/25，.1~.126）", "score": 3 },
            { "text": "办公部子网与范围正确（192.168.10.128/26，.129~.190）", "score": 3 },
            { "text": "测试部子网与范围正确（192.168.10.192/27，.193~.222）", "score": 2 }
          ],
          "explanation": "按需求从大到小分配，确保地址块对齐且无重叠。"
        }
      ]
    }
  ]
}
```

> 说明：`paper`、`knowledgePoints`、`questions`、`chapters` 均可选——你可以只导知识点、只导题库、或一次性导入一套完整的模拟卷。

---

## 二、Markdown 导入格式（适合知识点笔记与轻量录题）

### 2.1 知识点 Markdown
```markdown
---
subject: 计算机网络
examDate: 2027-01-15
chapter: 第五章 传输层
kind: knowledge
---

## TCP 三次握手与连接建立
> importance: 3 | tags: 高频考点, 传输层

正文支持标准 Markdown、$LaTeX$ 公式、代码块与 `{{挖空遮罩}}` 语法。

## UDP 协议特点
> importance: 2 | tags: 传输层

UDP 是{{无连接}}、{{尽最大努力交付}}、面向{{报文}}的协议。
```

### 2.2 题库 / 模拟卷 Markdown
```markdown
---
subject: 计算机网络
chapter: 第四章 网络层
kind: questions
paperTitle: 2026 期末模拟卷 A
durationMinutes: 120
source: 2026 期末模拟卷 A
---

### [单选] (2分)
> chapter: 第一章 概述 | tags: 计算 | knowledge: 时延计算

设某链路带宽为 $R = 10\text{ Mbps}$，报文长度为 $1000\text{ bytes}$，发送时延为：

- A. $0.8\text{ ms}$
- B. $0.1\text{ ms}$
- C. $8\text{ ms}$
- D. $1\text{ ms}$

> 答案: A
> 解析: $d = L / R = 8000 / 10^7 = 0.8\text{ ms}$。

---

### [多选] (3分)
下列属于传输层协议的有：

- A. TCP
- B. UDP
- C. IP
- D. SCTP

> 答案: A, B, D
> 解析: IP 属于网络层。

---

### [判断] (2分)
IPv4 首部校验和校验整个数据报（含数据部分）。

> 答案: 错
> 解析: 仅校验首部。

---

### [填空] (4分)
IPv4 地址长度为 ____ 位，IPv6 为 ____ 位。

> 答案: 32 | 128
> 解析: 分别为 4 字节和 16 字节。

---

### [主观] (10分)
> knowledge: TCP 三次握手与连接建立

简述 TCP 三次握手的过程及必要性。

> 答案: 客户端发 SYN，服务端回 SYN+ACK，客户端回 ACK……
> 得分点:
> - 准确描述三次报文标志位与序号 (4分)
> - 解释防止失效连接请求造成浪费 (4分)
> - 说明确认双方收发能力 (2分)
> 解析: 结合状态转换图记忆。

---

### [材料题]
> chapter: 第四章 网络层 | tags: 子网划分, 综合大题 | knowledge: CIDR 与子网划分

某单位获得 CIDR 地址块 `192.168.10.0/24`，需划分为研发部（100 台）、办公部（50 台）、测试部（20 台）。

#### (1) [单选] (4分)
研发部子网最少需要的前缀长度是：

- A. /25
- B. /26
- C. /27
- D. /24

> 答案: A
> 解析: $2^7 - 2 = 126 \ge 100$。

#### (2) [主观] (8分)
写出三个部门的 CIDR 子网地址与可用主机范围。

> 答案: 研发部 192.168.10.0/25 ...
> 得分点:
> - 研发部子网与范围正确 (3分)
> - 办公部子网与范围正确 (3分)
> - 测试部子网与范围正确 (2分)
> 解析: 按主机需求从大到小分配。
```

---

## 三、系统内置 AI 转换 Prompt 模板

系统「导入」页面将内置以下两套一键复制 Prompt，直接发给外部 AI + 粘贴老师的 PDF/Word 模拟卷或 PPT 内容即可生成合法导入文件：
1. **将模拟卷/试题转为标准 JSON 的 Prompt**（含单选、多选、判断、填空、主观踩分点、材料综合题规范与严格 JSON 输出约束）
2. **将复习笔记/PPT 转为带 `{{挖空}}` 知识点 Markdown 的 Prompt**
