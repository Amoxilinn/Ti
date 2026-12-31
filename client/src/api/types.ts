import type { z } from 'zod'
import type {
  ImportPreview,
  KnowledgePoint,
  Question,
  Session,
  Subject,
  sessionInput,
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

export type ImportBody =
  | FormData
  | {
      content: string | object
      subjectId?: string
      format?: 'json' | 'markdown' | 'md'
      duplicateStrategy?: 'skip' | 'overwrite'
    }

export type Imported = {
  subjectId: string
  inserted: number
  addedChapters: number
  addedKnowledge: number
  skipped: number
  overwritten: number
  questionIds: string[]
  paperId?: string
  paperIds?: string[]
  warnings: ImportPreview['warnings']
}

export type QuestionFilter = Partial<
  Pick<
    Question,
    'subjectId' | 'chapterId' | 'type' | 'difficulty' | 'isFavorite' | 'inWrongBook' | 'source'
  > & { knowledgeId: string; tag: string; search: string }
>

export type KnowledgeFilter = Partial<
  Pick<KnowledgePoint, 'subjectId' | 'chapterId' | 'mastery'> & { tag: string; search: string }
>
