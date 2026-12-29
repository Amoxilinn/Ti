import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseJson } from '@yanti/shared'
import { Store, ensure } from './connection.js'
import { commit } from '../routes/imports.js'

const topology = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 300" width="800" height="300" role="img" aria-label="R1 connects three LANs">
<rect width="800" height="300" rx="10" fill="#f7f6f2"/>
<path fill="none" stroke="#1f4e68" stroke-width="3" stroke-linejoin="round" d="M400 90V147H142V196 M400 147H658V196 M400 147V196"/>
<circle cx="400" cy="147" r="5" fill="#1f4e68"/>
<g font-family="system-ui,sans-serif" text-anchor="middle">
<rect x="246" y="22" width="308" height="72" rx="8" fill="#1f4e68"/>
<text x="400" y="50" fill="#fff" font-size="19" font-weight="600">R1 · 192.168.10.0/24</text>
<text x="400" y="77" fill="#dcebf3" font-size="16">VLSM</text>
${['100', '50', '20']
  .map(
    (size, i) => `<g transform="translate(${142 + i * 258},196)">
<rect x="-110" width="220" height="80" rx="8" fill="#fff" stroke="#c9c6bf"/>
<rect x="-28" y="-33" width="56" height="22" rx="4" fill="#f7f6f2" stroke="#e4e0d8" stroke-width="1"/>
<text y="-17" font-size="14" font-weight="500" fill="#5f5c54">G0/${i}</text>
<text y="32" font-size="20" font-weight="600" fill="#1f4e68">LAN ${'ABC'[i]}</text>
<text y="59" font-size="17" fill="#1c1b18">${size} hosts</text></g>`,
  )
  .join('')}
</g></svg>`
const diagram = '![路由器 R1 与三个局域网](/uploads/network-v1.svg)'
const intro = '第一章 网络概述',
  network = '第二章 网络层',
  tcp = '第三章 传输层与应用层'
const delay = '链路发送时延与传播时延',
  cidr = 'CIDR 与变长子网划分',
  handshake = 'TCP 三次握手与序号',
  http = 'HTTP/1.1 请求与持久连接'
const options = (...items: string[]) => items.map((content, i) => ({ key: 'ABCD'[i], content }))
const title = '2026 期末模拟卷 A'
function sample() {
  const date = new Date()
  date.setDate(date.getDate() + 14)
  const examDate = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
  return {
    version: '1.0',
    subject: {
      name: '计算机网络',
      examDate,
      description: '从时延估算到 TCP 与 HTTP，结合企业网案例准备期末考试。',
    },
    chapters: [intro, network, tcp].map((title, order) => ({ title, order })),
    knowledgePoints: [
      {
        chapter: intro,
        title: delay,
        importance: 2,
        tags: ['计算', '单位换算'],
        content:
          '把长度 $L$ bit 的帧推入速率 $R$ bit/s 的链路，发送时延为 {{$L/R$}}。信号沿距离 $d$、传播速度 $v$ 的介质前进，传播时延为 {{$d/v$}}。\n\n$$T_{\\text{last bit}}=\\frac{L}{R}+\\frac{d}{v}$$\n\n例如 1000 B 经 10 Mbps 链路发送需 0.8 ms。带宽翻倍只缩短第一项。',
      },
      {
        chapter: network,
        title: cidr,
        importance: 3,
        tags: ['VLSM', '地址规划'],
        content:
          '传统广播子网中，主机位 $h$ 满足 $2^h-2\\ge N$，前缀长为 {{32 减去主机位数}}。两个保留地址分别是{{网络地址、广播地址}}。\n\n' +
          diagram +
          '\n\n按需求从大到小切分。100 个地址需 7 个主机位，分配 /25 后下一个块从 .128 开始。检查块大小、边界对齐和区间交叠。',
      },
      {
        chapter: tcp,
        title: handshake,
        importance: 3,
        tags: ['TCP', '可靠传输'],
        content:
          '双方各自选择初始序号。{{SYN 占用一个序号}}，纯 ACK 不占序号。\n\n```text\nC -> S  SYN      seq=100\nS -> C  SYN,ACK  seq=500 ack=101\nC -> S  ACK      seq=101 ack=501\n```\n\n第三段确认{{客户端收到了服务端的初始序号}}，避免服务端因迟到的旧 SYN 立即误入已建立状态。',
      },
      {
        chapter: tcp,
        title: http,
        importance: 2,
        tags: ['应用层', 'HTTP'],
        content:
          'HTTP/1.1 默认采用{{持久连接}}，除非一方声明关闭。一次请求从请求行开始，首部与可选消息体由{{空行}}分开。\n\n```http\nGET /notes HTTP/1.1\nHost: study.example\nAccept: text/plain\n\n```\n\n复用已建立的 TCP 连接可省去新连接的握手往返时间。持久连接不等于应用层自动记住登录状态。',
      },
    ],
    paper: { title, durationMinutes: 120, description: '满分 100 分，含一道地址规划综合题。' },
    questions: [
      {
        chapter: intro,
        type: 'single',
        score: 10,
        difficulty: 1,
        knowledgeTitles: [delay],
        content: '以 10 Mbps 发送 1000 字节的帧，发送时延是多少？',
        options: options('0.8 ms', '0.1 ms', '8 ms', '80 ms'),
        answer: 'A',
        explanation: '先将字节乘 8 转为比特，$8000/10^7=0.0008$ 秒。',
      },
      {
        chapter: tcp,
        type: 'multiple',
        score: 10,
        knowledgeTitles: [http],
        content: '关于 HTTP/1.1，下列哪些描述正确？',
        options: options(
          '默认使用持久连接',
          '可以复用已有的 TCP 连接',
          '每次 GET 都必须重新握手',
          '请求首部之后有空行',
        ),
        answer: ['A', 'B', 'D'],
        explanation: '只要连接仍可复用，就无需再次握手。',
      },
      {
        chapter: tcp,
        type: 'judge',
        score: 10,
        knowledgeTitles: [handshake],
        content: '不携带数据的纯 ACK 段也会消耗一个 TCP 序号。',
        answer: false,
        explanation: '纯 ACK 不占用序号，SYN 与 FIN 各占一个。',
      },
      {
        chapter: network,
        type: 'fill',
        score: 10,
        knowledgeTitles: [cidr],
        content: 'IPv4 的 /26 子网共有 ____ 个地址，传统广播子网中可分配 ____ 个主机地址。',
        answer: [
          ['64', '64个'],
          ['62', '62个'],
        ],
        explanation: '6 个主机位，扣除网络地址和广播地址。',
      },
      {
        chapter: tcp,
        type: 'subjective',
        score: 20,
        knowledgeTitles: [handshake],
        content: '客户端和服务器初始序号为 100 和 500。列出三次握手并解释最后一次确认的意义。',
        answer:
          'SYN seq=100；SYN+ACK seq=500, ack=101；ACK seq=101, ack=501。第三段确认服务器初始序号，防止旧请求造成误连接。',
        scoringPoints: [
          { text: '第一次 SYN 及序号正确', score: 4 },
          { text: '第二次标志位和两个序号正确', score: 6 },
          { text: '第三次 ACK 序号和确认号正确', score: 6 },
          { text: '说明旧请求与确认作用', score: 4 },
        ],
        explanation: '注意双方序号各自独立。',
      },
      {
        chapter: network,
        type: 'composite',
        difficulty: 3,
        knowledgeTitles: [cidr],
        content:
          '企业获得 192.168.10.0/24。图中 A、B、C 的地址需求已包含网关。按需求从大到小、由低地址开始紧凑分配。\n\n' +
          diagram,
        subQuestions: [
          {
            type: 'single',
            score: 8,
            content: '满足 A 需求的最小地址块采用哪个前缀？',
            options: options('/25', '/26', '/27', '/24'),
            answer: 'A',
            explanation: '126 个可用地址满足需求，62 个不足。',
          },
          {
            type: 'fill',
            score: 12,
            content: 'B 的网络地址是 ____ ，广播地址是 ____ 。',
            answer: ['192.168.10.128', '192.168.10.191'],
            explanation: 'B 分配 /26，地址范围 .128 到 .191。',
          },
          {
            type: 'subjective',
            score: 20,
            content: '给出 C 的 CIDR 地址、掩码、可用地址范围，说明还可预留哪个最大连续块。',
            answer: '192.168.10.192/27，255.255.255.224，可用 .193 到 .222，余下 192.168.10.224/27。',
            scoringPoints: [
              { text: 'CIDR 地址与对齐正确', score: 6 },
              { text: '掩码正确', score: 4 },
              { text: '排除网络与广播地址', score: 6 },
              { text: '预留块正确', score: 4 },
            ],
            explanation: '/27 的步长是 32。',
          },
        ],
      },
    ].map((q) => ({ ...q, source: title })),
  }
}
export function loadExample(s: Store) {
  const p = parseJson(JSON.stringify(sample()))
  ensure(!p.errors.length, JSON.stringify(p.errors))
  writeFileSync(join(s.uploads, 'network-v1.svg'), topology)
  return s.transaction(() => commit(s, p))
}
export function seed(s: Store) {
  if (!s.one('SELECT id FROM subjects LIMIT 1')) return loadExample(s)
}
export function resetExample(s: Store, id: string) {
  return s.transaction(() => {
    ensure(s.one('SELECT id FROM subjects WHERE id=? AND name=?', id, '计算机网络'), '示例科目不存在')
    s.run('DELETE FROM exam_sessions WHERE subject_id=?', id)
    s.remove('subjects', id)
    return loadExample(s)
  })
}
