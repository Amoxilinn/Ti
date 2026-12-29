import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Flag, Grid3X3, PanelRightClose, PanelRightOpen } from 'lucide-react'
import type { AnswerInput, SessionDetail, Weakness } from '@yanti/shared'
import { api, ApiError } from '../api'
import { Modal, percent, score, useAction, useKeys, useLoad, useStart } from '../components/common/ui'
import { useCourse } from '../components/layout/Shell'
import { RichContent } from '../components/markdown/RichContent'
import { CompositeQuestionView } from '../components/question/CompositeQuestionView'
import {
  QuestionCard,
  ReviewCard,
  type CardProps,
  type Draft,
  type Item,
  type RootQuestion,
} from '../components/question/QuestionCard'
import '../styles/exam.css'

const leaves = (q: RootQuestion): Item[] => (q.type === 'composite' ? q.subQuestions : [q])
function elapsed(seconds: number) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((v) => String(v).padStart(2, '0'))
    .join(':')
}
type Stage = { session: SessionDetail; update: (s: SessionDetail) => void }
export default function MockExamPage() {
  const { id } = useParams()
  return <Exam key={id} id={id!} />
}
function Exam({ id }: { id: string }) {
  const { data, waiting, set } = useLoad(() => api.sessions.get(id))
  if (!data) return waiting
  if (data.mode !== 'exam') return <Link to={'/session/' + id}>返回练习</Link>
  function update(s: SessionDetail) {
    set(s)
    window.scrollTo(0, 0)
  }
  switch (data.status) {
    case 'in_progress':
      return <Taking session={data} update={update} />
    case 'grading':
      return <Grading session={data} update={update} />
    case 'submitted':
      return <Report session={data} />
  }
}

function Taking({ session: s, update }: Stage) {
  const { questions, id } = s
  const [index, move] = useState(0)
  const [modal, open] = useState<'sheet' | 'finish'>()
  const [collapsed, fold] = useState(false)
  const [drafts, write] = useState<Record<string, Draft>>(() =>
    Object.fromEntries(s.attempts.map((a) => [a.questionId, a.userAnswer ?? ''])),
  )
  const [flags, mark] = useState(s.config.flaggedQuestionIds)
  const [saving, status] = useState<'saving' | 'saved' | 'failed'>('saved')
  const [busy, lock] = useState(false)
  // Align the device clock with the server that enforces the deadline.
  const [deadline] = useState(() =>
    s.config.durationMinutes
      ? Date.parse(s.startedAt) +
        s.config.durationMinutes * 60000 +
        (s.serverTime ? Date.now() - Date.parse(s.serverTime) : 0)
      : Infinity,
  )
  const remaining = () => Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
  const [left, tick] = useState(remaining)
  const queue = useRef(new Map<string, AnswerInput>())
  const running = useRef<Promise<void> | null>(null)
  const submitting = useRef(false)
  const retryAt = useRef(0)
  // Serialize writes and coalesce edits made while a previous request is in flight.
  function flush(): Promise<void> {
    if (running.current) return running.current
    async function send() {
      while (queue.current.size) {
        const [key, body] = queue.current.entries().next().value!
        await api.sessions.answer(id, body)
        if (queue.current.get(key) === body) queue.current.delete(key)
      }
    }
    status('saving')
    running.current = send()
      .then(
        () => status('saved'),
        (err) => {
          status('failed')
          throw err
        },
      )
      .finally(() => {
        running.current = null
      })
    return running.current
  }
  function save(body: AnswerInput) {
    queue.current.set(body.questionId + (body.flagged === undefined ? ':answer' : ':flag'), body)
    void flush().catch(() => {})
  }
  async function finish() {
    if (submitting.current) return
    submitting.current = true
    lock(true)
    try {
      if (remaining() > 0) {
        try {
          await flush()
        } catch (err) {
          if (remaining() > 0 && !(err instanceof ApiError && err.status === 409)) throw err
        }
      }
      update(await api.sessions.submit(id, true))
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const current = await api.sessions.get(id).catch(() => null)
        if (current && current.status !== 'in_progress') update(current)
      }
      retryAt.current = Date.now() + 5000
      submitting.current = false
      lock(false)
    }
  }
  useEffect(() => {
    function sync() {
      const n = remaining()
      tick(n)
      if (n === 0 && Date.now() >= retryAt.current) void finish()
    }
    sync()
    const timer = window.setInterval(sync, 500)
    document.addEventListener('visibilitychange', sync)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [deadline])
  useEffect(() => {
    function warn(e: BeforeUnloadEvent) {
      if (queue.current.size) {
        e.preventDefault()
        e.returnValue = true
      }
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])
  const answered = (q: Item) => {
    const v = drafts[q.id]
    if (q.type === 'fill')
      return Array.isArray(v) && v.length === (q.blankCount ?? 1) && v.every((t) => t.trim())
    return Array.isArray(v) ? v.some((t) => t.trim()) : typeof v === 'boolean' || !!v?.trim()
  }
  const pending = questions.filter((q) => !leaves(q).every(answered)).length
  const root = questions[index]!
  function go(i: number) {
    if (i < 0 || i >= questions.length) return
    move(i)
    open(undefined)
    window.scrollTo(0, 0)
  }
  useKeys((key) => {
    if (key === 'ArrowRight') go(index + 1)
    else if (key === 'ArrowLeft') go(index - 1)
    else return false
    return true
  })
  function flag(q: Item) {
    const active = flags.includes(q.id)
    return (
      <button
        className={active ? 'important' : ''}
        aria-pressed={active}
        disabled={busy || !left}
        onClick={() => {
          mark(active ? flags.filter((v) => v !== q.id) : [...flags, q.id])
          save({ questionId: q.id, flagged: !active })
        }}
      >
        <Flag fill={active ? 'currentColor' : 'none'} />
        {active ? '取消标记' : '标记疑难'}
        {q.type === 'composite' ? '整题' : ''}
      </button>
    )
  }
  function card(q: Item): Omit<CardProps, 'question'> {
    return {
      exam: true,
      draft: drafts[q.id],
      change: (answer) => {
        if (busy || !remaining()) return
        write({ ...drafts, [q.id]: answer })
        save({ questionId: q.id, answer })
      },
      answer: () => {},
      grade: () => {},
      busy: busy || !left,
      tools: <div className="row">{flag(q)}</div>,
    }
  }
  const sheet = (
    <div className="stack">
      <div className="answer-grid">
        {questions.map((q, i) => {
          const done = leaves(q).every(answered)
          const marked = [q, ...q.subQuestions].some((v) => flags.includes(v.id))
          return (
            <button
              key={q.id}
              className={done ? 'done' : ''}
              aria-current={index === i ? 'step' : undefined}
              aria-label={
                '第 ' + (i + 1) + ' 题，' + (done ? '已答' : '未答') + (marked ? '，疑难' : '')
              }
              onClick={() => go(i)}
            >
              {i + 1}
              {marked && <Flag />}
            </button>
          )
        })}
      </div>
      <small className="row wrap">
        <i />
        未答
        <i className="done" />
        已答
        <Flag className="important" />
        疑难
      </small>
      <small>描边为当前题。材料题全部子题作答后计为已答。</small>
    </div>
  )
  return (
    <div className="stack exam">
      <header className="spread exam-header">
        <h2 className="truncate">{s.title}</h2>
        <div className="row">
          <time className={left < 600 ? 'important' : ''}>
            {isFinite(left) ? elapsed(left) : '不限时'}
          </time>
          <small>
            已答 {questions.length - pending}/{questions.length}
          </small>
          <button className="primary" disabled={busy} onClick={() => open('finish')}>
            {busy ? '交卷中…' : '交卷'}
          </button>
          <button
            className="desktop icon"
            aria-label={collapsed ? '展开答题卡' : '收起答题卡'}
            onClick={() => fold(!collapsed)}
          >
            {collapsed ? <PanelRightOpen /> : <PanelRightClose />}
          </button>
        </div>
      </header>
      <div className={'exam-body ' + (collapsed ? 'folded' : '')}>
        <div className="stack">
          <div className="spread">
            <strong>第 {index + 1} 题</strong>
            {saving === 'failed' ? (
              <button className="danger" onClick={() => void flush().catch(() => {})}>
                保存失败，点击重试
              </button>
            ) : (
              <small>{saving === 'saving' ? '保存中…' : '已自动保存'}</small>
            )}
          </div>
          {root.type === 'composite' ? (
            <CompositeQuestionView
              key={root.id}
              question={{ ...root, explanation: undefined }}
              tools={flag(root)}
              card={card}
            />
          ) : (
            <QuestionCard key={root.id} question={root} {...card(root)} />
          )}
          <footer className="operations spread">
            <button className="btn" disabled={!index} onClick={() => go(index - 1)}>
              上一题
            </button>
            <button className="btn mobile" onClick={() => open('sheet')}>
              <Grid3X3 />
              答题卡
            </button>
            {index + 1 === questions.length ? (
              <button className="btn" onClick={() => open('finish')}>
                检查交卷
              </button>
            ) : (
              <button className="btn" onClick={() => go(index + 1)}>
                下一题
              </button>
            )}
          </footer>
        </div>
        {!collapsed && (
          <aside className="desktop stack card sheet">
            <h2>答题卡</h2>
            {sheet}
          </aside>
        )}
      </div>
      {modal === 'sheet' && (
        <Modal title="答题卡" kind="drawer" close={() => open(undefined)}>
          {sheet}
        </Modal>
      )}
      {modal === 'finish' && (
        <Modal title="确认交卷？" close={() => open(undefined)}>
          <div className="stack">
            <p>还有 {pending} 题未答或未完成。交卷后不能修改答案，主观题可对照纸上作答自评。</p>
            <button className="primary" disabled={busy} onClick={finish}>
              确认交卷
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}

function Grading({ session: s, update }: Stage) {
  const [cursor, jump] = useState(0)
  const { busy, run } = useAction()
  const pending = s.questions
    .flatMap((root) =>
      leaves(root).map((q) => ({ q, root, a: s.attempts.find((a) => a.questionId === q.id) })),
    )
    .filter((v) => v.a?.result === 'pending')
  const { q, root, a } = pending[cursor % pending.length]!
  return (
    <div className="stack max-w-3xl">
      <small>
        {s.title}　·　剩余 {pending.length} 题
      </small>
      <div className="spread wrap">
        <h1>对照参考答案自评</h1>
        {pending.length > 1 && (
          <button
            className="btn"
            disabled={busy}
            onClick={() => {
              jump((cursor + 1) % pending.length)
              window.scrollTo(0, 0)
            }}
          >
            下一道待评题
          </button>
        )}
      </div>
      {root.type === 'composite' && (
        <details className="card">
          <summary>共享材料</summary>
          <RichContent content={root.content} />
        </details>
      )}
      <QuestionCard
        key={q.id}
        question={q}
        attempt={a}
        change={() => {}}
        answer={() => {}}
        busy={busy}
        grade={(body) =>
          run(async () => {
            const result = await api.sessions.grade(s.id, { questionId: q.id, ...body })
            jump(0)
            update(result)
          })
        }
      />
    </div>
  )
}

function Report({ session: s }: { session: SessionDetail }) {
  const [wrong, filter] = useState(false)
  const { select } = useCourse()
  const { busy, start } = useStart()
  const { data: points } = useLoad(() => api.knowledge.list({ subjectId: s.subjectId ?? undefined }))
  const record = (q: Item) => s.attempts.find((a) => a.questionId === q.id)
  const show = (q: Item) => !wrong || record(q)?.result !== 'correct'
  function link(k: { id: string; title: string }) {
    return (
      <Link
        key={k.id}
        className="link"
        to={'/knowledge?id=' + k.id}
        onClick={() => s.subjectId && select(s.subjectId)}
      >
        {k.title}
      </Link>
    )
  }
  function weaknesses(rows: Weakness[] = [], knowledge = false) {
    return (
      <section className="card stack">
        <h2>薄弱{knowledge ? '知识点' : '章节'}</h2>
        {!rows.length && <small>没有关联失分。</small>}
        {rows.map((v) => {
          const rate = v.earnedScore / v.maxScore
          const questionIds = s.questions
            .filter((q) =>
              leaves(q).some((item) =>
                knowledge
                  ? [...q.knowledgeIds, ...item.knowledgeIds].includes(v.id)
                  : (item.chapterId ?? q.chapterId) === v.id,
              ),
            )
            .map((q) => q.id)
          return (
            <div className="weakness" key={v.id}>
              <div className="spread">
                {knowledge ? link(v) : <strong>{v.title}</strong>}
                <button
                  className="link shrink-0"
                  disabled={busy}
                  onClick={() =>
                    start({
                      mode: 'practice',
                      subjectId: s.subjectId,
                      questionIds,
                      title: v.title + ' · 针对练习',
                    })
                  }
                >
                  针对重刷
                </button>
              </div>
              <div className="spread">
                <small className="important">失分 {score(v.lostScore)}</small>
                <small>得分率 {percent(rate)}</small>
              </div>
              <progress max="1" value={rate} />
            </div>
          )
        })}
      </section>
    )
  }
  return (
    <div className="stack report">
      <header className="spread wrap">
        <h1>{s.title} · 成绩报告</h1>
        <Link className="link" to="/practice#papers">
          返回题库
        </Link>
      </header>
      <section className="card result">
        <div>
          <small>成绩</small>
          <div>
            <b>{score(s.earnedScore)}</b> / {score(s.totalScore)} 分
          </div>
        </div>
        <div>
          <small>得分率</small>
          <strong>{percent(s.earnedScore / s.totalScore)}</strong>
        </div>
        <div>
          <small>用时</small>
          <strong>{elapsed(s.durationSeconds)}</strong>
        </div>
        <div>
          <small>正确题数（含子题）</small>
          <strong>
            {s.attempts.filter((a) => a.result === 'correct').length} / {s.attempts.length}
          </strong>
        </div>
      </section>
      <div className="cols">
        {weaknesses(s.report?.weakChapters)}
        {weaknesses(s.report?.weakKnowledgePoints, true)}
      </div>
      <div className="spread wrap">
        <h2>全卷复盘</h2>
        <div className="tabs">
          {['全部题目', '仅错题与未满分题'].map((text, i) => (
            <button key={text} aria-pressed={wrong === !!i} onClick={() => filter(!!i)}>
              {text}
            </button>
          ))}
        </div>
      </div>
      {!s.questions.some((r) => leaves(r).some(show)) && <small>没有未满分题。</small>}
      {s.questions.map(
        (root, i) =>
          leaves(root).some(show) && (
            <section key={root.id} className="stack">
              <h3>第 {i + 1} 题</h3>
              {root.type === 'composite' && (
                <div className="card stack">
                  <h3>共享材料</h3>
                  <RichContent content={root.content} />
                  {root.explanation && <RichContent content={root.explanation} />}
                </div>
              )}
              {leaves(root).map(
                (q, j) =>
                  show(q) && (
                    <ReviewCard
                      key={q.id}
                      question={q}
                      attempt={record(q)}
                      index={q.parentId ? j : undefined}
                      tools={
                        <div className="row wrap">
                          {points
                            ?.filter((k) => [...root.knowledgeIds, ...q.knowledgeIds].includes(k.id))
                            .map(link)}
                        </div>
                      }
                    />
                  ),
              )}
            </section>
          ),
      )}
    </div>
  )
}
