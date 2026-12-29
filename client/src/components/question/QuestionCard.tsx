import { useState, type ReactNode } from 'react'
import type { AnswerInput, Assessment, Attempt, SessionDetail } from '@yanti/shared'
import { score, typeNames } from '../common/ui'
import { RichContent } from '../markdown/RichContent'
import '../../styles/questions.css'

export type RootQuestion = SessionDetail['questions'][number]
export type Item = RootQuestion['subQuestions'][number]
export type Draft = NonNullable<Attempt['userAnswer']>
export function choices(q: Item) {
  return q.type === 'judge'
    ? [
        { key: true, content: '正确' },
        { key: false, content: '错误' },
      ]
    : q.options
}
export function selectOption(q: Item, current: Draft | undefined, key: string | boolean) {
  if (q.type !== 'multiple') return key
  const selected = Array.isArray(current) ? current : []
  return selected.includes(String(key)) ? selected.filter((v) => v !== key) : [...selected, String(key)]
}
export function display(answer: Item['answer']) {
  if (typeof answer === 'boolean') return answer ? '正确' : '错误'
  if (Array.isArray(answer) && !answer.some((v) => (typeof v === 'string' ? v.trim() : v.length)))
    return '未作答'
  if (Array.isArray(answer))
    return answer.map((v) => (Array.isArray(v) ? v.join(' 或 ') : v)).join('　/　')
  return answer || '未作答'
}
function AssessmentPanel({
  q,
  attempt,
  onGrade,
  busy,
}: {
  q: Item
  attempt: Attempt
  onGrade: (a: Assessment) => void
  busy?: boolean
}) {
  const [ids, check] = useState(attempt.checkedPoints)
  const points = q.scoringPoints ?? []
  const total = Math.min(
    q.defaultScore,
    points.reduce((n, p) => (ids.includes(p.id) ? n + p.score : n), 0),
  )
  return (
    <div className="stack assessment">
      {points.length > 0 && (
        <>
          <div className="spread">
            <h3>踩分点自评</h3>
            <output>
              {score(total)} / {score(q.defaultScore)} 分
            </output>
          </div>
          {points.map((p) => (
            <label key={p.id}>
              <input
                type="checkbox"
                checked={ids.includes(p.id)}
                onChange={(e) =>
                  check(e.target.checked ? [...ids, p.id] : ids.filter((v) => v !== p.id))
                }
              />
              <RichContent content={p.text} />
              <small>+{score(p.score)} 分</small>
            </label>
          ))}
          <button
            className="primary self-start"
            disabled={busy}
            onClick={() => onGrade({ checkedPoints: ids })}
          >
            确认得分
          </button>
        </>
      )}
      <small>{points.length ? '或直接按掌握度评分' : '按掌握度评分'}</small>
      <div className="row wrap">
        {(
          [
            ['unknown', '不会'],
            ['partial', '部分掌握'],
            ['mastered', '完全掌握'],
          ] as const
        ).map(([selfRating, text]) => (
          <button key={text} className="btn" disabled={busy} onClick={() => onGrade({ selfRating })}>
            {text}
          </button>
        ))}
      </div>
      <form
        className="row wrap"
        onSubmit={(e) => {
          e.preventDefault()
          onGrade({ score: Number(new FormData(e.currentTarget).get('score')) })
        }}
      >
        <label className="flex-1">
          直接填分
          <input
            name="score"
            required
            type="number"
            min={0}
            max={q.defaultScore}
            step="any"
            placeholder={'满分 ' + score(q.defaultScore)}
          />
        </label>
        <button className="btn self-end" disabled={busy}>
          提交分数
        </button>
      </form>
    </div>
  )
}
export type CardProps = {
  question: Item
  attempt?: Attempt
  draft?: Draft
  change: (next: Draft) => void
  answer: (body: AnswerInput) => void
  grade: (a: Assessment) => void
  busy?: boolean
  readOnly?: boolean
  index?: number
  tools?: ReactNode
  active?: boolean
  activate?: () => void
  preview?: boolean
  exam?: boolean
}
export function QuestionCard({
  question: q,
  attempt,
  draft,
  change,
  answer,
  grade,
  busy,
  readOnly,
  index,
  tools,
  active,
  activate,
  preview,
  exam,
}: CardProps) {
  const revealed = !exam && (!!attempt || readOnly || preview)
  const subjective = q.type === 'subjective'
  const value = attempt && !exam ? attempt.userAnswer : draft
  const selected = (key: string | boolean) =>
    Array.isArray(value) ? value.includes(String(key)) : value === key
  const right = (key: string | boolean) =>
    Array.isArray(q.answer) ? q.answer.includes(String(key)) : q.answer === key
  const canSubmit =
    subjective ||
    (Array.isArray(value) ? value.some((v) => v.trim()) : value !== undefined && value !== null)
  const blanks = q.blankCount ?? (Array.isArray(q.answer) ? q.answer.length : 1)
  return (
    <article
      className={'question stack ' + (active ? 'focused' : '')}
      data-item={q.id}
      onFocus={activate}
      onClick={activate}
    >
      <div className="spread wrap">
        <div className="row">
          {index !== undefined && <b>({index + 1})</b>}
          <h3>{typeNames[q.type]}</h3>
          <small>{score(q.defaultScore)} 分</small>
        </div>
        {attempt && !exam && (
          <span className={'tag ' + attempt.result}>
            {{ pending: '待自评', correct: '正确', partial: '部分正确', wrong: '错误' }[attempt.result]}
            {attempt.result !== 'pending' && ' · ' + score(attempt.earnedScore) + ' 分'}
          </span>
        )}
      </div>
      <RichContent content={q.content} />
      {choices(q).length > 0 && (
        <div className="options">
          {choices(q).map(({ key, content }, i) => (
            <button
              key={String(key)}
              className={
                'option ' +
                (revealed && right(key)
                  ? 'correct'
                  : revealed && selected(key)
                    ? 'wrong'
                    : selected(key)
                      ? 'picked'
                      : '')
              }
              aria-pressed={selected(key)}
              disabled={(!!attempt && !exam) || readOnly || busy}
              onClick={() => change(selectOption(q, draft, key))}
            >
              <span>{typeof key === 'boolean' ? 'AB'[i] : key}</span>
              <RichContent content={content} />
            </button>
          ))}
        </div>
      )}
      {q.type === 'fill' && (!readOnly || attempt) && (
        <div className="stack">
          {Array.from({ length: blanks }, (_, i) => (
            <label key={i}>
              第 {i + 1} 空
              <input
                readOnly={(!!attempt && !exam) || readOnly || (exam && busy)}
                value={Array.isArray(value) ? (value[i] ?? '') : ''}
                onChange={(e) => {
                  const next = Array.from({ length: blanks }, (_, j) =>
                    Array.isArray(value) ? (value[j] ?? '') : '',
                  )
                  next[i] = e.target.value
                  change(next)
                }}
              />
            </label>
          ))}
        </div>
      )}
      {subjective && attempt && !readOnly && <h3>我的作答</h3>}
      {subjective && !readOnly && (
        <textarea
          rows={4}
          aria-label="我的作答"
          placeholder={
            exam
              ? '写下你的回答，纸上作答可留空'
              : attempt
                ? '请对照纸上作答自评'
                : '写下你的回答，或直接核对参考答案'
          }
          value={typeof value === 'string' ? value : ''}
          readOnly={(!!attempt && !exam) || readOnly || (exam && busy)}
          onChange={(e) => change(e.target.value)}
        />
      )}
      {subjective && attempt && !exam && !readOnly && !attempt.userAnswer && (
        <small>未输入文字，请核对纸上作答。未作答请选择「不会」。</small>
      )}
      {!readOnly && !attempt && !exam && (
        <button
          className="primary self-start submit-answer"
          disabled={!canSubmit || busy}
          onClick={() => answer({ questionId: q.id, answer: draft ?? '' })}
        >
          {subjective ? '核对答案' : '提交答案'}
        </button>
      )}
      {revealed && (
        <section className="solution stack">
          {readOnly && attempt && (
            <div>
              <h3>我的作答</h3>
              {display(attempt.userAnswer)}
            </div>
          )}
          <div>
            <h3>{subjective ? '参考答案' : '正确答案'}</h3>
            <RichContent content={display(q.answer)} />
          </div>
          {preview && !attempt && <small>仅展开参考答案，未计入作答。</small>}
          {attempt && q.type === 'fill' && !readOnly && (
            <div className="row wrap">
              <small>手动纠偏</small>
              {[true, false].map((override) => (
                <button
                  className="btn"
                  key={String(override)}
                  disabled={busy}
                  onClick={() => answer({ questionId: q.id, override })}
                >
                  判定为{override ? '正确' : '错误'}
                </button>
              ))}
            </div>
          )}
          {subjective && attempt && !readOnly && (
            <AssessmentPanel
              key={attempt.createdAt}
              q={q}
              attempt={attempt}
              onGrade={grade}
              busy={busy}
            />
          )}
          {subjective && attempt && readOnly && (
            <>
              {attempt.selfRating && (
                <p>
                  自评 ·{' '}
                  {{ unknown: '不会', partial: '部分掌握', mastered: '完全掌握' }[attempt.selfRating]}
                </p>
              )}
              {q.scoringPoints?.map((p) => (
                <label key={p.id}>
                  <input type="checkbox" disabled checked={attempt.checkedPoints.includes(p.id)} />
                  <RichContent content={p.text} />
                  <small>{score(p.score)} 分</small>
                </label>
              ))}
            </>
          )}
          {q.explanation && (
            <div>
              <h3>解析</h3>
              <RichContent content={q.explanation} />
            </div>
          )}
        </section>
      )}
      {tools}
    </article>
  )
}

export function ReviewCard({
  question,
  attempt,
  tools,
  index,
}: Pick<CardProps, 'question' | 'attempt' | 'tools' | 'index'>) {
  return (
    <QuestionCard
      question={question}
      attempt={attempt}
      tools={tools}
      index={index}
      readOnly
      change={() => {}}
      answer={() => {}}
      grade={() => {}}
    />
  )
}
