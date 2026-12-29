import type { z } from 'zod'
import type {
  AnswerInput,
  Chapter,
  ImportPreview,
  KnowledgePoint,
  Paper,
  Question,
  Rating,
  Session,
  SessionDetail,
  Settings,
  Subject,
  SubjectiveInput,
  chapterInput,
  knowledgeInput,
  paperInput,
  questionInput,
  subjectInput,
} from '@yanti/shared'
import { getApiBase, getTransportConfig } from './transport'
import type { ImportBody, Imported, KnowledgeFilter, QuestionFilter, Start, Summary } from './types'

type OfflineModule = typeof import('./offline')
let offlinePromise: Promise<OfflineModule['offlineApi']> | null = null
const getOffline = () => (offlinePromise ??= import('./offline').then((m) => m.offlineApi))

export type { ImportBody, Imported, KnowledgeFilter, QuestionFilter, Start, Summary } from './types'
export {
  getTransportConfig,
  isNativeApp,
  normalizeServerUrl,
  resolveAssetUrl,
  setTransportConfig,
  testRemoteConnection,
  type DataMode,
  type TransportConfig,
} from './transport'

type Ok = { ok: boolean }
type Scoped = { subjectId: string }

export function toast(message: string) {
  window.dispatchEvent(new CustomEvent('notice', { detail: message }))
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly details?: unknown,
  ) {
    super(message)
  }
}

const isOffline = () => getTransportConfig().mode === 'offline'

async function runOffline<T>(fn: (o: OfflineModule['offlineApi']) => Promise<T>): Promise<T> {
  try {
    return await fn(await getOffline())
  } catch (error) {
    const status = typeof (error as { status?: unknown })?.status === 'number' ? (error as { status: number }).status : 400
    const msg = error instanceof Error ? error.message : '本地操作失败'
    const e = new ApiError(msg, status)
    toast(e.message)
    throw e
  }
}

async function request<T>(
  path: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
): Promise<T> {
  const form = body instanceof FormData
  const base = getApiBase()
  try {
    const res = await fetch(base + '/api/' + path, {
      method,
      credentials: 'include',
      headers: form || body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: form ? body : JSON.stringify(body),
    })
    if (!res.ok) {
      const data = await res.json().catch(() => null)
      if (res.status === 401 && !path.startsWith('auth/')) window.dispatchEvent(new Event('locked'))
      throw new ApiError(
        data?.issues?.[0]?.message ||
          data?.errors?.[0]?.message ||
          data?.error ||
          '请求失败 ' + res.status,
        res.status,
        data,
      )
    }
    return path === 'backup/export' ? ((await res.blob()) as T) : await res.json()
  } catch (error) {
    const e = error instanceof ApiError ? error : new ApiError('连接失败，请检查服务并重试', 0)
    toast(e.message)
    throw e
  }
}

function query(params: object) {
  const q = new URLSearchParams()
  for (const [key, v] of Object.entries(params)) if (v !== undefined && v !== null) q.set(key, String(v))
  return q.size ? '?' + q : ''
}

function fileBody(file: File) {
  const data = new FormData()
  data.append('file', file)
  return data
}

const chaptersPath = (id: string) => 'subjects/' + id + '/chapters'

export const api = {
  health: () =>
    isOffline() ? runOffline((o) => o.health()) : request<Ok & { passwordRequired: boolean }>('health'),
  status: () =>
    isOffline()
      ? runOffline((o) => o.status())
      : request<{ passwordRequired: boolean; authenticated: boolean }>('auth/status'),
  login: (password: string) =>
    isOffline()
      ? runOffline((o) => o.login(password))
      : request<{ authenticated: boolean }>('auth/login', { password }),
  logout: () =>
    isOffline() ? runOffline((o) => o.logout()) : request<{ authenticated: boolean }>('auth/logout', {}),
  settings: () => (isOffline() ? runOffline((o) => o.settings()) : request<Settings>('settings')),
  preferences: (data: Partial<Settings>) =>
    isOffline() ? runOffline((o) => o.preferences(data)) : request<Settings>('settings', data, 'PATCH'),
  network: () =>
    isOffline()
      ? runOffline((o) => o.network())
      : request<{ urls: string[]; localhost: string; port: number }>('system/network-info'),
  dashboard: (subjectId?: string) =>
    isOffline()
      ? runOffline((o) => o.dashboard(subjectId))
      : request<Summary>('dashboard/summary' + query({ subjectId })),

  subjects: {
    list: () => (isOffline() ? runOffline((o) => o.subjects.list()) : request<Subject[]>('subjects')),
    get: (id: string) =>
      isOffline() ? runOffline((o) => o.subjects.get(id)) : request<Subject>('subjects/' + id),
    create: (b: z.input<typeof subjectInput>) =>
      isOffline() ? runOffline((o) => o.subjects.create(b)) : request<Subject>('subjects', b),
    update: (id: string, b: Partial<z.input<typeof subjectInput>>) =>
      isOffline()
        ? runOffline((o) => o.subjects.update(id, b))
        : request<Subject>('subjects/' + id, b, 'PATCH'),
    remove: (id: string) =>
      isOffline()
        ? runOffline((o) => o.subjects.remove(id))
        : request<Ok>('subjects/' + id, undefined, 'DELETE'),
  },

  chapters: {
    list: (id: string) =>
      isOffline() ? runOffline((o) => o.chapters.list(id)) : request<Chapter[]>(chaptersPath(id)),
    get: (id: string) =>
      isOffline() ? runOffline((o) => o.chapters.get(id)) : request<Chapter>('chapters/' + id),
    create: (id: string, b: z.input<typeof chapterInput>) =>
      isOffline() ? runOffline((o) => o.chapters.create(id, b)) : request<Chapter>(chaptersPath(id), b),
    update: (id: string, b: Partial<z.input<typeof chapterInput>>) =>
      isOffline()
        ? runOffline((o) => o.chapters.update(id, b))
        : request<Chapter>('chapters/' + id, b, 'PATCH'),
    remove: (id: string) =>
      isOffline()
        ? runOffline((o) => o.chapters.remove(id))
        : request<Ok>('chapters/' + id, undefined, 'DELETE'),
    reorder: (id: string, chapterIds: string[]) =>
      isOffline()
        ? runOffline((o) => o.chapters.reorder(id, chapterIds))
        : request<Chapter[]>(chaptersPath(id) + '/reorder', { chapterIds }, 'PUT'),
  },

  knowledge: {
    list: (params: KnowledgeFilter = {}) =>
      isOffline()
        ? runOffline((o) => o.knowledge.list(params))
        : request<KnowledgePoint[]>('knowledge' + query(params)),
    get: (id: string) =>
      isOffline() ? runOffline((o) => o.knowledge.get(id)) : request<KnowledgePoint>('knowledge/' + id),
    create: (b: z.input<typeof knowledgeInput> & Scoped) =>
      isOffline() ? runOffline((o) => o.knowledge.create(b)) : request<KnowledgePoint>('knowledge', b),
    update: (id: string, b: Partial<z.input<typeof knowledgeInput>>) =>
      isOffline()
        ? runOffline((o) => o.knowledge.update(id, b))
        : request<KnowledgePoint>('knowledge/' + id, b, 'PATCH'),
    remove: (id: string) =>
      isOffline()
        ? runOffline((o) => o.knowledge.remove(id))
        : request<Ok>('knowledge/' + id, undefined, 'DELETE'),
    review: (id: string, rating: Rating) =>
      isOffline()
        ? runOffline((o) => o.knowledge.review(id, rating))
        : request<KnowledgePoint>('knowledge/' + id + '/review', { rating }),
  },

  questions: {
    list: (params: QuestionFilter = {}) =>
      isOffline()
        ? runOffline((o) => o.questions.list(params))
        : request<Question[]>('questions' + query(params)),
    get: (id: string) =>
      isOffline() ? runOffline((o) => o.questions.get(id)) : request<Question>('questions/' + id),
    create: (b: z.input<typeof questionInput> & Scoped) =>
      isOffline() ? runOffline((o) => o.questions.create(b)) : request<Question>('questions', b),
    update: (id: string, b: Partial<z.input<typeof questionInput>>) =>
      isOffline()
        ? runOffline((o) => o.questions.update(id, b))
        : request<Question>('questions/' + id, b, 'PATCH'),
    remove: (id: string) =>
      isOffline()
        ? runOffline((o) => o.questions.remove(id))
        : request<Ok>('questions/' + id, undefined, 'DELETE'),
    favorite: (id: string, isFavorite: boolean) =>
      isOffline()
        ? runOffline((o) => o.questions.favorite(id, isFavorite))
        : request<Question>('questions/' + id + '/favorite', { isFavorite }),
    wrong: (id: string, inWrongBook: boolean) =>
      isOffline()
        ? runOffline((o) => o.questions.wrong(id, inWrongBook))
        : request<Question>('questions/' + id + '/wrong-book', { inWrongBook }),
  },

  papers: {
    list: (subjectId?: string) =>
      isOffline()
        ? runOffline((o) => o.papers.list(subjectId))
        : request<Paper[]>('papers' + query({ subjectId })),
    get: (id: string) =>
      isOffline() ? runOffline((o) => o.papers.get(id)) : request<Paper>('papers/' + id),
    create: (b: z.input<typeof paperInput> & Scoped) =>
      isOffline() ? runOffline((o) => o.papers.create(b)) : request<Paper>('papers', b),
    update: (id: string, b: Partial<z.input<typeof paperInput>>) =>
      isOffline()
        ? runOffline((o) => o.papers.update(id, b))
        : request<Paper>('papers/' + id, b, 'PATCH'),
    remove: (id: string) =>
      isOffline()
        ? runOffline((o) => o.papers.remove(id))
        : request<Ok>('papers/' + id, undefined, 'DELETE'),
  },

  sessions: {
    list: (subjectId?: string, mode?: Session['mode']) =>
      isOffline()
        ? runOffline((o) => o.sessions.list(subjectId, mode))
        : request<(Session & { knowledgeIds?: string[] })[]>('sessions' + query({ subjectId, mode })),
    create: (body: Start) =>
      isOffline() ? runOffline((o) => o.sessions.create(body)) : request<SessionDetail>('sessions', body),
    get: (id: string) =>
      isOffline() ? runOffline((o) => o.sessions.get(id)) : request<SessionDetail>('sessions/' + id),
    answer: (id: string, b: AnswerInput) =>
      isOffline()
        ? runOffline((o) => o.sessions.answer(id, b))
        : request<SessionDetail>('sessions/' + id + '/answer', b),
    grade: (id: string, b: SubjectiveInput) =>
      isOffline()
        ? runOffline((o) => o.sessions.grade(id, b))
        : request<SessionDetail>('sessions/' + id + '/grade-subjective', b),
    submit: (id: string, assessOnPaper = false) =>
      isOffline()
        ? runOffline((o) => o.sessions.submit(id, assessOnPaper))
        : request<SessionDetail>('sessions/' + id + '/submit', { assessOnPaper }),
  },

  upload: (file: File) =>
    isOffline()
      ? runOffline((o) => o.upload(file))
      : request<{ url: string; filename: string }>('uploads/image', fileBody(file)),
  preview: (body: ImportBody) =>
    isOffline()
      ? runOffline((o) => o.preview(body))
      : request<ImportPreview & { images?: Record<string, string> }>('import/preview', body),
  commit: (body: ImportBody) =>
    isOffline() ? runOffline((o) => o.commit(body)) : request<Imported>('import/commit', body),
  backup: () => (isOffline() ? runOffline((o) => o.backup()) : request<Blob>('backup/export')),
  restore: (file: File) =>
    isOffline() ? runOffline((o) => o.restore(file)) : request<Ok>('backup/restore', fileBody(file)),
}
