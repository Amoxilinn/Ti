import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Grid3X3, Keyboard, Star } from 'lucide-react'
import type { KnowledgePoint, Question, SessionDetail } from '@yanti/shared'
import { api, toast } from '../api'
import { Modal, percent, score, typeNames, useAction, useKeys, useLoad } from '../components/common/ui'
import { Recall } from '../components/common/Recall'
import { CompositeQuestionView } from '../components/question/CompositeQuestionView'
import {
  QuestionCard,
  choices,
  selectOption,
  type CardProps,
  type Draft,
  type Item,
  type RootQuestion,
} from '../components/question/QuestionCard'
import { QuestionTools } from '../components/question/QuestionTools'

const leaves = (q: RootQuestion) => (q.type === 'composite' ? q.subQuestions : [q])
function Summary({ session, inspect }: { session: SessionDetail; inspect: () => void }) {
  const { attempts, report } = session
  const correct = attempts.filter((a) => a.result === 'correct').length
  return (
    <div className="card stack max-w-3xl">
      <h1>{session.title} · 已完成</h1>
      {attempts.length > 0 ? (
        <>
          <div className="metrics">
            <div>
              <small>正确率</small>
              <strong>{percent(correct / attempts.length)}</strong>
            </div>
            <div>
              <small>正确 / 已答</small>
              <strong>
                {correct} / {attempts.length}
              </strong>
            </div>
            <div>
              <small>得分</small>
              <strong>
                {score(session.earnedScore)} / {score(session.totalScore)}
              </strong>
            </div>
          </div>
          <small>
            材料子题独立统计 · 用时 {Math.floor(session.durationSeconds / 60)} 分{' '}
            {session.durationSeconds % 60} 秒
          </small>
          <h2>薄弱知识点</h2>
          {report?.weakKnowledgePoints.length ? (
            report.weakKnowledgePoints.map((v) => (
              <Link className="entry spread" to={'/knowledge?id=' + v.id} key={v.id}>
                {v.title}
                <span className="wrong">失分 {score(v.lostScore)}</span>
              </Link>
            ))
          ) : (
            <p className="muted">本次未发现关联知识点失分。</p>
          )}
        </>
      ) : (
        <p>{session.mode === 'recite' ? '背题速览不计分。' : '本次没有计分作答。'}</p>
      )}
      <div className="row wrap">
        <Link to="/practice" className="btn">
          返回题库
        </Link>
        <button className="primary" onClick={inspect}>
          回顾本次内容
        </button>
      </div>
    </div>
  )
}
export default function PracticeSessionPage({ id }: { id: string }) {
  const session = useLoad(async () => {
    const s = await api.sessions.get(id)
    const points = await api.knowledge.list({ subjectId: s.subjectId ?? undefined })
    return { s, points }
  })
  if (!session.data) return session.waiting
  if (session.data.s.mode === 'exam' && session.data.s.status === 'in_progress')
    return (
      <Link className="btn" to={'/exam/' + id}>
        进入模拟考试
      </Link>
    )
  return <Practice initial={session.data.s} knowledge={session.data.points} />
}
function Practice({ initial, knowledge }: { initial: SessionDetail; knowledge: KnowledgePoint[] }) {
  const [session, set] = useState(initial)
  const { id, questions, knowledgePoints: points = [], attempts, status, mode } = session
  const { busy, run } = useAction()
  const [course, updateCourse] = useState(knowledge)
  const reviewed = (k: KnowledgePoint) =>
    course.some((v) => v.id === k.id && v.lastReviewedAt && v.lastReviewedAt >= session.startedAt)
  const graded = status === 'submitted',
    grading = status === 'grading',
    recite = mode === 'recite'
  const [inspect, view] = useState(false)
  const [index, move] = useState(() => {
    const pending = questions.findIndex((q) =>
      leaves(q).some(
        (v) => !initial.attempts.some((a) => a.questionId === v.id && a.result !== 'pending'),
      ),
    )
    const unreviewed = points.findIndex((k) => !reviewed(k))
    if (unreviewed >= 0 && !grading) return unreviewed
    return pending >= 0 ? points.length + pending : 0
  })
  const [focus, activate] = useState('')
  const [drafts, write] = useState<Record<string, Draft>>({})
  const [peek, show] = useState('')
  const [modal, open] = useState<'sheet' | 'finish'>()
  const [help, toggle] = useState(false)
  const total = points.length + questions.length
  const point = points[index]
  const root = questions[index - points.length]
  const catalog = useLoad(
    () => (root ? api.questions.get(root.id) : Promise.resolve(undefined)),
    root?.id,
  )
  const live = catalog.data?.id === root?.id ? catalog.data : undefined
  const current = (q: Item): Question | undefined => {
    if (!live) return
    if (live.id === q.id) return live
    const sub = live.subQuestions.find((s) => s.id === q.id)
    return sub ? { ...sub, subQuestions: [] } : undefined
  }
  const record = (q: Item) => attempts.find((a) => a.questionId === q.id)
  const items = root ? leaves(root) : []
  const active =
    items.find((q) => q.id === focus) ??
    items.find((q) => !record(q) || record(q)?.result === 'pending') ??
    items[0]
  const favoriteItem = root?.type === 'composite' ? root : active
  const attempt = active && record(active)
  const last = index === total - 1
  const editable = !graded && !grading && !recite
  const canAnswer = editable && active && !attempt
  const reviewPoint = course.find((k) => k.id === point?.id)

  function go(next: number) {
    if (next < 0 || next >= total || busy) return
    move(next)
    activate('')
    show('')
    open(undefined)
    window.scrollTo(0, 0)
  }
  function next() {
    if (!last) go(index + 1)
    else if (graded) view(false)
    else if (grading) goPending(session)
    else open('finish')
  }
  function goPending(s: SessionDetail) {
    const pending = s.attempts.find((a) => a.result === 'pending')
    if (!pending) return
    const n = questions.findIndex((q) => leaves(q).some((v) => v.id === pending.questionId))
    move(points.length + n)
    activate(pending.questionId)
    window.scrollTo(0, 0)
    requestAnimationFrame(() =>
      document
        .querySelector('[data-item="' + pending.questionId + '"]')
        ?.scrollIntoView({ block: 'start' }),
    )
  }
  function update(s: SessionDetail) {
    set(s)
    show('')
    open(undefined)
    if (s.status === 'grading') goPending(s)
    if (s.status === 'submitted') window.scrollTo(0, 0)
  }
  function favorite(q: Item | undefined) {
    const item = q && current(q)
    if (item)
      run(async () => {
        await api.questions.favorite(item.id, !item.isFavorite)
        catalog.reload()
      })
  }
  function change(q: Item, draft: Draft) {
    activate(q.id)
    write((d) => ({ ...d, [q.id]: draft }))
  }
  function tools(q: Item) {
    return (
      <QuestionTools
        q={q}
        current={current(q)}
        points={course}
        refresh={catalog.reload}
        favorite={() => favorite(q)}
      />
    )
  }
  function card(q: Item): Omit<CardProps, 'question'> {
    const source = current(q),
      a = record(q)
    return {
      attempt: a,
      draft: drafts[q.id],
      change: (d) => change(q, d),
      busy,
      activate: () => activate(q.id),
      active: q.id === active?.id,
      answer: (b) => run(async () => update(await api.sessions.answer(id, b))),
      grade: (b) => run(async () => update(await api.sessions.grade(id, { questionId: q.id, ...b }))),
      readOnly: graded || recite || (grading && a?.result !== 'pending'),
      preview: peek === q.id && !!source,
      tools: tools(q),
    }
  }
  function visible(q: Item): Item {
    const source = current(q)
    if (!source || graded || mode === 'exam') return q
    return {
      ...q,
      content: source.content,
      options: source.options,
      ...(peek === q.id ? { answer: source.answer, explanation: source.explanation } : {}),
    }
  }
  function advance() {
    if (busy) return
    if (active && canAnswer) {
      const answer = drafts[active.id]
      if (
        active.type !== 'subjective' &&
        (answer === undefined || (Array.isArray(answer) && !answer.some((s) => s.trim())))
      )
        return toast('请先填写答案')
      card(active).answer({ questionId: active.id, answer: answer ?? '' })
    } else if (attempt?.result === 'pending') {
      toast('请先确认踩分点或选择掌握度')
      document.querySelector('.focused .assessment')?.scrollIntoView({ block: 'center' })
    } else if (items.length > 1 && !graded && !recite) {
      const remaining = items.find((q) => !record(q) || record(q)?.result === 'pending')
      if (remaining) {
        activate(remaining.id)
        document.querySelector('[data-item="' + remaining.id + '"]')?.scrollIntoView({ block: 'start' })
      } else next()
    } else next()
  }
  useKeys((key) => {
    if (busy || (graded && !inspect)) return false
    if (key === 'ArrowLeft') go(index - 1)
    else if (key === 'ArrowRight') go(index + 1)
    else if (key === 'Enter') advance()
    else if (key.toLowerCase() === 'f' && root) favorite(favoriteItem)
    else if (active && canAnswer && key === ' ') {
      show(peek === active.id ? '' : active.id)
    } else if (active && canAnswer && /^[1-6]$/.test(key)) {
      const option = choices(active)[Number(key) - 1]
      if (option) change(active, selectOption(active, drafts[active.id], option.key))
    } else return false
    return true
  })
  useEffect(() => {
    if (initial.status === 'grading') goPending(initial)
  }, [initial])
  if (graded && !inspect)
    return (
      <Summary
        session={session}
        inspect={() => {
          move(0)
          view(true)
        }}
      />
    )
  const title = canAnswer
    ? active?.type === 'subjective'
      ? '核对答案'
      : '提交答案'
    : attempt?.result === 'pending'
      ? '去自评'
      : items.length > 1 &&
          !recite &&
          !graded &&
          items.some((v) => !record(v) || record(v)?.result === 'pending')
        ? '下一小题'
        : last
          ? graded
            ? '返回报告'
            : grading
              ? '去自评'
              : '结束'
          : '下一题'
  const sheet = (
    <button className="btn" onClick={() => open('sheet')}>
      <Grid3X3 />
      答题卡
    </button>
  )
  const previous = (
    <button className="btn" disabled={index === 0 || busy} onClick={() => go(index - 1)}>
      <ArrowLeft />
      上一题
    </button>
  )
  const faved = favoriteItem && current(favoriteItem)?.isFavorite
  return (
    <div className="practice stack">
      <header className="spread wrap">
        <div className="row">
          <h2>{session.title}</h2>
          <small className="shrink-0">
            {index + 1} / {total}
          </small>
        </div>
        <div className="row">
          <div className="desktop">{sheet}</div>
          {graded ? (
            <button className="btn" onClick={() => view(false)}>
              返回报告
            </button>
          ) : grading ? (
            <button className="btn" onClick={() => goPending(session)}>
              待自评 {attempts.filter((a) => a.result === 'pending').length}
            </button>
          ) : (
            <button className={'btn ' + (last ? 'mobile' : '')} onClick={() => open('finish')}>
              结束练习
            </button>
          )}
        </div>
      </header>
      {point && (
        <section key={point.id} className="card stack article w-full">
          <Recall
            point={reviewPoint ?? point}
            reciting
            onReview={
              graded || reviewed(point)
                ? undefined
                : (k) => {
                    updateCourse(course.map((v) => (v.id === k.id ? k : v)))
                    next()
                  }
            }
          />
          {reviewed(point) && <small>本次已复习</small>}
        </section>
      )}
      {root &&
        (root.type === 'composite' ? (
          <CompositeQuestionView
            key={root.id}
            question={{ ...visible(root), subQuestions: root.subQuestions.map(visible) }}
            tools={tools(root)}
            card={card}
          />
        ) : (
          <QuestionCard key={root.id} question={visible(root)} {...card(root)} />
        ))}
      <footer className="spread operations">
        {previous}
        <div className="mobile">{sheet}</div>
        {root && (
          <button
            className={'mobile icon ' + (faved ? 'important' : '')}
            aria-label="收藏本题"
            aria-pressed={!!faved}
            onClick={() => favorite(favoriteItem)}
          >
            <Star fill={faved ? 'currentColor' : 'none'} />
          </button>
        )}
        <div className="row">
          <button className="primary mobile" disabled={busy} onClick={advance}>
            {title}
          </button>
          <button className="btn desktop" disabled={busy} onClick={next}>
            {last ? (graded ? '返回报告' : grading ? '继续自评' : '结束练习') : '下一题'}
            <ArrowRight />
          </button>
        </div>
      </footer>
      <div className="desktop help">
        {help && <small>1–6 选择　Enter 提交 / 下一题　Space 展开答案或遮罩　F 收藏　← → 切题</small>}
        <button onClick={() => toggle(!help)}>
          <Keyboard />
          快捷键
        </button>
      </div>
      {modal === 'finish' && (
        <Modal title="结束本次练习？" close={() => open(undefined)}>
          <div className="stack">
            <p>
              {recite
                ? '背题速览不计入练习成绩。'
                : '已作答 ' + attempts.length + ' 道独立题或子题。未答题不会计入成绩和错题本。'}
            </p>
            <button
              className="primary"
              disabled={busy}
              onClick={() => run(async () => update(await api.sessions.submit(id)))}
            >
              确认结束
            </button>
          </div>
        </Modal>
      )}
      {modal === 'sheet' && (
        <Modal title="答题卡" kind="drawer" close={() => open(undefined)}>
          <div className="stack">
            {points.map((k, i) => (
              <button key={k.id} className="spread" onClick={() => go(i)}>
                {i + 1}. {k.title}
                <small>{reviewed(k) ? '已复习' : '待复习'}</small>
              </button>
            ))}
            {questions.map((q, i) => {
              const answers = leaves(q).map(record).filter(Boolean)
              const n = i + points.length
              return (
                <button
                  key={q.id}
                  className={'spread entry ' + (n === index ? 'accent' : '')}
                  onClick={() => go(n)}
                >
                  <span>
                    {n + 1}. {typeNames[q.type]}
                  </span>
                  <small>
                    {recite
                      ? '速览'
                      : answers.some((a) => a?.result === 'pending')
                        ? '待自评'
                        : answers.length + ' / ' + leaves(q).length + ' 已答'}
                  </small>
                </button>
              )
            })}
          </div>
        </Modal>
      )}
    </div>
  )
}
