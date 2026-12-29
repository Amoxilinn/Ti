import { useEffect, useState, useRef } from 'react'
import type { KnowledgePoint, Question } from '@yanti/shared'
import { BookOpen, NotebookPen, SquarePen, Star } from 'lucide-react'
import { api, toast } from '../../api'
import { Modal, useAction } from '../common/ui'
import { Recall } from '../common/Recall'
import { MarkdownEditor } from '../markdown/MarkdownEditor'
import type { Item } from './QuestionCard'

type Edit = Partial<Pick<Question, 'personalNote' | 'content' | 'explanation' | 'options'>>
// Child writes go through the latest parent, preserving sibling IDs and notes.
let writes = Promise.resolve()
export function save(q: Item, patch: Edit) {
  const task = writes.then(async () => {
    if (!q.parentId) return api.questions.update(q.id, patch)
    const root = await api.questions.get(q.parentId)
    return api.questions.update(root.id, {
      subQuestions: root.subQuestions.map((v) => (v.id === q.id ? { ...v, ...patch } : v)),
    })
  })
  writes = task.then(
    () => {},
    () => {},
  )
  return task
}
function QuickEdit({
  q,
  current,
  close,
  refresh,
}: {
  q: Item
  current: Question
  close: () => void
  refresh: () => void
}) {
  const [content, set] = useState(current.content),
    [explanation, explain] = useState(current.explanation),
    [options, edit] = useState(current.options)
  const { run, busy } = useAction()
  return (
    <Modal kind="wide" title="快捷编辑题目" close={close}>
      <div className="stack">
        <MarkdownEditor
          label={q.type === 'composite' ? '共享材料' : '题干'}
          value={content}
          onChange={set}
          rows={5}
        />
        {options.map((o, i) => (
          <label key={o.key}>
            选项 {o.key}
            <input
              value={o.content}
              onChange={(e) =>
                edit(options.map((v, j) => (j === i ? { ...v, content: e.target.value } : v)))
              }
            />
          </label>
        ))}
        <MarkdownEditor label="解析" value={explanation} onChange={explain} rows={3} />
        <button
          className="primary"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await save(q, { content, options, explanation })
              refresh()
              close()
              toast('已保存到题库，本次判分沿用开练时的答案')
            })
          }
        >
          保存到题库
        </button>
      </div>
    </Modal>
  )
}
function AutoNote({ q, initial }: { q: Item; initial: string }) {
  const [text, set] = useState(initial),
    [saved, update] = useState(initial)
  const [failed, fail] = useState(false)
  const pending = useRef<() => void>(undefined)
  const timer = useRef<number>(undefined)
  function change(value: string) {
    set(value)
    fail(false)
    window.clearTimeout(timer.current)
    pending.current = () => {
      pending.current = undefined
      save(q, { personalNote: value }).then(
        () => update(value),
        () => fail(true),
      )
    }
    timer.current = window.setTimeout(pending.current, 500)
  }
  useEffect(
    () => () => {
      window.clearTimeout(timer.current)
      pending.current?.()
    },
    [],
  )
  return (
    <div>
      <MarkdownEditor value={text} onChange={change} label="个人笔记" rows={3} />
      <small>
        {failed ? (
          <button onClick={() => change(text)}>保存失败，请重试</button>
        ) : text === saved ? (
          '已保存'
        ) : (
          '保存中…'
        )}
      </small>
    </div>
  )
}
export function QuestionTools({
  q,
  points,
  current,
  refresh,
  favorite,
}: {
  q: Item
  points: KnowledgePoint[]
  current?: Question
  refresh: () => void
  favorite: () => void
}) {
  const [note, toggle] = useState<boolean>(),
    [editing, edit] = useState(false),
    [point, open] = useState<KnowledgePoint>()
  const linked = points.filter((k) => q.knowledgeIds.includes(k.id))
  return (
    <div className="q-tools stack">
      {linked.length > 0 && (
        <div className="row wrap">
          {linked.map((k) => (
            <button key={k.id} className="link" onClick={() => open(k)}>
              <BookOpen />
              {k.title}
            </button>
          ))}
        </div>
      )}
      {current && (
        <div className="row wrap gap-4">
          <button className={'favorite ' + (current.isFavorite ? 'important' : '')} onClick={favorite}>
            <Star fill={current.isFavorite ? 'currentColor' : 'none'} />
            {current.isFavorite ? '已收藏' : '收藏'}
          </button>
          <button onClick={() => toggle(!note)}>
            <NotebookPen />
            {current.personalNote ? '查看笔记' : '个人笔记'}
          </button>
          <button onClick={() => edit(true)}>
            <SquarePen />
            编辑
          </button>
        </div>
      )}
      {current && note !== undefined && (
        <div hidden={!note}>
          <AutoNote q={q} initial={current.personalNote} />
        </div>
      )}
      {editing && current && (
        <QuickEdit current={current} q={q} close={() => edit(false)} refresh={refresh} />
      )}
      {point && (
        <Modal kind="drawer" title="关联知识点" close={() => open(undefined)}>
          <div className="stack">
            <Recall point={point} />
          </div>
        </Modal>
      )}
    </div>
  )
}
