import { useState } from 'react'
import type { Paper, Question } from '@yanti/shared'
import { api } from '../../api'
import { Modal, plainPreview, score, typeNames, useAction, useLoad } from '../common/ui'
import { useCourse } from '../layout/Shell'

export function PaperFields({ paper }: { paper?: Paper }) {
  const { settings } = useCourse()
  return (
    <>
      <label>
        试卷名称
        <input required name="title" defaultValue={paper?.title} placeholder="例如 期末模拟卷 B" />
      </label>
      <div className="cols">
        <label>
          时长（分钟）
          <input
            required
            type="number"
            min="1"
            name="duration"
            defaultValue={paper?.durationMinutes ?? 120}
          />
        </label>
        <label>
          多选计分
          <select
            name="rule"
            defaultValue={
              paper
                ? paper.partialMultipleCredit
                  ? 'partial'
                  : 'strict'
                : settings?.multipleChoiceScoring
            }
          >
            <option value="partial">漏选得半分，错选不得分</option>
            <option value="strict">严格全对得分</option>
          </select>
        </label>
      </div>
    </>
  )
}
export function paperValues(form: HTMLFormElement) {
  const data = new FormData(form)
  return {
    title: String(data.get('title')),
    durationMinutes: Number(data.get('duration')),
    partialMultipleCredit: data.get('rule') === 'partial',
  }
}
function shuffle(pool: Question[]) {
  const items = pool.slice()
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[items[i], items[j]] = [items[j]!, items[i]!]
  }
  return items
}
export function PaperBuilder({
  random,
  close,
  saved,
}: {
  random: boolean
  close: () => void
  saved: (p: Paper) => void
}) {
  const { subjects, subjectId } = useCourse()
  const [subject, set] = useState(subjectId)
  const [auto, switchMode] = useState(random)
  const { busy, run } = useAction()
  const { data, waiting } = useLoad(
    async () => ({
      subject,
      bank: await api.questions.list({ subjectId: subject }),
      chapters: await api.chapters.list(subject),
    }),
    subject,
  )
  const [selected, pick] = useState<Record<string, string>>({})
  const [counts, adjust] = useState<Record<string, string>>({})
  const [search, find] = useState('')
  const [chapter, filter] = useState('')
  const bank = data?.subject === subject ? data.bank : []
  const chapters = data?.chapters ?? []
  const groups = new Map<string, Question[]>()
  for (const q of bank) {
    const key = (q.chapterId ?? '') + ':' + q.type
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(q)
  }
  const chosen = Object.keys(selected)
  const size = auto ? Object.values(counts).reduce((sum, n) => sum + Number(n), 0) : chosen.length
  const total = chosen.reduce((sum, id) => sum + Number(selected[id]), 0)
  return (
    <Modal kind="wide" title="新建模拟卷" close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          const values = paperValues(e.currentTarget)
          const questions = auto
            ? [...groups].flatMap(([key, pool]) =>
                shuffle(pool)
                  .slice(0, Number(counts[key] || 0))
                  .map((q) => ({ questionId: q.id })),
              )
            : chosen.map((questionId) => ({ questionId, score: Number(selected[questionId]) }))
          run(async () => saved(await api.papers.create({ ...values, subjectId: subject, questions })))
        }}
      >
        <label>
          科目
          <select
            value={subject}
            onChange={(e) => {
              set(e.target.value)
              pick({})
              adjust({})
              find('')
              filter('')
            }}
          >
            {subjects.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </label>
        <PaperFields />
        <div className="tabs">
          {['手动挑题', '随机组卷'].map((v, i) => (
            <button type="button" key={v} aria-pressed={auto === !!i} onClick={() => switchMode(!!i)}>
              {v}
            </button>
          ))}
        </div>
        {data?.subject !== subject ? (
          waiting
        ) : !bank.length ? (
          <small>暂无题目，请先导入或新建。</small>
        ) : auto ? (
          <div>
            <small>按章节和题型填写抽取数量，每题沿用题库分值。</small>
            {[...groups].map(([key, pool]) => {
              const q = pool[0]!
              return (
                <label key={key} className="spread entry">
                  {chapters.find((c) => c.id === q.chapterId)?.title ?? '未分章'} · {typeNames[q.type]}
                  （共 {pool.length} 题）
                  <input
                    className="number-field"
                    type="number"
                    min={0}
                    max={pool.length}
                    placeholder="0"
                    value={counts[key] ?? ''}
                    onChange={(e) => adjust({ ...counts, [key]: e.target.value })}
                  />
                </label>
              )
            })}
          </div>
        ) : (
          <>
            <div className="cols">
              <select aria-label="筛选章节" value={chapter} onChange={(e) => filter(e.target.value)}>
                <option value="">全部章节</option>
                {chapters.map((c) => (
                  <option value={c.id} key={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
              <input placeholder="搜索题干" value={search} onChange={(e) => find(e.target.value)} />
            </div>
            <div>
              {bank
                .filter(
                  (q) =>
                    (!chapter || q.chapterId === chapter) &&
                    [q, ...q.subQuestions].some((v) => v.content.includes(search)),
                )
                .map((q) => (
                  <div className="entry spread" key={q.id}>
                    <label className="flex-1">
                      <input
                        type="checkbox"
                        checked={q.id in selected}
                        onChange={(e) => {
                          const next = { ...selected }
                          if (e.target.checked) next[q.id] = String(q.defaultScore)
                          else delete next[q.id]
                          pick(next)
                        }}
                      />
                      <span className="line-clamp-2">
                        {typeNames[q.type]} · {plainPreview(q.content)}
                      </span>
                    </label>
                    {q.id in selected ? (
                      <input
                        className="number-field"
                        aria-label="卷面分值"
                        type="number"
                        required
                        min="0.01"
                        step="0.01"
                        value={selected[q.id]}
                        onChange={(e) => pick({ ...selected, [q.id]: e.target.value })}
                      />
                    ) : (
                      <small>{q.defaultScore} 分</small>
                    )}
                  </div>
                ))}
            </div>
          </>
        )}
        <div className="spread sticky-actions">
          <strong>
            {size} 题{!auto && ' · ' + score(total) + ' 分'}
          </strong>
          <button
            className="primary"
            disabled={
              busy || !size || !bank.length || (!auto && chosen.some((id) => !Number(selected[id])))
            }
          >
            保存试卷
          </button>
        </div>
      </form>
    </Modal>
  )
}
