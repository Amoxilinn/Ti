import { useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronRight,
  FileText,
  ListChecks,
  Plus,
  SquarePen,
  NotebookText,
} from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { api, type Summary } from '../api'
import { useCourse } from '../components/layout/Shell'
import { Modal, percent, score, typeNames, useAction, useLoad, useStart } from '../components/common/ui'
import '../styles/dashboard.css'

function Trend({ items }: { items: Summary['trend'] }) {
  const points = items.map((v, i) => ({
    ...v,
    x: items.length === 1 ? 180 : 22 + (316 * i) / (items.length - 1),
    y: 108 - (82 * v.earnedScore) / (v.totalScore || 1),
  }))
  return (
    <section className="card stack trend">
      <div className="spread">
        <h2 className="row">
          <ChartNoAxesCombined />
          模拟考成绩趋势
        </h2>
        <small>最近 10 次</small>
      </div>
      {items.length ? (
        <svg viewBox="0 0 360 142" role="img" aria-label="按时间展示模拟考得分率">
          {[26, 67, 108].map((y) => (
            <path key={y} d={'M0 ' + y + 'H360'} stroke="var(--border)" strokeDasharray="4 4" />
          ))}
          <polyline
            points={points.map((p) => p.x + ',' + p.y).join(' ')}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={2}
          />
          {points.map(({ x, y, ...v }) => (
            <g key={v.id}>
              <title>
                {v.title} · {score(v.earnedScore)} / {score(v.totalScore)}
              </title>
              <circle cx={x} cy={y} r="4" fill="var(--accent)" />
              <text x={x} y={y - 10}>
                {percent(v.earnedScore / (v.totalScore || 1))}
              </text>
              <text x={x} y="132">
                {v.submittedAt?.slice(5, 10).replace('-', '/')}
              </text>
            </g>
          ))}
        </svg>
      ) : (
        <div className="empty-chart">
          <p>完成首次模拟考后，这里将展示得分趋势</p>
          <Link className="link" to="/practice#papers">
            查看模拟卷 <ArrowRight />
          </Link>
        </div>
      )}
    </section>
  )
}

function CourseTrend({ subjectId }: { subjectId: string }) {
  const { data, waiting } = useLoad(() => api.dashboard(subjectId))
  return data ? <Trend items={data.trend} /> : waiting
}

export function DashboardPage() {
  const { subjectId, select, refresh } = useCourse()
  const { data, waiting, reload } = useLoad(() => api.dashboard())
  const [modal, open] = useState<'add' | 'edit'>()
  const { run, busy } = useAction()
  const practice = useStart(),
    navigate = useNavigate()
  if (!data) return waiting
  const subject = data.subjects.find((s) => s.id === subjectId) ?? data.subjects[0]
  const today = data.today
  const due = today.knowledgePoints.filter((k) => k.subjectId === subject?.id)
  const unlearned = today.unlearnedKnowledgePoints.filter((k) => k.subjectId === subject?.id)
  const questions = today.questions.filter((q) => q.subjectId === subject?.id)
  const days = subject?.daysUntilExam
  const priorities = [
    ...due.map((k) => ({ id: k.id, title: k.title, tag: '到期', status: 'fuzzy', question: false })),
    ...questions.map((q) => ({
      id: q.id,
      title: typeNames[q.type] + ' · ' + q.content.split('\n')[0],
      tag: q.inWrongBook || q.subQuestions.some((c) => c.inWrongBook) ? '错题' : '到期',
      status: 'wrong',
      question: true,
    })),
    ...unlearned.map((k) => ({ id: k.id, title: k.title, tag: '未学', status: '', question: false })),
  ]
  const edit = modal === 'edit' ? subject : undefined
  return (
    <div className="dashboard stack">
      <header className="spread">
        <div className="row">
          <h1>学习概览</h1>
          <small>
            {new Date().toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' })}
          </small>
        </div>
        <button className="btn" onClick={() => open('add')}>
          <Plus />
          新建科目
        </button>
      </header>
      {subject ? (
        <>
          <section className="card spread countdown">
            <div className="row">
              <CalendarDays />
              <div>
                <h2>{subject.name}</h2>
                <small>{subject.examDate ? '考试日期 · ' + subject.examDate : '尚未设置考试日期'}</small>
              </div>
              <button className="icon" aria-label="编辑科目" onClick={() => open('edit')}>
                <SquarePen />
              </button>
            </div>
            {days != null ? (
              <div>
                {days === 0 ? (
                  '今天考试'
                ) : (
                  <>
                    {days > 0 ? '距离考试' : '考试已过'} <b>{Math.abs(days)}</b> 天
                  </>
                )}
              </div>
            ) : (
              <button className="link" onClick={() => open('edit')}>
                设置日期
              </button>
            )}
          </section>
          <div className="overview">
            <section className="card stack today">
              <div className="spread wrap">
                <h2>今日推荐复习</h2>
                <button
                  className="primary"
                  disabled={practice.busy || !priorities.length}
                  onClick={() =>
                    practice.start({
                      subjectId: subject.id,
                      mode: 'review',
                      config: { includeUnlearned: true },
                    })
                  }
                >
                  开始今日复习
                  <ArrowRight />
                </button>
              </div>
              <div className="metrics">
                {[
                  ['到期知识点', due.length],
                  ['到期 / 错题', questions.length],
                  ['未学知识点', unlearned.length],
                ].map(([name, value]) => (
                  <div key={name}>
                    <small>{name}</small>
                    <strong>{value}</strong>
                  </div>
                ))}
              </div>
              <div className="spread wrap">
                <h3>优先复习</h3>
                <Link className="link" to={due.length ? '/knowledge?due=1' : '/knowledge'}>
                  {due.length ? '复习到期知识点' : '查看知识点'}
                  <ChevronRight />
                </Link>
              </div>
              <div className="priorities">
                {priorities.slice(0, 5).map((p) => (
                  <button
                    key={p.id}
                    className="entry"
                    onClick={() =>
                      p.question
                        ? practice.start({ subjectId: subject.id, mode: 'review', questionIds: [p.id] })
                        : navigate('/knowledge?id=' + p.id)
                    }
                  >
                    {p.question ? <ListChecks /> : <BookOpen />}
                    <span className="truncate">{p.title}</span>
                    <span className={'tag ' + p.status}>{p.tag}</span>
                    <ChevronRight />
                  </button>
                ))}
                {!priorities.length && <p className="muted">今天没有待复习的内容。</p>}
              </div>
            </section>
            <div className="stack">
              <section className="stack">
                <h2>科目进度</h2>
                {data.subjects.map((s) => (
                  <article key={s.id} className="card stack course">
                    <div className="spread">
                      <h3>{s.name}</h3>
                      <strong className="accent">{percent(s.masteryRate)}</strong>
                    </div>
                    <div>
                      <div className="track">
                        <i style={{ width: percent(s.masteryRate) }} />
                      </div>
                      <small>
                        已掌握 {s.masteredCount} / {s.knowledgeCount} 个知识点
                      </small>
                    </div>
                    <div className="spread muted">
                      <span>题库 {s.questionCount} 题</span>
                      <span>已练 {s.attemptCount} 次</span>
                      <span>正确率 {s.attemptCount ? percent(s.accuracy) : '—'}</span>
                    </div>
                    <div className="spread shortcuts">
                      {(
                        [
                          ['/knowledge', NotebookText, '知识点'],
                          ['/practice', ListChecks, '题库'],
                          ['/practice#papers', FileText, '模拟卷'],
                        ] as const
                      ).map(([url, Icon, label]) => (
                        <Link className="link" key={url} to={url} onClick={() => select(s.id)}>
                          <Icon />
                          {label}
                        </Link>
                      ))}
                    </div>
                  </article>
                ))}
              </section>
              {data.subjects.length === 1 ? (
                <Trend items={data.trend} />
              ) : (
                <CourseTrend key={subject.id} subjectId={subject.id} />
              )}
            </div>
          </div>
        </>
      ) : (
        <section className="card">新建科目后，即可添加章节和知识点。</section>
      )}
      {modal && (
        <Modal title={edit ? '编辑科目' : '新建科目'} close={() => open(undefined)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              const form = new FormData(e.currentTarget)
              const body = {
                name: String(form.get('name')),
                examDate: String(form.get('date')) || null,
                description: String(form.get('description')),
              }
              run(async () => {
                const s = await (edit ? api.subjects.update(edit.id, body) : api.subjects.create(body))
                select(s.id)
                refresh()
                reload()
                open(undefined)
              })
            }}
          >
            <label>
              科目名称
              <input required name="name" autoFocus defaultValue={edit?.name} />
            </label>
            <label>
              考试日期
              <input type="date" name="date" defaultValue={edit?.examDate ?? ''} />
            </label>
            <label>
              描述
              <textarea rows={3} name="description" defaultValue={edit?.description} />
            </label>
            <button className="primary" disabled={busy}>
              保存科目
            </button>
          </form>
        </Modal>
      )}
    </div>
  )
}
