import type { Assessment, Grade, QuestionInput, Settings } from './types.js'
type Gradable = Pick<QuestionInput, 'type' | 'answer'> &
  Partial<Pick<QuestionInput, 'defaultScore' | 'scoringPoints'>>
type Options = Assessment & {
  maxScore?: number
  multipleChoiceScoring?: Settings['multipleChoiceScoring']
  override?: boolean
  corrections?: (boolean | null)[]
}
export function gradeScore(earned: number, maxScore: number): Grade {
  // Scaling a checklist to a new paper weight can leave a tiny rounding gap.
  const earnedScore =
    Math.abs(earned - maxScore) <= maxScore * 1e-12 ? maxScore : Math.max(0, Math.min(earned, maxScore))
  return {
    maxScore,
    earnedScore,
    result: earnedScore >= maxScore ? 'correct' : earnedScore > 0 ? 'partial' : 'wrong',
  }
}
export function aggregateGrades(grades: Grade[]): Grade {
  const grade = gradeScore(
    grades.reduce((s, g) => s + g.earnedScore, 0),
    grades.reduce((s, g) => s + g.maxScore, 0),
  )
  if (grades.some((g) => g.result === 'pending')) grade.result = 'pending'
  return grade
}
const normalize = (s: string) => s.trim().toLowerCase()
export function gradeQuestion(q: Gradable, user: unknown, o: Options = {}): Grade {
  const max = o.maxScore ?? q.defaultScore ?? 2
  const fraction = (f: number) => gradeScore(max * f, max)
  const a = q.answer
  switch (q.type) {
    case 'single':
    case 'judge':
      return fraction(user === a ? 1 : 0)
    case 'multiple': {
      if (!Array.isArray(user) || !user.length || !Array.isArray(a) || user.some((k) => !a.includes(k)))
        return fraction(0)
      return fraction(
        new Set(user).size === new Set(a).size ? 1 : o.multipleChoiceScoring === 'strict' ? 0 : 0.5,
      )
    }
    case 'fill': {
      if (o.override !== undefined) return fraction(+o.override)
      if (!Array.isArray(a) || !a.length) return fraction(0)
      const responses = Array.isArray(user) ? user : [user]
      const correct = a.filter(
        (acceptable, i) =>
          o.corrections?.[i] ??
          (typeof responses[i] === 'string' &&
            [acceptable].flat().some((s) => normalize(s) === normalize(responses[i]))),
      )
      return fraction(correct.length / a.length)
    }
    case 'subjective': {
      if (o.score !== undefined) return gradeScore(o.score, max)
      if (o.selfRating) return fraction({ unknown: 0, partial: 0.5, mastered: 1 }[o.selfRating])
      if (o.checkedPoints)
        return gradeScore(
          (q.scoringPoints ?? []).reduce(
            (s, p, i) => s + (o.checkedPoints!.includes(p.id ?? String(i + 1)) ? p.score : 0),
            0,
          ),
          max,
        )
      return { ...fraction(0), result: 'pending' }
    }
    case 'composite':
      return aggregateGrades(childGrades(user))
  }
}
function childGrades(value: unknown): Grade[] {
  if (
    !Array.isArray(value) ||
    !value.length ||
    value.some((g) => !g || !Number.isFinite(g.earnedScore) || !Number.isFinite(g.maxScore))
  )
    throw new Error('材料题需要各子题判分结果')
  return value
}
