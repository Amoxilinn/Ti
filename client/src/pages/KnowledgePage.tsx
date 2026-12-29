import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  ListTree,
  Plus,
  SquarePen,
  Star,
  Trash2,
} from 'lucide-react'
import type { Chapter, KnowledgePoint } from '@yanti/shared'
import { api, toast } from '../api'
import { useCourse } from '../components/layout/Shell'
import {
  masteryNames,
  Modal,
  plainPreview,
  typeNames,
  useAction,
  useLoad,
  useStart,
} from '../components/common/ui'
import { Recall } from '../components/common/Recall'
import { MarkdownEditor } from '../components/markdown/MarkdownEditor'
import { Notes } from '../components/markdown/Notes'

function EditPoint({
  point,
  chapters,
  close,
  saved,
}: {
  point?: KnowledgePoint
  chapters: Chapter[]
  close: () => void
  saved: (point: KnowledgePoint) => void
}) {
  const { subjectId } = useCourse()
  const [content, set] = useState(point?.content ?? ''),
    [level, rate] = useState(point?.importance ?? 2)
  const { busy, run } = useAction()
  return (
    <Modal title={point ? '编辑知识点' : '新建知识点'} kind="wide" close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (!content.trim()) return toast('请填写知识点正文')
          const form = new FormData(e.currentTarget)
          const body = {
            content,
            title: String(form.get('title')),
            chapterId: String(form.get('chapter')) || null,
            importance: level,
            tags: [
              ...new Set(
                String(form.get('tags'))
                  .split(/[,，\s]+/)
                  .filter(Boolean),
              ),
            ],
          }
          run(async () =>
            saved(
              await (point
                ? api.knowledge.update(point.id, body)
                : api.knowledge.create({ ...body, subjectId })),
            ),
          )
        }}
      >
        <label>
          标题
          <input name="title" defaultValue={point?.title} autoFocus required />
        </label>
        <div className="cols">
          <label>
            所属章节
            <select name="chapter" defaultValue={point?.chapterId ?? ''}>
              <option value="">未分章</option>
              {chapters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </label>
          <div>
            <small>重要度</small>
            <div className="row">
              {[1, 2, 3].map((n) => (
                <button
                  key={n}
                  className="icon"
                  type="button"
                  aria-label={n + ' 星'}
                  onClick={() => rate(n)}
                >
                  <Star fill={level >= n ? 'currentColor' : 'none'} />
                </button>
              ))}
              {['', '了解', '重点', '必考'][level]}
            </div>
          </div>
        </div>
        <label>
          标签
          <input name="tags" placeholder="用空格或逗号分隔" defaultValue={point?.tags.join(' ')} />
        </label>
        <MarkdownEditor value={content} onChange={set} />
        <button className="primary" disabled={busy}>
          保存知识点
        </button>
      </form>
    </Modal>
  )
}

function Related({ point }: { point: KnowledgePoint }) {
  const { data, waiting } = useLoad(() => api.questions.list({ knowledgeId: point.id }))
  const { start, busy } = useStart()
  if (!data) return waiting
  const practice = (ids: string[]) =>
    start({
      subjectId: point.subjectId,
      mode: 'practice',
      questionIds: ids,
      title: point.title + ' · 关联练习',
    })
  return (
    <div>
      <div className="spread wrap mb-3">
        <h3>关联题目 · {data.length}</h3>
        {data.length > 0 && (
          <button className="link" disabled={busy} onClick={() => practice(data.map((q) => q.id))}>
            刷这些关联题
            <ChevronRight />
          </button>
        )}
      </div>
      {data.map((q) => (
        <button className="entry row w-full text-left" key={q.id} onClick={() => practice([q.id])}>
          <span className="tag shrink-0">{typeNames[q.type]}</span>
          <span className="truncate">{plainPreview(q.content)}</span>
          <ChevronRight className="ml-auto" />
        </button>
      ))}
    </div>
  )
}
export default function KnowledgePage() {
  const { subjectId } = useCourse()
  const { data, waiting, reload } = useLoad(() =>
    Promise.all([api.chapters.list(subjectId), api.knowledge.list({ subjectId })]),
  )
  const [params, setParams] = useSearchParams()
  const [filters, filter] = useState({ search: '', tag: '', mastery: '', importance: '' })
  const [collapsed, collapse] = useState<string[]>([])
  const [drawer, toggle] = useState(false)
  const [modal, open] = useState<'create' | 'edit' | 'chapter' | 'remove' | 'rename'>()
  const [chapter, choose] = useState<Chapter>()
  const { busy, run } = useAction()
  if (!data) return waiting
  const [chapters, points] = data
  const due = params.has('due')
  const filtered = points.filter(
    (p) =>
      (!due || (p.nextReviewAt && Date.parse(p.nextReviewAt) <= Date.now())) &&
      (!filters.tag || p.tags.includes(filters.tag)) &&
      (!filters.mastery || p.mastery === filters.mastery) &&
      (!filters.importance || p.importance === Number(filters.importance)) &&
      (p.title + p.content).toLowerCase().includes(filters.search.trim().toLowerCase()),
  )
  const point = filtered.find((k) => k.id === params.get('id')) ?? filtered[0]
  const close = () => open(undefined)
  function show(id: string) {
    setParams({ id, ...(due ? { due: '1' } : {}) })
    toggle(false)
    window.scrollTo(0, 0)
  }
  const tree = (
    <div className="stack tree">
      <div className="spread">
        <h3>章节目录</h3>
        <button
          onClick={() => {
            choose(undefined)
            open('chapter')
          }}
        >
          <Plus />
          新建章节
        </button>
      </div>
      <input
        type="search"
        placeholder="搜索标题与正文"
        value={filters.search}
        onChange={(e) => filter({ ...filters, search: e.target.value })}
      />
      <div className="row">
        <select
          aria-label="掌握度"
          value={filters.mastery}
          onChange={(e) => filter({ ...filters, mastery: e.target.value })}
        >
          <option value="">掌握度</option>
          {Object.entries(masteryNames).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select
          aria-label="重要度"
          value={filters.importance}
          onChange={(e) => filter({ ...filters, importance: e.target.value })}
        >
          <option value="">重要度</option>
          {['1 了解', '2 重点', '3 必考'].map((s, i) => (
            <option key={i} value={i + 1}>
              {s}
            </option>
          ))}
        </select>
      </div>
      <select
        aria-label="标签"
        value={filters.tag}
        onChange={(e) => filter({ ...filters, tag: e.target.value })}
      >
        <option value="">全部标签</option>
        {[...new Set(points.flatMap((p) => p.tags))].map((t) => (
          <option key={t}>{t}</option>
        ))}
      </select>
      {due && (
        <button className="link" onClick={() => setParams({})}>
          仅到期 · 查看全部
        </button>
      )}
      {[...chapters, undefined].map((c) => {
        const items = filtered.filter((k) => k.chapterId === (c?.id ?? null))
        if (!c && !items.length) return null
        const key = c?.id ?? '',
          hidden = collapsed.includes(key)
        return (
          <div key={key}>
            <div className="row chapter">
              <button
                aria-expanded={!hidden}
                onClick={() =>
                  collapse(hidden ? collapsed.filter((id) => id !== key) : [...collapsed, key])
                }
              >
                {hidden ? <ChevronRight /> : <ChevronDown />}
                {c?.title ?? '未分章'}
              </button>
              {c && (
                <>
                  <button
                    className="icon"
                    aria-label={'重命名' + c.title}
                    onClick={() => {
                      choose(c)
                      open('rename')
                    }}
                  >
                    <SquarePen />
                  </button>
                  <button
                    className="icon"
                    aria-label={'删除' + c.title}
                    onClick={() => {
                      choose(c)
                      open('remove')
                    }}
                  >
                    <Trash2 />
                  </button>
                </>
              )}
            </div>
            {!hidden &&
              items.map((k) => (
                <button
                  key={k.id}
                  className={'point ' + (point?.id === k.id ? 'active' : '')}
                  onClick={() => show(k.id)}
                >
                  <i className={k.mastery} title={masteryNames[k.mastery]} />
                  {k.title}
                </button>
              ))}
          </div>
        )
      })}
    </div>
  )
  return (
    <div className="stack knowledge">
      <div className="spread">
        <h1>知识点</h1>
        <div className="row">
          <button className="mobile btn" onClick={() => toggle(true)}>
            <ListTree />
            目录
          </button>
          <button className="primary" onClick={() => open('create')}>
            <Plus />
            新建知识点
          </button>
        </div>
      </div>
      <div className="study-layout">
        <section className="card desktop">{tree}</section>
        {drawer && (
          <Modal title="知识点" kind="drawer" close={() => toggle(false)}>
            {tree}
          </Modal>
        )}
        {point ? (
          <article className="card" key={point.id}>
            <div className="stack article">
              <div className="spread">
                <small className="row">
                  <BookOpen />
                  {chapters.find((c) => c.id === point.chapterId)?.title ?? '未分章'}
                </small>
                <button onClick={() => open('edit')}>
                  <SquarePen />
                  编辑
                </button>
              </div>
              <Recall point={point} onReview={reload} />
              <Notes
                initial={point.personalNote}
                save={async (personalNote) => {
                  await api.knowledge.update(point.id, { personalNote })
                  reload()
                }}
              />
              <Related point={point} />
            </div>
          </article>
        ) : (
          <p className="card">{due ? '当前到期知识点已复习完毕。' : '没有符合条件的知识点。'}</p>
        )}
      </div>
      {(modal === 'edit' || modal === 'create') && (
        <EditPoint
          point={modal === 'edit' ? point : undefined}
          chapters={chapters}
          close={close}
          saved={(p) => {
            filter({ search: '', mastery: '', tag: '', importance: '' })
            collapse([])
            setParams({ id: p.id })
            reload()
            close()
            toggle(false)
          }}
        />
      )}
      {(modal === 'chapter' || modal === 'rename' || modal === 'remove') && (
        <Modal
          title={modal === 'chapter' ? '新建章节' : modal === 'remove' ? '删除章节' : '重命名章节'}
          close={close}
        >
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              const title = String(new FormData(e.currentTarget).get('title'))
              run(async () => {
                if (modal === 'remove') await api.chapters.remove(chapter!.id)
                else if (chapter) await api.chapters.update(chapter.id, { title })
                else await api.chapters.create(subjectId, { title, sortOrder: chapters.length })
                reload()
                close()
              })
            }}
          >
            {modal === 'remove' ? (
              <p>删除「{chapter?.title}」后，知识点和题目将保留在未分章中。</p>
            ) : (
              <label>
                章节名称
                <input required name="title" defaultValue={chapter?.title} autoFocus />
              </label>
            )}
            <button className="primary" disabled={busy}>
              {modal === 'remove' ? '确认删除' : '保存章节'}
            </button>
          </form>
        </Modal>
      )}
    </div>
  )
}
