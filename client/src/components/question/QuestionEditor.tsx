import { useState } from 'react'
import { ArrowUp, ArrowDown, Trash2, Plus } from 'lucide-react'
import {
  questionInput,
  type QuestionInput,
  type QuestionType,
  type Question,
  type Chapter,
  type KnowledgePoint,
} from '@yanti/shared'
import { api } from '../../api'
import { Modal, typeNames, useAction, score } from '../common/ui'
import { MarkdownEditor } from '../markdown/MarkdownEditor'

type Draft = Omit<QuestionInput, 'subQuestions'> & { subQuestions: Draft[] }
type Catalog = { chapters: Chapter[]; points: KnowledgePoint[] }
function fresh(type: QuestionType = 'single'): Draft {
  const options = ['single', 'multiple'].includes(type)
    ? ['A', 'B'].map((key) => ({ key, content: '' }))
    : []
  const answer = { single: 'A', multiple: [], judge: true, fill: [''], subjective: '', composite: null }[
    type
  ]
  return {
    type,
    options,
    answer,
    content: '',
    defaultScore: 2,
    difficulty: 2,
    source: '',
    personalNote: '',
    explanation: '',
    chapterId: null,
    tags: [],
    isFavorite: false,
    knowledgeIds: [],
    scoringPoints: [],
    subQuestions: type === 'composite' ? [fresh()] : [],
  }
}
function replace<T>(items: T[], index: number, next: T) {
  return items.map((v, i) => (i === index ? next : v))
}
function Fields({
  draft: q,
  change,
  child = false,
  chapters,
  points,
}: { draft: Draft; change: (d: Draft) => void; child?: boolean } & Catalog) {
  function patch(p: Partial<Draft>) {
    change({ ...q, ...p })
  }
  const material = q.type === 'composite'
  const answers = Array.isArray(q.answer) ? q.answer : []
  const subtotal = q.scoringPoints.reduce((sum, p) => sum + p.score, 0)
  function move(i: number, direction: number) {
    const next = q.subQuestions.slice()
    next.splice(i + direction, 0, ...next.splice(i, 1))
    patch({ subQuestions: next })
  }
  return (
    <div className="stack">
      <div className="grid grid-cols-2 gap-3">
        <label>
          题型
          <select
            value={q.type}
            onChange={(e) => {
              const { type, options, answer, scoringPoints, subQuestions } = fresh(
                e.target.value as QuestionType,
              )
              patch({ type, options, answer, scoringPoints, subQuestions })
            }}
          >
            {Object.entries(typeNames)
              .filter(([k]) => !child || k !== 'composite')
              .map(([k, n]) => (
                <option key={k} value={k}>
                  {n}
                </option>
              ))}
          </select>
        </label>
        <label>
          章节
          <select
            value={q.chapterId ?? ''}
            onChange={(e) => patch({ chapterId: e.target.value || null })}
          >
            <option value="">{child ? '沿用材料章节' : '未分章'}</option>
            {chapters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          难度
          <select value={q.difficulty} onChange={(e) => patch({ difficulty: Number(e.target.value) })}>
            {['基础', '中等', '难题'].map((v, i) => (
              <option key={v} value={i + 1}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          分值
          <input
            type="number"
            min="0.01"
            step="any"
            required
            readOnly={material}
            value={
              material
                ? score(q.subQuestions.reduce((n, v) => n + v.defaultScore, 0))
                : q.defaultScore || ''
            }
            onChange={(e) => patch({ defaultScore: Number(e.target.value) })}
          />
        </label>
      </div>
      <MarkdownEditor
        label={material ? '共享材料' : '题干'}
        rows={4}
        value={q.content}
        onChange={(content) => patch({ content })}
      />
      {['single', 'multiple'].includes(q.type) && (
        <div className="stack">
          <small>勾选正确答案，至少保留两个选项。</small>
          {q.options.map((o, i) => (
            <div className="row" key={o.key}>
              <label>
                <input
                  type={q.type === 'single' ? 'radio' : 'checkbox'}
                  checked={q.type === 'single' ? q.answer === o.key : answers.includes(o.key)}
                  onChange={(e) =>
                    patch({
                      answer:
                        q.type === 'single'
                          ? o.key
                          : e.target.checked
                            ? [...answers, o.key]
                            : answers.filter((v) => v !== o.key),
                    })
                  }
                />
                {o.key}
              </label>
              <input
                aria-label={'选项 ' + o.key}
                required
                value={o.content}
                onChange={(e) =>
                  patch({ options: replace(q.options, i, { ...o, content: e.target.value }) })
                }
              />
              <button
                type="button"
                className="icon"
                aria-label={'删除选项 ' + o.key}
                disabled={q.options.length <= 2}
                onClick={() => {
                  const options = q.options.filter((v) => v !== o)
                  patch({
                    options,
                    answer:
                      q.type === 'multiple'
                        ? answers.filter((v) => v !== o.key)
                        : q.answer === o.key
                          ? options[0]!.key
                          : q.answer,
                  })
                }}
              >
                <Trash2 />
              </button>
            </div>
          ))}
          <button
            type="button"
            className="link self-start"
            disabled={q.options.length >= 26}
            onClick={() => {
              const key = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].find(
                (k) => !q.options.some((o) => o.key === k),
              )!
              patch({ options: [...q.options, { key, content: '' }] })
            }}
          >
            添加选项
          </button>
        </div>
      )}
      {q.type === 'judge' && (
        <label>
          正确答案
          <select
            value={String(q.answer)}
            onChange={(e) => patch({ answer: e.target.value === 'true' })}
          >
            <option value="true">正确</option>
            <option value="false">错误</option>
          </select>
        </label>
      )}
      {q.type === 'fill' && (
        <>
          <small>每空一行，同一空可接受的多个答案用 | 分隔。</small>
          {answers.map((a, i) => (
            <div key={i} className="row">
              <input
                required
                aria-label={'第 ' + (i + 1) + ' 空答案'}
                value={Array.isArray(a) ? a.join('|') : a}
                onChange={(e) => patch({ answer: replace(answers, i, e.target.value.split('|')) })}
              />
              <button
                type="button"
                className="icon"
                aria-label="删除此空"
                disabled={answers.length === 1}
                onClick={() => patch({ answer: answers.filter((_, j) => i !== j) })}
              >
                <Trash2 />
              </button>
            </div>
          ))}
          <button
            type="button"
            className="link self-start"
            onClick={() => patch({ answer: [...answers, ''] })}
          >
            添加一空
          </button>
        </>
      )}
      {q.type === 'subjective' && (
        <>
          <MarkdownEditor
            label="参考答案"
            rows={3}
            value={String(q.answer)}
            onChange={(answer) => patch({ answer })}
          />
          <div className="spread">
            <h3>踩分点</h3>
            <small className={subtotal && Math.abs(q.defaultScore - subtotal) > 1e-8 ? 'important' : ''}>
              合计 {score(subtotal)} / {q.defaultScore} 分
            </small>
          </div>
          {q.scoringPoints.map((p, i) => (
            <div className="row" key={p.id ?? i}>
              <input
                placeholder="评分要点"
                aria-label="评分要点"
                required
                value={p.text}
                onChange={(e) =>
                  patch({ scoringPoints: replace(q.scoringPoints, i, { ...p, text: e.target.value }) })
                }
              />
              <input
                type="number"
                className="number-field"
                aria-label="踩分点分值"
                min="0.01"
                step="any"
                required
                value={p.score || ''}
                onChange={(e) =>
                  patch({
                    scoringPoints: replace(q.scoringPoints, i, { ...p, score: Number(e.target.value) }),
                  })
                }
              />
              <button
                type="button"
                className="icon"
                aria-label="删除踩分点"
                onClick={() => patch({ scoringPoints: q.scoringPoints.filter((v) => v !== p) })}
              >
                <Trash2 />
              </button>
            </div>
          ))}
          <button
            type="button"
            className="link self-start"
            onClick={() => {
              let n = 1
              while (q.scoringPoints.some((p) => p.id === String(n))) n++
              patch({ scoringPoints: [...q.scoringPoints, { text: '', score: 1, id: String(n) }] })
            }}
          >
            添加踩分点
          </button>
        </>
      )}
      <MarkdownEditor
        label="解析"
        rows={2}
        value={q.explanation}
        onChange={(explanation) => patch({ explanation })}
      />
      <div className="cols">
        <label>
          来源
          <input value={q.source} onChange={(e) => patch({ source: e.target.value })} />
        </label>
        <label>
          标签（逗号分隔）
          <input
            value={q.tags.join(',')}
            onChange={(e) => patch({ tags: e.target.value.split(/[,，]/) })}
          />
        </label>
      </div>
      <details>
        <summary>关联知识点 · {q.knowledgeIds.length}</summary>
        {!points.length && <small>请先在知识点页新建知识点。</small>}
        {points.map((k) => (
          <label key={k.id}>
            <input
              type="checkbox"
              checked={q.knowledgeIds.includes(k.id)}
              onChange={(e) =>
                patch({
                  knowledgeIds: e.target.checked
                    ? [...q.knowledgeIds, k.id]
                    : q.knowledgeIds.filter((id) => id !== k.id),
                })
              }
            />
            {k.title}
          </label>
        ))}
      </details>
      {material && (
        <>
          {q.subQuestions.map((v, i) => (
            <div key={v.id ?? i} className="entry stack">
              <div className="spread">
                <h2>子题 {i + 1}</h2>
                <div className="row">
                  <button
                    type="button"
                    className="icon"
                    aria-label="上移子题"
                    disabled={i === 0}
                    onClick={() => move(i, -1)}
                  >
                    <ArrowUp />
                  </button>
                  <button
                    type="button"
                    className="icon"
                    aria-label="下移子题"
                    disabled={i === q.subQuestions.length - 1}
                    onClick={() => move(i, 1)}
                  >
                    <ArrowDown />
                  </button>
                  <button
                    type="button"
                    className="icon"
                    aria-label="删除子题"
                    disabled={q.subQuestions.length === 1}
                    onClick={() => patch({ subQuestions: q.subQuestions.filter((_, j) => j !== i) })}
                  >
                    <Trash2 />
                  </button>
                </div>
              </div>
              <Fields
                child
                draft={v}
                points={points}
                chapters={chapters}
                change={(value) => patch({ subQuestions: replace(q.subQuestions, i, value) })}
              />
            </div>
          ))}
          <button
            className="btn"
            type="button"
            onClick={() => patch({ subQuestions: [...q.subQuestions, fresh()] })}
          >
            <Plus />
            添加子题
          </button>
        </>
      )}
    </div>
  )
}
export function QuestionEditor({
  subjectId,
  item,
  close,
  saved,
  ...catalog
}: { subjectId: string; item?: Question; close: () => void; saved: () => void } & Catalog) {
  const [draft, set] = useState<Draft>(() =>
    item
      ? { ...item, subQuestions: item.subQuestions.map((v) => ({ ...v, subQuestions: [] })) }
      : fresh(),
  )
  const [error, fail] = useState('')
  const { busy, run } = useAction()
  function clean(q: Draft): Draft {
    return {
      ...q,
      tags: q.tags.map((t) => t.trim()).filter(Boolean),
      subQuestions: q.subQuestions.map(clean),
    }
  }
  return (
    <Modal kind="wide" title={item ? '编辑题目' : '新建题目'} close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (e.currentTarget.querySelector('textarea[readonly]')) return fail('请等待图片上传完成')
          const result = questionInput.safeParse(clean(draft))
          if (!result.success) {
            const problem = result.error.issues[0]!
            return fail(problem.path.join('.') + ' · ' + problem.message)
          }
          run(async () => {
            if (item) await api.questions.update(item.id, result.data)
            else await api.questions.create({ ...result.data, subjectId })
            saved()
          })
        }}
      >
        <Fields draft={draft} change={set} {...catalog} />
        <div className="sticky-actions stack">
          {error && (
            <p className="danger" role="alert">
              {error}
            </p>
          )}
          <div className="spread">
            <small>正文支持 Ctrl+V 粘贴图片</small>
            <button className="primary shrink-0" disabled={busy}>
              保存题目
            </button>
          </div>
        </div>
      </form>
    </Modal>
  )
}
