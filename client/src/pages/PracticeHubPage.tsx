import { useEffect, useState } from 'react'
import { useLocation, Link } from 'react-router-dom'
import { ArrowRight, BookOpen, FileText, History, Plus, Shuffle } from 'lucide-react'
import { PaperBuilder } from '../components/question/PaperBuilder'
import { api, toast } from '../api'
import { dateTime, score, typeNames, useLoad, useStart } from '../components/common/ui'
import { useCourse } from '../components/layout/Shell'

function shuffle(ids: string[]) {
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[ids[i], ids[j]] = [ids[j]!, ids[i]!]
  }
  return ids
}
export default function PracticeHubPage() {
  const { subjectId, subjects, select } = useCourse()
  const [builder, build] = useState<'manual' | 'random'>()
  const { data, waiting, reload } = useLoad(() =>
    Promise.all([
      api.chapters.list(subjectId),
      api.questions.list({ subjectId }),
      api.papers.list(subjectId),
      api.sessions.list(subjectId),
    ]),
  )
  const { hash } = useLocation()
  const [filters, set] = useState({
    chapter: '',
    type: '',
    difficulty: '',
    tag: '',
    favorite: false,
    wrong: false,
    random: false,
    limit: '',
  })
  const { start, busy } = useStart()
  useEffect(() => {
    if (data && hash === '#papers') document.getElementById('papers')?.scrollIntoView()
  }, [hash, data])
  if (!data) return waiting
  const [chapters, bank, papers, history] = data
  const { chapter, type, difficulty, tag, favorite, wrong, random, limit } = filters
  const pool = bank.filter(
    (q) =>
      (!chapter || q.chapterId === chapter) &&
      (!type || q.type === type) &&
      (!difficulty || q.difficulty === Number(difficulty)) &&
      (!tag || [q, ...q.subQuestions].some((v) => v.tags.includes(tag))) &&
      (!favorite || [q, ...q.subQuestions].some((v) => v.isFavorite)) &&
      (!wrong || [q, ...q.subQuestions].some((v) => v.inWrongBook)),
  )
  const invalid =
    busy || !pool.length || (!!limit && (!Number.isInteger(Number(limit)) || Number(limit) < 1))
  function begin(recite: boolean) {
    const ids = pool.map((q) => q.id)
    start({
      mode: recite ? 'recite' : wrong ? 'wrong' : 'practice',
      subjectId,
      questionIds: (random ? shuffle(ids) : ids).slice(0, Number(limit) || ids.length),
    })
  }
  return (
    <div className="stack">
      <div className="spread">
        <h1>题库与模拟卷</h1>
        <small>
          {bank.length} 题 · {papers.length} 套卷
        </small>
      </div>
      <section className="card stack">
        <div className="spread">
          <h2>专项练习</h2>
          <strong className="accent">匹配 {pool.length} 题</strong>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
          <label>
            科目
            <select value={subjectId} onChange={(e) => select(e.target.value)}>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            章节
            <select value={chapter} onChange={(e) => set({ ...filters, chapter: e.target.value })}>
              <option value="">全部章节</option>
              {chapters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            题型
            <select value={type} onChange={(e) => set({ ...filters, type: e.target.value })}>
              <option value="">全部题型</option>
              {Object.entries(typeNames).map(([k, name]) => (
                <option key={k} value={k}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            难度
            <select value={difficulty} onChange={(e) => set({ ...filters, difficulty: e.target.value })}>
              <option value="">全部难度</option>
              {['基础', '中等', '难题'].map((v, i) => (
                <option key={v} value={i + 1}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            标签
            <select value={tag} onChange={(e) => set({ ...filters, tag: e.target.value })}>
              <option value="">全部标签</option>
              {[...new Set(bank.flatMap((q) => [q, ...q.subQuestions].flatMap((v) => v.tags)))].map(
                (t) => (
                  <option key={t}>{t}</option>
                ),
              )}
            </select>
          </label>
          <label>
            题量上限
            <input
              type="number"
              min={1}
              placeholder="不限"
              value={limit}
              onChange={(e) => set({ ...filters, limit: e.target.value })}
            />
          </label>
        </div>
        <div className="spread wrap">
          <div className="row gap-4 wrap">
            {(
              [
                ['favorite', '仅收藏'],
                ['wrong', '仅错题'],
                ['random', '乱序'],
              ] as const
            ).map(([k, label]) => (
              <label key={k}>
                <input
                  type="checkbox"
                  checked={filters[k]}
                  onChange={(e) => set({ ...filters, [k]: e.target.checked })}
                />
                {label}
              </label>
            ))}
          </div>
          <div className="row">
            <button className="btn" disabled={invalid} onClick={() => begin(true)}>
              <BookOpen />
              背题速览
            </button>
            <button className="primary" disabled={invalid} onClick={() => begin(false)}>
              {wrong ? '错题重刷' : '专项练习'}
              <ArrowRight />
            </button>
          </div>
        </div>
      </section>
      <section className="card stack scroll-mt-5" id="papers">
        <div className="spread wrap">
          <h2 className="row">
            <FileText />
            模拟卷
          </h2>
          <div className="row gap-4">
            <button onClick={() => build('manual')} className="link">
              <Plus />
              新建模拟卷
            </button>
            <button onClick={() => build('random')} className="link">
              <Shuffle />
              随机组卷
            </button>
          </div>
        </div>
        {builder && (
          <PaperBuilder
            random={builder === 'random'}
            close={() => build(undefined)}
            saved={(p) => {
              build(undefined)
              if (subjectId !== p.subjectId) select(p.subjectId)
              else reload()
              toast('已保存试卷 · ' + p.title)
            }}
          />
        )}
        {papers.map((p) => (
          <div className="entry spread wrap" key={p.id}>
            <div>
              <h3>{p.title}</h3>
              <small>
                {score(p.totalScore)} 分　{p.questions.length} 题　{p.durationMinutes} 分钟
              </small>
            </div>
            <button
              className="btn"
              disabled={busy || !p.questions.length}
              onClick={() => start({ mode: 'exam', paperId: p.id })}
            >
              {p.questions.length ? '开始模拟考' : '试卷无题目'}
            </button>
          </div>
        ))}
        {!papers.length && <small>本科目还没有模拟卷。</small>}
      </section>
      <section className="card stack">
        <h2 className="row">
          <History />
          近期练习与考试
        </h2>
        {history.slice(0, 12).map((s) => (
          <div className="entry spread wrap" key={s.id}>
            <div>
              <div className="row wrap">
                <h3>{s.title}</h3>
                <span className="tag">
                  {{ in_progress: '进行中', grading: '待自评', submitted: '已完成' }[s.status]}
                </span>
              </div>
              <small>
                {dateTime(s.startedAt)}　
                {s.mode !== 'recite' &&
                  (s.status === 'in_progress'
                    ? s.questionIds?.length + ' 题'
                    : score(s.earnedScore) + ' / ' + score(s.totalScore) + ' 分')}{' '}
                {s.submittedAt &&
                  ' · ' + Math.floor(s.durationSeconds / 60) + ' 分 ' + (s.durationSeconds % 60) + ' 秒'}
              </small>
            </div>
            <Link className="link" to={s.mode === 'exam' ? '/exam/' + s.id : '/session/' + s.id}>
              {s.status === 'submitted' ? '查看报告' : s.status === 'grading' ? '继续自评' : '继续'}
              <ArrowRight />
            </Link>
          </div>
        ))}
        {!history.length && <small>暂无记录，练习后可在这里继续或查看报告。</small>}
      </section>
    </div>
  )
}
