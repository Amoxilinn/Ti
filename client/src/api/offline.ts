import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import {
  aggregateGrades,
  answerInput,
  buildDocImageMap,
  chapterInput,
  daysUntil,
  gradeQuestion,
  isImageFile,
  knowledgeInput,
  mergeImportPreviews,
  paperInput,
  parseImport,
  parseJson,
  questionInput,
  scheduleReview,
  sessionInput,
  settingsSchema,
  subjectInput,
  subjectiveInput,
  type AnswerInput,
  type Assessment,
  type Attempt,
  type Chapter,
  type ExamReport,
  type Grade,
  type ImportPreview,
  type ImportQuestion,
  type KnowledgePoint,
  type Paper,
  type Question,
  type Rating,
  type Session,
  type SessionDetail,
  type Settings,
  type SubQuestion,
  type Subject,
  type SubjectiveInput,
  type Weakness,
} from '@yanti/shared'
import type { z } from 'zod'
import { clearOfflineAssets, registerOfflineAsset } from './transport'
import type { ImportBody, Imported, KnowledgeFilter, QuestionFilter, Start, Summary } from './types'

type StoredSession = Omit<Session, 'config'> & {
  config: Session['config'] & {
    questions: Question[]
    knowledgePoints?: KnowledgePoint[]
    report?: ExamReport
  }
  attempts: Attempt[]
}

type OfflineState = {
  version: 1
  subjects: Subject[]
  chapters: Chapter[]
  knowledgePoints: KnowledgePoint[]
  questions: Question[]
  papers: Paper[]
  sessions: StoredSession[]
  settings: Settings
  uploads: Record<string, string>
}

const DB_NAME = 'yanti_offline_v1'
const STORE_NAME = 'kv'
const STATE_KEY = 'state'

const now = () => new Date().toISOString()
const uid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36)

function fail(message: string, status = 400): never {
  const err = new Error(message) as Error & { status: number }
  err.status = status
  throw err
}

function hashText(input: string): string {
  let h1 = 0xdeadbeef ^ input.length
  let h2 = 0x41c6ce57 ^ input.length
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(16, '0')
}

function questionHash(q: { type: string; content: string; options: { key: string; content: string }[]; subQuestions?: { type: string; content: string }[] }) {
  return hashText(
    JSON.stringify({
      type: q.type,
      content: q.content.trim(),
      options: q.options.map((o) => [o.key, o.content.trim()]),
      sub: (q.subQuestions ?? []).map((s) => [s.type, s.content.trim()]),
    }),
  )
}

const topologySvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 300" width="800" height="300" role="img" aria-label="R1 connects three LANs">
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

function svgToDataUrl(svg: string) {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
}

function bytesToDataUrl(bytes: Uint8Array, filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase() ?? 'png'
  const mime =
    ext === 'svg'
      ? 'image/svg+xml'
      : ext === 'jpg' || ext === 'jpeg'
        ? 'image/jpeg'
        : ext === 'webp'
          ? 'image/webp'
          : ext === 'gif'
            ? 'image/gif'
            : 'image/png'
  let bin = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return `data:${mime};base64,${btoa(bin)}`
}

async function readBlobBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    return new Uint8Array(await blob.arrayBuffer())
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer))
    reader.onerror = () => reject(reader.error ?? new Error('读取文件失败'))
    reader.readAsArrayBuffer(blob)
  })
}

async function readBlobText(blob: Blob): Promise<string> {
  if (typeof blob.text === 'function') return blob.text()
  return strFromU8(await readBlobBytes(blob))
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const idx = dataUrl.indexOf(',')
  if (idx < 0) return new Uint8Array()
  const meta = dataUrl.slice(0, idx)
  const payload = dataUrl.slice(idx + 1)
  if (meta.includes(';base64')) {
    const bin = atob(payload)
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
    return out
  }
  return strToU8(decodeURIComponent(payload))
}

function defaultSettings(): Settings {
  return settingsSchema.parse({})
}

function createSampleJson() {
  const date = new Date()
  date.setDate(date.getDate() + 14)
  const examDate = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
  const options = (...items: string[]) => items.map((content, i) => ({ key: 'ABCD'[i]!, content }))
  const diagram = '![路由器 R1 与三个局域网](/uploads/network-v1.svg)'
  const intro = '第一章 网络概述'
  const network = '第二章 网络层'
  const tcp = '第三章 传输层与应用层'
  const delay = '链路发送时延与传播时延'
  const cidr = 'CIDR 与变长子网划分'
  const handshake = 'TCP 三次握手与序号'
  const http = 'HTTP/1.1 请求与持久连接'
  const title = '2026 期末模拟卷 A'
  return {
    version: '1.0',
    subject: {
      name: '计算机网络',
      examDate,
      description: '从时延估算到 TCP 与 HTTP，结合企业网案例准备期末考试。',
    },
    chapters: [intro, network, tcp].map((t, order) => ({ title: t, order })),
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

let cachedState: OfflineState | null = null
let loadingPromise: Promise<OfflineState> | null = null

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME)
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

async function idbGet(): Promise<OfflineState | null> {
  const db = await openIdb()
  if (!db) return null
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readonly')
    const req = tx.objectStore(STORE_NAME).get(STATE_KEY)
    req.onsuccess = () => resolve((req.result as OfflineState | undefined) ?? null)
    req.onerror = () => resolve(null)
  })
}

async function idbSet(state: OfflineState): Promise<void> {
  const db = await openIdb()
  if (!db) return
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite')
    tx.objectStore(STORE_NAME).put(state, STATE_KEY)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

function hydrateAssets(uploads: Record<string, string>) {
  clearOfflineAssets()
  for (const [name, dataUrl] of Object.entries(uploads)) {
    const key = name.startsWith('/uploads/') ? name : '/uploads/' + name
    registerOfflineAsset(key, dataUrl)
  }
}

function buildEmptyState(): OfflineState {
  return {
    version: 1,
    subjects: [],
    chapters: [],
    knowledgePoints: [],
    questions: [],
    papers: [],
    sessions: [],
    settings: defaultSettings(),
    uploads: { 'network-v1.svg': svgToDataUrl(topologySvg) },
  }
}

function seedState(state: OfflineState) {
  const preview = parseJson(JSON.stringify(createSampleJson()))
  commitImportState(state, preview, undefined, 'skip')
}

async function loadState(): Promise<OfflineState> {
  if (cachedState) return cachedState
  if (!loadingPromise) {
    loadingPromise = (async () => {
      const stored = await idbGet()
      if (stored && stored.version === 1) {
        cachedState = stored
        hydrateAssets(stored.uploads ?? {})
        return stored
      }
      const fresh = buildEmptyState()
      seedState(fresh)
      cachedState = fresh
      hydrateAssets(fresh.uploads)
      await idbSet(fresh).catch(() => {})
      return fresh
    })()
  }
  return loadingPromise
}

async function persist(state: OfflineState) {
  cachedState = state
  hydrateAssets(state.uploads)
  await idbSet(state).catch(() => {})
}

export function resetOfflineCache() {
  cachedState = null
  loadingPromise = null
  clearOfflineAssets()
}

const leaves = (q: Question): (Question | SubQuestion)[] =>
  q.type === 'composite' ? q.subQuestions : [q]

function dueQuestion(q: Pick<Question, 'inWrongBook' | 'nextReviewAt'>, time = now()) {
  return q.inWrongBook || (!!q.nextReviewAt && q.nextReviewAt <= time)
}

function dueKnowledge(items: KnowledgePoint[], time = now()) {
  return items
    .filter((k) => k.nextReviewAt && k.nextReviewAt <= time)
    .sort((a, b) => a.nextReviewAt!.localeCompare(b.nextReviewAt!) || b.importance - a.importance)
}

function buildQuestion(
  subjectId: string,
  raw: z.input<typeof questionInput>,
  existing?: Question,
): Question {
  const parsed = questionInput.parse(raw)
  const ts = now()
  const id = existing?.id ?? uid()
  const subQuestions: SubQuestion[] = parsed.subQuestions.map((sub, i) => {
    const oldSub = existing?.subQuestions.find((s) => s.id === sub.id) ?? existing?.subQuestions[i]
    const subId = oldSub?.id ?? uid()
    return {
      ...sub,
      id: subId,
      subjectId,
      parentId: id,
      subOrder: i + 1,
      scoringPoints: sub.scoringPoints.map((p, idx) => ({
        id: p.id ?? String(idx + 1),
        text: p.text,
        score: p.score,
      })),
      wrongCount: oldSub?.wrongCount ?? 0,
      consecutiveCorrect: oldSub?.consecutiveCorrect ?? 0,
      inWrongBook: oldSub?.inWrongBook ?? false,
      mastery: oldSub?.mastery ?? 'unlearned',
      reviewCount: oldSub?.reviewCount ?? 0,
      intervalDays: oldSub?.intervalDays ?? 0,
      nextReviewAt: oldSub?.nextReviewAt ?? null,
      lastReviewedAt: oldSub?.lastReviewedAt ?? null,
      contentHash: questionHash(sub),
      createdAt: oldSub?.createdAt ?? ts,
      updatedAt: ts,
    }
  })
  const defaultScore =
    parsed.type === 'composite'
      ? subQuestions.reduce((sum, s) => sum + s.defaultScore, 0)
      : parsed.defaultScore
  return {
    ...parsed,
    id,
    subjectId,
    parentId: null,
    subOrder: 0,
    defaultScore,
    scoringPoints: parsed.scoringPoints.map((p, idx) => ({
      id: p.id ?? String(idx + 1),
      text: p.text,
      score: p.score,
    })),
    subQuestions,
    wrongCount: existing?.wrongCount ?? 0,
    consecutiveCorrect: existing?.consecutiveCorrect ?? 0,
    inWrongBook: existing?.inWrongBook ?? false,
    mastery: existing?.mastery ?? 'unlearned',
    reviewCount: existing?.reviewCount ?? 0,
    intervalDays: existing?.intervalDays ?? 0,
    nextReviewAt: existing?.nextReviewAt ?? null,
    lastReviewedAt: existing?.lastReviewedAt ?? null,
    contentHash: questionHash({ ...parsed, subQuestions }),
    createdAt: existing?.createdAt ?? ts,
    updatedAt: ts,
  }
}

function findQuestionItem(state: OfflineState, id: string): Question | SubQuestion | undefined {
  for (const q of state.questions) {
    if (q.id === id) return q
    for (const sub of q.subQuestions) {
      if (sub.id === id) return sub
    }
  }
  return undefined
}

function syncKnowledgeBacklinks(state: OfflineState) {
  const map = new Map<string, string[]>()
  for (const q of state.questions) {
    for (const item of [q, ...q.subQuestions]) {
      for (const kid of item.knowledgeIds) {
        const list = map.get(kid) ?? []
        if (!list.includes(q.id)) list.push(q.id)
        map.set(kid, list)
      }
    }
  }
  for (const k of state.knowledgePoints) {
    k.questionIds = map.get(k.id) ?? []
  }
}

function sessionView(e: StoredSession): SessionDetail {
  const { questions, knowledgePoints, report, ...config } = e.config
  const byId = new Map(e.attempts.map((a) => [a.questionId, a]))
  const blind = e.mode === 'exam' && e.status === 'in_progress'
  const grades = questions.map((q) => ({
    questionId: q.id,
    ...aggregateGrades(
      leaves(q).map(
        (item) =>
          byId.get(item.id) ?? { result: 'pending' as const, earnedScore: 0, maxScore: item.defaultScore },
      ),
    ),
  }))
  function visible<T extends Question | SubQuestion>(item: T) {
    const blankCount = item.type === 'fill' && Array.isArray(item.answer) ? item.answer.length : undefined
    const answered =
      'subQuestions' in item && item.type === 'composite'
        ? leaves(item).every((v) => byId.has(v.id))
        : byId.has(item.id)
    if (!blind && (e.mode === 'recite' || e.status !== 'in_progress' || answered)) {
      return { ...item, blankCount }
    }
    return {
      ...item,
      blankCount,
      answer: undefined,
      scoringPoints: undefined,
      explanation: undefined,
      personalNote: undefined,
    }
  }
  return {
    ...e,
    serverTime: now(),
    config,
    knowledgePoints,
    questions: questions.map((q) => ({
      ...visible(q),
      subQuestions: q.subQuestions.map((s) => visible(s)),
    })) as SessionDetail['questions'],
    attempts: e.attempts,
    grades: blind ? undefined : grades,
    report,
  }
}

function updateQuestionProgress(
  state: OfflineState,
  itemId: string,
  g: Grade,
  threshold: number,
) {
  const target = findQuestionItem(state, itemId)
  if (!target) return
  const subject = state.subjects.find((s) => s.id === target.subjectId)
  const correct = g.result === 'correct'
  const streak = correct ? target.consecutiveCorrect + 1 : 0
  const next = scheduleReview({
    reviewCount: target.reviewCount,
    intervalDays: target.intervalDays,
    examDate: subject?.examDate ?? null,
    rating: correct ? 'mastered' : g.result === 'partial' ? 'fuzzy' : 'unknown',
  })
  target.mastery = next.mastery
  target.reviewCount = next.reviewCount
  target.intervalDays = next.intervalDays
  target.nextReviewAt = next.nextReviewAt
  target.lastReviewedAt = next.lastReviewedAt
  target.wrongCount += correct ? 0 : 1
  target.consecutiveCorrect = streak
  target.inWrongBook = !correct || (target.inWrongBook && streak < threshold)
  target.updatedAt = now()
}

function settleSession(state: OfflineState, e: StoredSession) {
  const byId = new Map(e.attempts.map((a) => [a.questionId, a]))
  const earnedScore = e.attempts.reduce((sum, a) => sum + a.earnedScore, 0)
  if (e.attempts.some((a) => a.result === 'pending')) {
    e.status = 'grading'
    e.earnedScore = earnedScore
    return
  }
  const chapters = new Map<string, Weakness>()
  const knowledge = new Map<string, Weakness>()
  const add = (group: Map<string, Weakness>, id: string, title: string | undefined, g: Grade) => {
    if (!title) return
    const v = group.get(id) ?? { id, title, maxScore: 0, earnedScore: 0, lostScore: 0 }
    v.maxScore += g.maxScore
    v.earnedScore += g.earnedScore
    v.lostScore = v.maxScore - v.earnedScore
    group.set(id, v)
  }
  const threshold = state.settings.wrongBookAutoRemoveStreak
  for (const root of e.config.questions) {
    const childResults: Grade[] = []
    for (const q of leaves(root)) {
      const g = byId.get(q.id)
      if (!g) {
        if (e.mode === 'exam') fail('会话题目状态异常', 409)
        continue
      }
      childResults.push(g)
      updateQuestionProgress(state, q.id, g, threshold)
      const chId = q.chapterId ?? root.chapterId
      if (chId) {
        add(chapters, chId, state.chapters.find((c) => c.id === chId)?.title, g)
      }
      for (const kid of new Set([...root.knowledgeIds, ...q.knowledgeIds])) {
        add(knowledge, kid, state.knowledgePoints.find((k) => k.id === kid)?.title, g)
      }
    }
    if (root.type === 'composite' && childResults.length === root.subQuestions.length) {
      updateQuestionProgress(state, root.id, aggregateGrades(childResults), threshold)
    }
  }
  const weak = (m: Map<string, Weakness>) =>
    [...m.values()].filter((v) => v.lostScore > 1e-8).sort((a, b) => b.lostScore - a.lostScore)
  e.status = 'submitted'
  e.earnedScore = earnedScore
  e.config.report = { weakChapters: weak(chapters), weakKnowledgePoints: weak(knowledge) }
}

function recordAttempt(
  e: StoredSession,
  q: Question | SubQuestion,
  userAnswer: Attempt['userAnswer'],
  grade: Grade,
  assessment?: Assessment,
) {
  const existing = e.attempts.find((a) => a.questionId === q.id)
  const next: Attempt = {
    id: existing?.id ?? uid(),
    sessionId: e.id,
    questionId: q.id,
    userAnswer,
    result: grade.result,
    earnedScore: grade.earnedScore,
    maxScore: grade.maxScore,
    selfRating: assessment?.selfRating ?? null,
    checkedPoints: assessment?.checkedPoints ?? [],
    createdAt: now(),
  }
  if (existing) {
    Object.assign(existing, next)
  } else {
    e.attempts.push(next)
  }
}

function prepareImportPreview(
  state: OfflineState,
  preview: ImportPreview,
  subjectId?: string,
): { subjectId?: string } {
  const subject = subjectId
    ? state.subjects.find((s) => s.id === subjectId) ?? fail('科目不存在', 404)
    : state.subjects.find((s) => s.name === (preview.subject?.name ?? ''))
  if (subjectId) preview.warnings = preview.warnings.filter((w) => w.field !== 'subject')
  if (!subject && !preview.subject) {
    preview.errors.push({ field: 'subject', message: '需要科目名称或目标科目 ID' })
  }
  const titles = new Set(preview.knowledgePoints.map((k) => k.title))
  if (subject) {
    for (const k of state.knowledgePoints) {
      if (k.subjectId === subject.id) titles.add(k.title)
    }
  }
  preview.questions.forEach((q, i) => {
    const existing = subject
      ? state.questions.find((v) => v.subjectId === subject.id && v.contentHash === q.contentHash)
      : undefined
    if (existing) {
      q.existingId = existing.id
      q.duplicate = true
      preview.warnings.push({ field: 'questions.' + i, message: '科目内已有相同题目' })
    }
    for (const item of [q, ...q.subQuestions]) {
      for (const title of item.knowledgeTitles) {
        if (!titles.has(title)) {
          preview.warnings.push({
            field: 'questions.' + i + '.knowledgeTitles',
            message: '未匹配知识点 ' + title,
          })
        }
      }
    }
  })
  return { subjectId: subject?.id }
}

function commitImportState(
  state: OfflineState,
  p: ImportPreview,
  existingSubjectId?: string,
  strategy: 'skip' | 'overwrite' = 'skip',
): Imported {
  if (p.errors.length) fail('导入内容校验失败', 400)
  const ts = now()
  let subjectId = existingSubjectId
  if (!subjectId) {
    const sub: Subject = {
      ...subjectInput.parse(p.subject),
      id: uid(),
      createdAt: ts,
      updatedAt: ts,
    }
    state.subjects.push(sub)
    subjectId = sub.id
  }
  const chapterMap = new Map<string, string>()
  for (const c of state.chapters) {
    if (c.subjectId === subjectId) chapterMap.set(c.title, c.id)
  }
  const knowledgeMap = new Map<string, string>()
  for (const k of state.knowledgePoints) {
    if (k.subjectId === subjectId) knowledgeMap.set(k.title, k.id)
  }
  let addedChapters = 0
  let addedKnowledge = 0
  const ensureChapter = (title?: string, sortOrder = chapterMap.size, description = '') => {
    if (!title) return null
    if (!chapterMap.has(title)) {
      const ch: Chapter = {
        id: uid(),
        subjectId: subjectId!,
        title,
        description,
        sortOrder,
        createdAt: ts,
        updatedAt: ts,
      }
      state.chapters.push(ch)
      chapterMap.set(title, ch.id)
      addedChapters++
    }
    return chapterMap.get(title)!
  }
  for (const ch of p.chapters) ensureChapter(ch.title, ch.order ?? ch.sortOrder, ch.description)
  for (const k of p.knowledgePoints) {
    if (!knowledgeMap.has(k.title)) {
      const kp: KnowledgePoint = {
        ...knowledgeInput.parse({ ...k, chapterId: ensureChapter(k.chapter), questionIds: [] }),
        id: uid(),
        subjectId,
        mastery: 'unlearned',
        reviewCount: 0,
        intervalDays: 0,
        nextReviewAt: null,
        lastReviewedAt: null,
        createdAt: ts,
        updatedAt: ts,
      }
      state.knowledgePoints.push(kp)
      knowledgeMap.set(k.title, kp.id)
      addedKnowledge++
    }
  }
  const resolveItem = <T extends ImportQuestion | ImportQuestion['subQuestions'][number]>(item: T) => ({
    ...item,
    id: undefined,
    chapterId: ensureChapter(item.chapter),
    knowledgeIds: item.knowledgeTitles.flatMap((t) => knowledgeMap.get(t) ?? []),
  })
  let skipped = 0
  let overwritten = 0
  let inserted = 0
  const unique = new Map<string, { questionId: string; score: number }>()
  for (const q of p.questions) {
    const prior = q.existingId ?? unique.get(q.contentHash)?.questionId
    let questionId = prior
    if (prior && strategy === 'skip') {
      skipped++
    } else {
      const before = prior ? state.questions.find((x) => x.id === prior) : undefined
      const built = buildQuestion(
        subjectId,
        {
          ...resolveItem(q),
          personalNote: before?.personalNote ?? '',
          isFavorite: before?.isFavorite ?? false,
          subQuestions: q.subQuestions.map((sub, i) => {
            const old = before?.subQuestions[i]
            return {
              ...resolveItem(sub),
              id: old?.id,
              personalNote: old?.personalNote ?? '',
              isFavorite: old?.isFavorite ?? false,
            }
          }),
        },
        before,
      )
      if (before) {
        const idx = state.questions.indexOf(before)
        state.questions[idx] = built
        overwritten++
      } else {
        state.questions.push(built)
        inserted++
      }
      questionId = built.id
    }
    unique.set(q.contentHash, { questionId: questionId!, score: q.defaultScore })
  }
  const paperSpecs = p.papers?.length
    ? p.papers
    : p.paper
      ? [{ ...p.paper, questionHashes: [...unique.keys()] }]
      : []
  const paperIds: string[] = []
  for (const spec of paperSpecs) {
    const items = spec.questionHashes
      .map((hash) => unique.get(hash))
      .filter((v): v is { questionId: string; score: number } => Boolean(v))
      .map((item, i) => ({
        id: uid(),
        questionId: item.questionId,
        score: item.score,
        sortOrder: i,
      }))
    const newPaper: Paper = {
      title: spec.title,
      description: spec.description,
      durationMinutes: spec.durationMinutes,
      partialMultipleCredit: spec.partialMultipleCredit,
      id: uid(),
      subjectId,
      totalScore: items.reduce((s, v) => s + v.score, 0),
      questions: items,
      createdAt: ts,
      updatedAt: ts,
    }
    state.papers.push(newPaper)
    paperIds.push(newPaper.id)
  }
  syncKnowledgeBacklinks(state)
  return {
    subjectId,
    inserted,
    addedChapters,
    addedKnowledge,
    skipped,
    overwritten,
    questionIds: [...unique.values()].map((v) => v.questionId),
    paperId: paperIds[0],
    paperIds,
    warnings: p.warnings,
  }
}

async function parseImportBody(body: ImportBody): Promise<{
  preview: ImportPreview & { images?: Record<string, string> }
  uploads: Record<string, string>
  subjectId?: string
  duplicateStrategy: 'skip' | 'overwrite'
}> {
  const uploads: Record<string, string> = {}
  const imageRewrites: Record<string, string> = {}
  const previewImages: Record<string, string> = {}
  let content = ''
  let format: 'json' | 'markdown' | undefined
  let subjectId: string | undefined
  let duplicateStrategy: 'skip' | 'overwrite' = 'skip'

  if (body instanceof FormData) {
    const file = body.get('file')
    subjectId = (body.get('subjectId') as string | null) || undefined
    const strat = body.get('duplicateStrategy')
    if (strat === 'overwrite') duplicateStrategy = 'overwrite'
    if (!(file instanceof File)) fail('请选择要导入的文件')
    const lower = file.name.toLowerCase()
    if (lower.endsWith('.zip')) {
      const entries = unzipSync(await readBlobBytes(file))
      const cleanEntries = Object.entries(entries).filter(([p]) => {
        const norm = p.replace(/^\.\//, '')
        const base = norm.split('/').at(-1) ?? ''
        return (
          !norm.endsWith('/') &&
          !norm.startsWith('__MACOSX/') &&
          !base.startsWith('._') &&
          base !== '.DS_Store' &&
          base !== 'Thumbs.db'
        )
      })
      const docs = cleanEntries
        .filter(([p]) => /\.(md|json)$/i.test(p))
        .sort(([a], [b]) => a.localeCompare(b))
      if (!docs.length) fail('ZIP 中未找到 .json 或 .md 文档')
      const zipImages: Record<string, string> = {}
      for (const [entryPath, bytes] of cleanEntries) {
        if (!isImageFile(entryPath)) continue
        const normPath = entryPath.replace(/^\.\//, '')
        const baseName = normPath.split('/').at(-1)!
        const ext = baseName.split('.').pop()?.toLowerCase() || 'png'
        const stableName = `${hashText(baseName + bytes.length)}.${ext}`
        const dataUrl = bytesToDataUrl(bytes, baseName)
        const uploadPath = '/uploads/' + stableName
        zipImages[normPath] = uploadPath
        uploads[stableName] = dataUrl
        previewImages[uploadPath] = dataUrl
      }
      const parts = docs.map(([docPath, docBytes]) => {
        const normDoc = docPath.replace(/^\.\//, '')
        const docFormat = /\.md$/i.test(normDoc) ? 'markdown' : 'json'
        const docImages = buildDocImageMap(normDoc, zipImages)
        return {
          name: normDoc,
          preview: parseImport(strFromU8(docBytes), docFormat, docImages),
        }
      })
      const merged = mergeImportPreviews(parts, Object.keys(zipImages).length)
      return {
        preview: { ...merged, images: previewImages },
        uploads,
        subjectId,
        duplicateStrategy,
      }
    } else if (lower.endsWith('.json') || lower.endsWith('.md')) {
      format = lower.endsWith('.md') ? 'markdown' : 'json'
      content = await readBlobText(file)
    } else {
      fail('仅支持 .json、.md 和 .zip')
    }
  } else {
    subjectId = body.subjectId
    duplicateStrategy = body.duplicateStrategy ?? 'skip'
    content = typeof body.content === 'string' ? body.content : JSON.stringify(body.content)
    if (body.format) format = body.format === 'json' ? 'json' : 'markdown'
  }

  if (!content.trim()) fail('请提供导入内容')
  const resolvedFormat = format ?? (content.trim().startsWith('{') ? 'json' : 'markdown')
  const parsed = parseImport(content, resolvedFormat, imageRewrites)
  return {
    preview: { ...parsed, images: previewImages },
    uploads,
    subjectId,
    duplicateStrategy,
  }
}

export const offlineApi = {
  health: async () => ({ ok: true, passwordRequired: false }),
  status: async () => ({ passwordRequired: false, authenticated: true }),
  login: async (_password: string) => ({ authenticated: true }),
  logout: async () => ({ ok: true }),

  settings: async (): Promise<Settings> => {
    const s = await loadState()
    return { ...s.settings }
  },
  preferences: async (patch: Partial<Settings>): Promise<Settings> => {
    const s = await loadState()
    s.settings = settingsSchema.parse({ ...s.settings, ...patch })
    await persist(s)
    return { ...s.settings }
  },

  network: async () => ({ urls: [] as string[], localhost: '', port: 0 }),

  dashboard: async (subjectId?: string): Promise<Summary> => {
    const s = await loadState()
    const time = now()
    const subjects = s.subjects
      .filter((v) => !subjectId || v.id === subjectId)
      .sort((a, b) => a.sortOrder - b.sortOrder)
    const kps = s.knowledgePoints.filter((k) => !subjectId || k.subjectId === subjectId)
    const qs = s.questions.filter((q) => !subjectId || q.subjectId === subjectId)
    const stats = subjects.map((sub) => {
      const items = kps.filter((k) => k.subjectId === sub.id)
      const masteredCount = items.filter((k) => k.mastery === 'mastered').length
      const subQuestions = qs.filter((q) => q.subjectId === sub.id)
      const subQIds = new Set(subQuestions.flatMap(leaves).map((x) => x.id))
      let attemptCount = 0
      let correctCount = 0
      for (const sess of s.sessions) {
        if (sess.status !== 'submitted') continue
        for (const a of sess.attempts) {
          if (subQIds.has(a.questionId) && a.result !== 'pending') {
            attemptCount++
            if (a.result === 'correct') correctCount++
          }
        }
      }
      return {
        ...sub,
        daysUntilExam: sub.examDate ? daysUntil(sub.examDate) : null,
        knowledgeCount: items.length,
        masteredCount,
        masteryRate: items.length ? masteredCount / items.length : 0,
        questionCount: subQuestions.length,
        attemptCount,
        correctCount,
        accuracy: attemptCount ? correctCount / attemptCount : 0,
      }
    })
    const trend = s.sessions
      .filter(
        (e) =>
          e.mode === 'exam' &&
          e.status === 'submitted' &&
          (!subjectId || e.subjectId === subjectId),
      )
      .sort((a, b) => (a.submittedAt ?? '').localeCompare(b.submittedAt ?? ''))
      .slice(-10)
      .map(({ id, title, subjectId: sid, submittedAt, totalScore, earnedScore }) => ({
        id,
        title,
        subjectId: sid,
        submittedAt,
        totalScore,
        earnedScore,
      }))
    return {
      subjects: stats,
      today: {
        knowledgePoints: dueKnowledge(kps, time),
        unlearnedKnowledgePoints: kps
          .filter((k) => k.mastery === 'unlearned' && !k.nextReviewAt)
          .sort((a, b) => b.importance - a.importance),
        questions: qs.filter((q) => [q, ...q.subQuestions].some((v) => dueQuestion(v, time))),
      },
      trend,
    }
  },

  subjects: {
    list: async () => {
      const s = await loadState()
      return [...s.subjects].sort((a, b) => a.sortOrder - b.sortOrder)
    },
    get: async (id: string) => {
      const s = await loadState()
      return s.subjects.find((v) => v.id === id) ?? fail('科目不存在', 404)
    },
    create: async (body: z.input<typeof subjectInput>) => {
      const s = await loadState()
      const ts = now()
      const sub: Subject = { ...subjectInput.parse(body), id: uid(), createdAt: ts, updatedAt: ts }
      s.subjects.push(sub)
      await persist(s)
      return sub
    },
    update: async (id: string, body: Partial<z.input<typeof subjectInput>>) => {
      const s = await loadState()
      const idx = s.subjects.findIndex((v) => v.id === id)
      if (idx < 0) fail('科目不存在', 404)
      const current = s.subjects[idx]!
      const next: Subject = {
        ...current,
        ...subjectInput.parse({ ...current, ...body }),
        updatedAt: now(),
      }
      s.subjects[idx] = next
      await persist(s)
      return next
    },
    remove: async (id: string) => {
      const s = await loadState()
      s.subjects = s.subjects.filter((v) => v.id !== id)
      s.chapters = s.chapters.filter((v) => v.subjectId !== id)
      s.knowledgePoints = s.knowledgePoints.filter((v) => v.subjectId !== id)
      s.questions = s.questions.filter((v) => v.subjectId !== id)
      s.papers = s.papers.filter((v) => v.subjectId !== id)
      s.sessions = s.sessions.filter((v) => v.subjectId !== id)
      await persist(s)
      return { ok: true }
    },
  },

  chapters: {
    list: async (subjectId: string) => {
      const s = await loadState()
      return s.chapters
        .filter((c) => c.subjectId === subjectId)
        .sort((a, b) => a.sortOrder - b.sortOrder)
    },
    get: async (id: string) => {
      const s = await loadState()
      return s.chapters.find((c) => c.id === id) ?? fail('章节不存在', 404)
    },
    create: async (subjectId: string, body: z.input<typeof chapterInput>) => {
      const s = await loadState()
      const ts = now()
      const ch: Chapter = {
        ...chapterInput.parse(body),
        id: uid(),
        subjectId,
        createdAt: ts,
        updatedAt: ts,
      }
      s.chapters.push(ch)
      await persist(s)
      return ch
    },
    update: async (id: string, body: Partial<z.input<typeof chapterInput>>) => {
      const s = await loadState()
      const ch = s.chapters.find((c) => c.id === id) ?? fail('章节不存在', 404)
      Object.assign(ch, chapterInput.parse({ ...ch, ...body }), { updatedAt: now() })
      await persist(s)
      return ch
    },
    remove: async (id: string) => {
      const s = await loadState()
      s.chapters = s.chapters.filter((c) => c.id !== id)
      for (const k of s.knowledgePoints) if (k.chapterId === id) k.chapterId = null
      for (const q of s.questions) {
        if (q.chapterId === id) q.chapterId = null
        for (const sub of q.subQuestions) if (sub.chapterId === id) sub.chapterId = null
      }
      await persist(s)
      return { ok: true }
    },
    reorder: async (subjectId: string, chapterIds: string[]) => {
      const s = await loadState()
      chapterIds.forEach((cid, i) => {
        const ch = s.chapters.find((c) => c.id === cid && c.subjectId === subjectId)
        if (ch) ch.sortOrder = i
      })
      await persist(s)
      return s.chapters
        .filter((c) => c.subjectId === subjectId)
        .sort((a, b) => a.sortOrder - b.sortOrder)
    },
  },

  knowledge: {
    list: async (params: KnowledgeFilter = {}) => {
      const s = await loadState()
      const q = params.search?.trim().toLowerCase()
      return s.knowledgePoints.filter(
        (k) =>
          (!params.subjectId || k.subjectId === params.subjectId) &&
          (!params.chapterId || k.chapterId === params.chapterId) &&
          (!params.mastery || k.mastery === params.mastery) &&
          (!params.tag || k.tags.includes(params.tag)) &&
          (!q || (k.title + ' ' + k.content).toLowerCase().includes(q)),
      )
    },
    get: async (id: string) => {
      const s = await loadState()
      return s.knowledgePoints.find((k) => k.id === id) ?? fail('知识点不存在', 404)
    },
    create: async (body: z.input<typeof knowledgeInput> & { subjectId: string }) => {
      const s = await loadState()
      const ts = now()
      const kp: KnowledgePoint = {
        ...knowledgeInput.parse(body),
        id: uid(),
        subjectId: body.subjectId,
        mastery: 'unlearned',
        reviewCount: 0,
        intervalDays: 0,
        nextReviewAt: null,
        lastReviewedAt: null,
        createdAt: ts,
        updatedAt: ts,
      }
      s.knowledgePoints.push(kp)
      await persist(s)
      return kp
    },
    update: async (id: string, body: Partial<z.input<typeof knowledgeInput>>) => {
      const s = await loadState()
      const kp = s.knowledgePoints.find((k) => k.id === id) ?? fail('知识点不存在', 404)
      Object.assign(kp, knowledgeInput.parse({ ...kp, ...body }), { updatedAt: now() })
      await persist(s)
      return kp
    },
    remove: async (id: string) => {
      const s = await loadState()
      s.knowledgePoints = s.knowledgePoints.filter((k) => k.id !== id)
      for (const q of s.questions) {
        q.knowledgeIds = q.knowledgeIds.filter((v) => v !== id)
        for (const sub of q.subQuestions) sub.knowledgeIds = sub.knowledgeIds.filter((v) => v !== id)
      }
      await persist(s)
      return { ok: true }
    },
    review: async (id: string, rating: Rating) => {
      const s = await loadState()
      const kp = s.knowledgePoints.find((k) => k.id === id) ?? fail('知识点不存在', 404)
      const sub = s.subjects.find((v) => v.id === kp.subjectId)
      const next = scheduleReview({
        reviewCount: kp.reviewCount,
        intervalDays: kp.intervalDays,
        examDate: sub?.examDate ?? null,
        rating,
      })
      Object.assign(kp, next, { updatedAt: now() })
      await persist(s)
      return { ...kp }
    },
  },

  questions: {
    list: async (params: QuestionFilter = {}) => {
      const s = await loadState()
      const search = params.search?.trim().toLowerCase()
      return s.questions.filter((q) => {
        const all = [q, ...q.subQuestions]
        return (
          (!params.subjectId || q.subjectId === params.subjectId) &&
          (!params.chapterId || q.chapterId === params.chapterId) &&
          (!params.type || q.type === params.type) &&
          (!params.difficulty || q.difficulty === params.difficulty) &&
          (params.isFavorite === undefined || all.some((v) => v.isFavorite === params.isFavorite)) &&
          (params.inWrongBook === undefined || all.some((v) => v.inWrongBook === params.inWrongBook)) &&
          (!params.source || q.source === params.source) &&
          (!params.knowledgeId || all.some((v) => v.knowledgeIds.includes(params.knowledgeId!))) &&
          (!params.tag || all.some((v) => v.tags.includes(params.tag!))) &&
          (!search || all.some((v) => (v.content + ' ' + v.personalNote + ' ' + v.source).toLowerCase().includes(search)))
        )
      })
    },
    get: async (id: string) => {
      const s = await loadState()
      return s.questions.find((q) => q.id === id) ?? fail('题目不存在', 404)
    },
    create: async (body: z.input<typeof questionInput> & { subjectId: string }) => {
      const s = await loadState()
      const q = buildQuestion(body.subjectId, body)
      s.questions.push(q)
      syncKnowledgeBacklinks(s)
      await persist(s)
      return q
    },
    update: async (id: string, body: Partial<z.input<typeof questionInput>>) => {
      const s = await loadState()
      const idx = s.questions.findIndex((q) => q.id === id)
      if (idx < 0) fail('题目不存在', 404)
      const current = s.questions[idx]!
      const next = buildQuestion(current.subjectId, { ...current, ...body }, current)
      s.questions[idx] = next
      syncKnowledgeBacklinks(s)
      await persist(s)
      return next
    },
    remove: async (id: string) => {
      const s = await loadState()
      s.questions = s.questions.filter((q) => q.id !== id)
      for (const p of s.papers) {
        p.questions = p.questions.filter((pq) => pq.questionId !== id)
        p.totalScore = p.questions.reduce((sum, pq) => sum + pq.score, 0)
      }
      syncKnowledgeBacklinks(s)
      await persist(s)
      return { ok: true }
    },
    favorite: async (id: string, isFavorite: boolean) => {
      const s = await loadState()
      const item = findQuestionItem(s, id) ?? fail('题目不存在', 404)
      item.isFavorite = isFavorite
      item.updatedAt = now()
      await persist(s)
      return s.questions.find((q) => q.id === (item.parentId ?? item.id))!
    },
    wrong: async (id: string, inWrongBook: boolean) => {
      const s = await loadState()
      const item = findQuestionItem(s, id) ?? fail('题目不存在', 404)
      item.inWrongBook = inWrongBook
      if (!inWrongBook) item.consecutiveCorrect = 0
      item.updatedAt = now()
      const root = s.questions.find((q) => q.id === (item.parentId ?? item.id))!
      if (!inWrongBook && item.id === root.id) {
        for (const sub of root.subQuestions) sub.inWrongBook = false
      }
      await persist(s)
      return root
    },
  },

  papers: {
    list: async (subjectId?: string) => {
      const s = await loadState()
      return s.papers.filter((p) => !subjectId || p.subjectId === subjectId)
    },
    get: async (id: string) => {
      const s = await loadState()
      return s.papers.find((p) => p.id === id) ?? fail('试卷不存在', 404)
    },
    create: async (body: z.input<typeof paperInput> & { subjectId: string }) => {
      const s = await loadState()
      const parsed = paperInput.parse(body)
      const ts = now()
      const items = parsed.questions.map((pq, i) => {
        const q = s.questions.find((x) => x.id === pq.questionId) ?? fail('题目不存在', 400)
        return {
          id: uid(),
          questionId: q.id,
          score: pq.score ?? q.defaultScore,
          sortOrder: i,
        }
      })
      const p: Paper = {
        id: uid(),
        subjectId: body.subjectId,
        title: parsed.title,
        description: parsed.description,
        durationMinutes: parsed.durationMinutes,
        partialMultipleCredit: parsed.partialMultipleCredit,
        totalScore: items.reduce((sum, v) => sum + v.score, 0),
        questions: items,
        createdAt: ts,
        updatedAt: ts,
      }
      s.papers.push(p)
      await persist(s)
      return p
    },
    update: async (id: string, body: Partial<z.input<typeof paperInput>>) => {
      const s = await loadState()
      const p = s.papers.find((v) => v.id === id) ?? fail('试卷不存在', 404)
      const parsed = paperInput.parse({
        title: body.title ?? p.title,
        description: body.description ?? p.description,
        durationMinutes: body.durationMinutes ?? p.durationMinutes,
        partialMultipleCredit: body.partialMultipleCredit ?? p.partialMultipleCredit,
        questions:
          body.questions ?? p.questions.map((v) => ({ questionId: v.questionId, score: v.score })),
      })
      const items = parsed.questions.map((pq, i) => {
        const q = s.questions.find((x) => x.id === pq.questionId) ?? fail('题目不存在', 400)
        return { id: uid(), questionId: q.id, score: pq.score ?? q.defaultScore, sortOrder: i }
      })
      Object.assign(p, {
        title: parsed.title,
        description: parsed.description,
        durationMinutes: parsed.durationMinutes,
        partialMultipleCredit: parsed.partialMultipleCredit,
        questions: items,
        totalScore: items.reduce((sum, v) => sum + v.score, 0),
        updatedAt: now(),
      })
      await persist(s)
      return p
    },
    remove: async (id: string) => {
      const s = await loadState()
      s.papers = s.papers.filter((p) => p.id !== id)
      await persist(s)
      return { ok: true }
    },
  },

  sessions: {
    list: async (subjectId?: string, mode?: Session['mode']) => {
      const s = await loadState()
      return s.sessions
        .filter((e) => (!subjectId || e.subjectId === subjectId) && (!mode || e.mode === mode))
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
        .map(({ config: { questions, knowledgePoints, ...config }, attempts: _a, ...e }) => ({
          ...e,
          config,
          questionIds: questions.map((q) => q.id),
          knowledgeIds: knowledgePoints?.map((k) => k.id),
        }))
    },
    create: async (raw: Start): Promise<SessionDetail> => {
      const s = await loadState()
      const input = sessionInput.parse(raw)
      const { config, mode, paperId, questionIds } = input
      const preset = paperId ? s.papers.find((p) => p.id === paperId) : undefined
      if (paperId && !preset) fail('试卷不存在', 404)
      const subjectId = input.subjectId ?? preset?.subjectId ?? null
      const pool = s.questions.filter((q) => !subjectId || q.subjectId === subjectId)
      const byId = new Map(pool.map((q) => [q.id, q]))
      const ids = preset?.questions.map((v) => v.questionId) ?? questionIds
      let questions = ids
        ? ids.map((id) => byId.get(id) ?? fail('题目不存在或科目不匹配', 400))
        : pool.filter(
            (q) =>
              (mode !== 'wrong' || [q, ...q.subQuestions].some((v) => v.inWrongBook)) &&
              (mode !== 'review' || [q, ...q.subQuestions].some((v) => dueQuestion(v))) &&
              (!config.chapterId || q.chapterId === config.chapterId) &&
              (!config.type || config.type === q.type) &&
              (!config.difficulty || config.difficulty === q.difficulty) &&
              (!config.knowledgeId ||
                [q, ...q.subQuestions].some((v) => v.knowledgeIds.includes(config.knowledgeId!))) &&
              (!config.tag || q.tags.includes(config.tag)) &&
              (config.favorite === undefined || q.isFavorite === config.favorite),
          )
      if (!ids && config.random) {
        questions = questions.slice()
        for (let i = questions.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1))
          ;[questions[i], questions[j]] = [questions[j]!, questions[i]!]
        }
      }
      if (!ids && config.limit) questions = questions.slice(0, config.limit)
      const frozen = questions.map((q) => structuredClone(q))
      preset?.questions.forEach(({ score }, i) => {
        const q = frozen[i]!
        for (const child of q.subQuestions) child.defaultScore *= score / q.defaultScore
        q.defaultScore = score
      })
      const knowledgePoints =
        mode === 'review' && !ids
          ? [
              ...dueKnowledge(
                s.knowledgePoints.filter((k) => !subjectId || k.subjectId === subjectId),
              ),
              ...(config.includeUnlearned
                ? s.knowledgePoints.filter(
                    (k) =>
                      (!subjectId || k.subjectId === subjectId) &&
                      k.mastery === 'unlearned' &&
                      !k.nextReviewAt,
                  )
                : []),
            ].filter(
              (k) =>
                (!config.chapterId || config.chapterId === k.chapterId) &&
                (!config.tag || k.tags.includes(config.tag)) &&
                (!config.knowledgeId || config.knowledgeId === k.id),
            )
          : undefined
      if (!frozen.length && !knowledgePoints?.length) fail('没有符合条件的题目或知识点', 400)
      const multipleChoiceScoring = preset
        ? preset.partialMultipleCredit
          ? 'partial'
          : 'strict'
        : (config.multipleChoiceScoring ?? s.settings.multipleChoiceScoring)
      const sess: StoredSession = {
        id: uid(),
        subjectId,
        paperId: paperId ?? null,
        mode,
        title:
          input.title ??
          preset?.title ??
          {
            practice: '专项练习',
            wrong: '错题重刷',
            review: '今日复习',
            recite: '背题速览',
            exam: '模拟考试',
          }[mode],
        status: 'in_progress',
        startedAt: now(),
        submittedAt: null,
        durationSeconds: 0,
        totalScore: frozen.reduce((sum, q) => sum + q.defaultScore, 0),
        earnedScore: 0,
        config: {
          ...config,
          flaggedQuestionIds: [],
          questions: frozen,
          knowledgePoints,
          durationMinutes: preset?.durationMinutes ?? config.durationMinutes,
          multipleChoiceScoring,
        },
        attempts: [],
      }
      s.sessions.push(sess)
      await persist(s)
      return sessionView(sess)
    },
    get: async (id: string) => {
      const s = await loadState()
      const e = s.sessions.find((v) => v.id === id) ?? fail('会话不存在', 404)
      return sessionView(e)
    },
    answer: async (id: string, raw: AnswerInput) => {
      const s = await loadState()
      const body = answerInput.parse(raw)
      const e = s.sessions.find((v) => v.id === id) ?? fail('会话不存在', 404)
      if (e.status !== 'in_progress' || e.mode === 'recite') fail('当前状态不能作答', 409)
      const answerVal = body.answer !== undefined ? body.answer : body.userAnswer
      const correcting = body.override !== undefined || body.corrections !== undefined
      const isFlagOnly = answerVal === undefined && !correcting && body.flagged !== undefined
      const target = isFlagOnly
        ? e.config.questions.flatMap((root) => [root, ...root.subQuestions]).find((x) => x.id === body.questionId)
        : e.config.questions.flatMap(leaves).find((x) => x.id === body.questionId)
      if (!target) fail('题目不在当前会话中', 400)
      if (body.flagged !== undefined) {
        const flags = new Set(e.config.flaggedQuestionIds)
        if (body.flagged) flags.add(target.id)
        else flags.delete(target.id)
        e.config.flaggedQuestionIds = [...flags]
      }
      if (!isFlagOnly) {
        const old = e.attempts.find((a) => a.questionId === target.id)
        const val = answerVal !== undefined ? answerVal : correcting ? old?.userAnswer : undefined
        if (val === undefined) fail('缺少答案', 400)
        const grade: Grade =
          e.mode === 'exam'
            ? { result: 'pending', earnedScore: 0, maxScore: target.defaultScore }
            : gradeQuestion(target, val, {
                ...body,
                multipleChoiceScoring: e.config.multipleChoiceScoring,
              })
        recordAttempt(e, target, val, grade)
      }
      await persist(s)
      return sessionView(e)
    },
    grade: async (id: string, raw: SubjectiveInput) => {
      const s = await loadState()
      const body = subjectiveInput.parse(raw)
      const e = s.sessions.find((v) => v.id === id) ?? fail('会话不存在', 404)
      const q = e.config.questions.flatMap(leaves).find((v) => v.id === body.questionId)
      const old = e.attempts.find((a) => a.questionId === body.questionId)
      if (!q || q.type !== 'subjective' || !old) fail('请先提交主观题答案', 400)
      const grade = gradeQuestion(q, old.userAnswer, body)
      if (grade.result === 'pending') fail('请提供踩分点、自评等级或分值', 400)
      recordAttempt(e, q, old.userAnswer, grade, body)
      if (e.status === 'grading') settleSession(s, e)
      await persist(s)
      return sessionView(e)
    },
    submit: async (id: string, _assessOnPaper = false) => {
      const s = await loadState()
      const e = s.sessions.find((v) => v.id === id) ?? fail('会话不存在', 404)
      if (e.status !== 'in_progress') fail('已经交卷', 409)
      const elapsed = Math.max(0, Math.floor((Date.now() - Date.parse(e.startedAt)) / 1000))
      e.submittedAt = now()
      e.durationSeconds =
        e.mode === 'exam' && e.config.durationMinutes
          ? Math.min(elapsed, e.config.durationMinutes * 60)
          : elapsed
      if (e.mode === 'recite') {
        e.status = 'submitted'
        await persist(s)
        return sessionView(e)
      }
      const byId = new Map(e.attempts.map((a) => [a.questionId, a]))
      for (const q of e.config.questions.flatMap(leaves)) {
        const old = byId.get(q.id)
        if (e.mode !== 'exam') {
          if (!old) continue
          continue
        }
        const ans = old?.userAnswer ?? null
        recordAttempt(e, q, ans, gradeQuestion(q, ans, e.config))
      }
      settleSession(s, e)
      await persist(s)
      return sessionView(e)
    },
  },

  upload: async (file: File) => {
    const s = await loadState()
    const bytes = await readBlobBytes(file)
    const ext = file.name.split('.').pop()?.toLowerCase() || 'png'
    const filename = `${hashText(file.name + Date.now() + bytes.length)}.${ext}`
    const dataUrl = bytesToDataUrl(bytes, file.name)
    s.uploads[filename] = dataUrl
    await persist(s)
    return { url: '/uploads/' + filename, filename }
  },

  preview: async (body: ImportBody) => {
    const s = await loadState()
    const { preview, subjectId } = await parseImportBody(body)
    prepareImportPreview(s, preview, subjectId)
    return preview
  },

  commit: async (body: ImportBody) => {
    const s = await loadState()
    const { preview, uploads, subjectId, duplicateStrategy } = await parseImportBody(body)
    const { subjectId: targetId } = prepareImportPreview(s, preview, subjectId)
    if (preview.errors.length) fail(preview.errors[0]?.message || '导入校验失败', 400)
    const result = commitImportState(s, preview, targetId, duplicateStrategy)
    Object.assign(s.uploads, uploads)
    await persist(s)
    return result
  },

  backup: async (): Promise<Blob> => {
    const s = await loadState()
    const files: Record<string, Uint8Array> = {}
    const { uploads, ...rest } = s
    files['yanti-offline-backup.json'] = strToU8(JSON.stringify({ ...rest, uploadNames: Object.keys(uploads) }, null, 2))
    for (const [name, dataUrl] of Object.entries(uploads)) {
      files['uploads/' + name] = dataUrlToBytes(dataUrl)
    }
    const zipped = zipSync(files)
    const copy = new Uint8Array(zipped.byteLength)
    copy.set(zipped)
    return new Blob([copy.buffer], { type: 'application/zip' })
  },

  restore: async (file: File) => {
    const bytes = await readBlobBytes(file)
    const entries = unzipSync(bytes)
    const manifestBytes = entries['yanti-offline-backup.json']
    if (!manifestBytes) {
      fail('当前离线模式仅支持恢复由「离线模式导出」生成的 ZIP 备份，或使用「导入内容」导入题库 ZIP', 400)
    }
    const parsed = JSON.parse(strFromU8(manifestBytes)) as OfflineState & { uploadNames?: string[] }
    if (parsed.version !== 1 || !Array.isArray(parsed.subjects)) {
      fail('备份文件格式无效', 400)
    }
    const uploads: Record<string, string> = {}
    for (const [path, data] of Object.entries(entries)) {
      if (!path.startsWith('uploads/') || path.endsWith('/')) continue
      const name = path.slice('uploads/'.length)
      uploads[name] = bytesToDataUrl(data, name)
    }
    const restored: OfflineState = {
      version: 1,
      subjects: parsed.subjects,
      chapters: parsed.chapters ?? [],
      knowledgePoints: parsed.knowledgePoints ?? [],
      questions: parsed.questions ?? [],
      papers: parsed.papers ?? [],
      sessions: parsed.sessions ?? [],
      settings: settingsSchema.parse(parsed.settings ?? {}),
      uploads,
    }
    await persist(restored)
    return { ok: true }
  },
}
