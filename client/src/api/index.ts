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
  sessionInput,
  subjectInput,
} from '@yanti/shared'

export type Summary = {
  subjects: (Subject & {
    daysUntilExam: number | null
    knowledgeCount: number
    masteredCount: number
    masteryRate: number
    questionCount: number
    attemptCount: number
    correctCount: number
    accuracy: number
  })[]
  today: {
    knowledgePoints: KnowledgePoint[]
    unlearnedKnowledgePoints: KnowledgePoint[]
    questions: Question[]
  }
  trend: Pick<Session, 'id' | 'subjectId' | 'submittedAt' | 'title' | 'totalScore' | 'earnedScore'>[]
}
export type Start = z.input<typeof sessionInput>
type ImportBody =
  | FormData
  | {
      content: string | object
      subjectId?: string
      format?: 'json' | 'markdown' | 'md'
      duplicateStrategy?: 'skip' | 'overwrite'
    }
type Imported = {
  subjectId: string
  inserted: number
  addedChapters: number
  addedKnowledge: number
  skipped: number
  overwritten: number
  questionIds: string[]
  paperId?: string
  warnings: ImportPreview['warnings']
}
type Ok = { ok: boolean }
type Scoped = { subjectId: string }
type QuestionFilter = Partial<
  Pick<
    Question,
    'subjectId' | 'chapterId' | 'type' | 'difficulty' | 'isFavorite' | 'inWrongBook' | 'source'
  > & { knowledgeId: string; tag: string; search: string }
>
type KnowledgeFilter = Partial<
  Pick<KnowledgePoint, 'subjectId' | 'chapterId' | 'mastery'> & { tag: string; search: string }
>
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
async function request<T>(
  path: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
): Promise<T> {
  const form = body instanceof FormData
  try {
    const res = await fetch('/api/' + path, {
      method,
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
function resource<T, B>(name: string) {
  return {
    get: (id: string) => request<T>(name + '/' + id),
    update: (id: string, b: Partial<B>) => request<T>(name + '/' + id, b, 'PATCH'),
    remove: (id: string) => request<Ok>(name + '/' + id, undefined, 'DELETE'),
  }
}
function collection<T, B>(name: string) {
  return { ...resource<T, B>(name), create: (b: B & Scoped) => request<T>(name, b) }
}
const chapters = (id: string) => 'subjects/' + id + '/chapters'
export const api = {
  health: () => request<Ok & { passwordRequired: boolean }>('health'),
  status: () => request<{ passwordRequired: boolean; authenticated: boolean }>('auth/status'),
  login: (password: string) => request<{ authenticated: boolean }>('auth/login', { password }),
  logout: () => request<{ authenticated: boolean }>('auth/logout', {}),
  settings: () => request<Settings>('settings'),
  preferences: (data: Partial<Settings>) => request<Settings>('settings', data, 'PATCH'),
  network: () => request<{ urls: string[]; localhost: string; port: number }>('system/network-info'),
  dashboard: (subjectId?: string) => request<Summary>('dashboard/summary' + query({ subjectId })),
  subjects: {
    ...resource<Subject, z.input<typeof subjectInput>>('subjects'),
    list: () => request<Subject[]>('subjects'),
    create: (b: z.input<typeof subjectInput>) => request<Subject>('subjects', b),
  },
  chapters: {
    ...resource<Chapter, z.input<typeof chapterInput>>('chapters'),
    list: (id: string) => request<Chapter[]>(chapters(id)),
    create: (id: string, b: z.input<typeof chapterInput>) => request<Chapter>(chapters(id), b),
    reorder: (id: string, chapterIds: string[]) =>
      request<Chapter[]>(chapters(id) + '/reorder', { chapterIds }, 'PUT'),
  },
  knowledge: {
    ...collection<KnowledgePoint, z.input<typeof knowledgeInput>>('knowledge'),
    list: (params: KnowledgeFilter = {}) => request<KnowledgePoint[]>('knowledge' + query(params)),
    review: (id: string, rating: Rating) =>
      request<KnowledgePoint>('knowledge/' + id + '/review', { rating }),
  },
  questions: {
    ...collection<Question, z.input<typeof questionInput>>('questions'),
    list: (params: QuestionFilter = {}) => request<Question[]>('questions' + query(params)),
    favorite: (id: string, isFavorite: boolean) =>
      request<Question>('questions/' + id + '/favorite', { isFavorite }),
    wrong: (id: string, inWrongBook: boolean) =>
      request<Question>('questions/' + id + '/wrong-book', { inWrongBook }),
  },
  papers: {
    ...collection<Paper, z.input<typeof paperInput>>('papers'),
    list: (subjectId?: string) => request<Paper[]>('papers' + query({ subjectId })),
  },
  sessions: {
    list: (subjectId?: string, mode?: Session['mode']) =>
      request<(Session & { knowledgeIds?: string[] })[]>('sessions' + query({ subjectId, mode })),
    create: (body: Start) => request<SessionDetail>('sessions', body),
    get: (id: string) => request<SessionDetail>('sessions/' + id),
    answer: (id: string, b: AnswerInput) => request<SessionDetail>('sessions/' + id + '/answer', b),
    grade: (id: string, b: SubjectiveInput) =>
      request<SessionDetail>('sessions/' + id + '/grade-subjective', b),
    submit: (id: string, assessOnPaper = false) =>
      request<SessionDetail>('sessions/' + id + '/submit', { assessOnPaper }),
  },
  upload: (file: File) => request<{ url: string; filename: string }>('uploads/image', fileBody(file)),
  preview: (body: ImportBody) =>
    request<ImportPreview & { images?: Record<string, string> }>('import/preview', body),
  commit: (body: ImportBody) => request<Imported>('import/commit', body),
  backup: () => request<Blob>('backup/export'),
  restore: (file: File) => request<Ok>('backup/restore', fileBody(file)),
}
