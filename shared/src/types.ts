import type { z } from 'zod'
import type * as schema from './schemas.js'
export type Subject = z.infer<typeof schema.subjectSchema>
export type Chapter = z.infer<typeof schema.chapterSchema>
export type KnowledgePoint = z.infer<typeof schema.knowledgeSchema>
export type Question = z.infer<typeof schema.questionSchema>
export type QuestionInput = z.infer<typeof schema.questionInput>
export type QuestionType = Question['type']
export type SubQuestion = Question['subQuestions'][number]
export type Paper = z.infer<typeof schema.paperSchema>
export type Session = z.infer<typeof schema.sessionSchema>
export type Attempt = z.infer<typeof schema.attemptSchema>
export type Assessment = z.infer<typeof schema.assessmentSchema>
export type Settings = z.infer<typeof schema.settingsSchema>
export type Rating = z.infer<typeof schema.ratingSchema>
export type ImportPreview = z.infer<typeof schema.previewSchema>
export type ImportIssue = z.infer<typeof schema.issueSchema>
export type ImportQuestion = z.infer<typeof schema.importQuestion>
export type Grade = Pick<Attempt, 'earnedScore' | 'maxScore' | 'result'>
export type SessionDetail = z.infer<typeof schema.sessionDetailSchema>
export type AnswerInput = z.infer<typeof schema.answerInput>
export type SubjectiveInput = z.infer<typeof schema.subjectiveInput>
export type ExamReport = z.infer<typeof schema.reportSchema>
export type Weakness = z.infer<typeof schema.weaknessSchema>
