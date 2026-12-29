import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { Question, SubQuestion } from '@yanti/shared'
import { api, toast } from '../api'
import { dateTime, typeNames, useAction, useLoad, useStart } from '../components/common/ui'
import { useCourse } from '../components/layout/Shell'
import { BankFilters, emptyFilter, matches } from '../components/question/BankFilters'
import { ReviewCard } from '../components/question/QuestionCard'
import { save } from '../components/question/QuestionTools'
import { RichContent } from '../components/markdown/RichContent'
import { MarkdownEditor } from '../components/markdown/MarkdownEditor'

type Entry = Question | SubQuestion
function Note({ item, refresh }: { item: Entry; refresh: () => void }) {
  const [value, set] = useState(item.personalNote)
  const { busy, run } = useAction()
  return (
    <div className="stack">
      <MarkdownEditor label="个人错题笔记" rows={3} value={value} onChange={set} />
      <button
        className="btn self-end"
        disabled={busy || item.personalNote === value}
        onClick={() =>
          run(async () => {
            await save(item, { personalNote: value })
            refresh()
            toast('笔记已保存')
          })
        }
      >
        保存笔记
      </button>
    </div>
  )
}
export default function WrongBookPage() {
  const { subjectId } = useCourse()
  return subjectId ? (
    <Book key={subjectId} subjectId={subjectId} />
  ) : (
    <Link className="link" to="/import">
      先导入题库
    </Link>
  )
}
function Book({ subjectId }: { subjectId: string }) {
  const { settings } = useCourse()
  const { data, waiting, reload } = useLoad(() =>
    Promise.all([
      api.questions.list({ subjectId }),
      api.knowledge.list({ subjectId }),
      api.chapters.list(subjectId),
    ]),
  )
  const [favorite, toggle] = useState(false)
  const [filter, set] = useState(emptyFilter)
  const [sort, order] = useState('errors')
  const [expanded, expand] = useState<string[]>([])
  const { busy, run } = useAction()
  const session = useStart()
  if (!data) return waiting
  const [bank, points, chapters] = data
  const threshold = settings?.wrongBookAutoRemoveStreak ?? 2
  const tabs = ['inWrongBook', 'isFavorite'] as const
  const flag = tabs[+favorite]!
  const entries = bank
    .flatMap((root) => {
      const active = [root, ...root.subQuestions].filter((q) => q[flag])
      if (!active.length) return []
      const primary =
        active.find((q) => matches(q, filter, root)) ?? (matches(root, filter) ? active[0] : undefined)
      return primary ? [{ root, primary, active }] : []
    })
    .sort(({ primary: a }, { primary: b }) => {
      const diff =
        sort === 'errors'
          ? b.wrongCount - a.wrongCount
          : sort === 'streak'
            ? b.consecutiveCorrect - a.consecutiveCorrect
            : 0
      return diff || b.updatedAt.localeCompare(a.updatedAt)
    })
  function remove(q: Entry, all = false) {
    return (
      <button
        className="link"
        disabled={busy}
        onClick={() =>
          run(async () => {
            if (favorite) await api.questions.favorite(q.id, false)
            else await api.questions.wrong(q.id, false)
            reload()
          })
        }
      >
        {favorite ? '取消收藏' : all ? '整题移出错题本' : '移出错题本'}
      </button>
    )
  }
  function stats(q: Entry) {
    return (
      <>
        <span className="tag">{typeNames[q.type]}</span>
        <small>错误 {q.wrongCount} 次</small>
        {q.inWrongBook && (
          <span className="tag important">
            连对 {q.consecutiveCorrect}/{threshold}
          </span>
        )}
        {q.source && <small>{q.source}</small>}
      </>
    )
  }
  return (
    <div className="stack max-w-5xl">
      <header className="spread wrap">
        <h1>错题与收藏</h1>
        <button
          className="primary"
          disabled={!entries.length || session.busy}
          onClick={() =>
            session.start({
              mode: favorite ? 'practice' : 'wrong',
              subjectId,
              questionIds: entries.map((v) => v.root.id),
            })
          }
        >
          {favorite ? '练习当前收藏' : '重刷当前筛选错题'}
        </button>
      </header>
      <div className="card stack">
        <div className="tabs">
          {tabs.map((key, i) => (
            <button key={key} aria-pressed={flag === key} onClick={() => toggle(!!i)}>
              {i ? '收藏夹' : '错题本'}{' '}
              {bank.filter((q) => [q, ...q.subQuestions].some((v) => v[key])).length}
            </button>
          ))}
        </div>
        <BankFilters chapters={chapters} value={filter} set={set} />
      </div>
      <div className="spread">
        <small>{entries.length} 题 · 材料题合并计数</small>
        <select
          className="w-auto"
          aria-label="排序"
          value={sort}
          onChange={(e) => order(e.target.value)}
        >
          <option value="errors">错误次数降序</option>
          <option value="recent">最近更新</option>
          <option value="streak">距离移出最近</option>
        </select>
      </div>
      {!entries.length && <p className="card muted">当前筛选下暂无{favorite ? '收藏' : '错题'}。</p>}
      {entries.map(({ root, primary, active }) => {
        const material = root.type === 'composite'
        const open = expanded.includes(root.id)
        const linked = new Set([root, ...active].flatMap((q) => q.knowledgeIds))
        return (
          <article className="card stack book-item" key={root.id}>
            <div className="spread wrap">
              <div className="row wrap">
                {material && primary !== root && <span className="tag">材料综合题</span>}
                {stats(primary)}
              </div>
              <small>{dateTime(primary.updatedAt)}</small>
            </div>
            {material && <h3>共享材料</h3>}
            <div className={open ? '' : 'sample-text'}>
              <RichContent content={root.content} />
            </div>
            {material &&
              !open &&
              active
                .filter((q) => q !== root)
                .map((q) => (
                  <div key={q.id} className="line-clamp-2">
                    第 {q.subOrder} 小题 · {q.content}
                  </div>
                ))}
            <div className="row wrap">
              {points
                .filter((k) => linked.has(k.id))
                .map((k) => (
                  <Link key={k.id} className="tag" to={'/knowledge?id=' + k.id}>
                    {k.title}
                  </Link>
                ))}
            </div>
            {open && (
              <>
                {material && root.explanation && <RichContent content={root.explanation} />}
                {material && <Note item={root} refresh={reload} />}
                {(material ? root.subQuestions : [root]).map((q, i) => (
                  <ReviewCard
                    key={q.id}
                    question={q}
                    index={material ? i : undefined}
                    tools={
                      <>
                        {material && (
                          <div className="spread wrap">
                            <div className="row wrap">{stats(q)}</div>
                            {q[flag] && remove(q)}
                          </div>
                        )}
                        <Note item={q} refresh={reload} />
                      </>
                    }
                  />
                ))}
              </>
            )}
            <footer className="spread wrap">
              <button
                onClick={() =>
                  expand(open ? expanded.filter((id) => id !== root.id) : [...expanded, root.id])
                }
                aria-expanded={open}
              >
                {open ? '收起' : '展开答案与笔记'}
              </button>
              {favorite
                ? root.isFavorite
                  ? remove(root)
                  : !open && remove(primary)
                : remove(root, material)}
            </footer>
          </article>
        )
      })}
    </div>
  )
}
