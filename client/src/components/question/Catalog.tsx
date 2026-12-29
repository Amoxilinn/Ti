import { useState } from 'react'
import type { Subject, Paper, Question } from '@yanti/shared'
import { api, toast } from '../../api'
import { Modal, plainPreview, score, typeNames, useAction, useLoad } from '../common/ui'
import { useCourse } from '../layout/Shell'
import { BankFilters, emptyFilter, matches } from './BankFilters'
import { QuestionEditor } from './QuestionEditor'
import { PaperFields, paperValues } from './PaperBuilder'

type Dialog =
  | { kind: 'question'; item?: Question }
  | { kind: 'paper'; item: Paper }
  | { kind: 'subject'; item: Subject }
  | { kind: 'delete'; title: string; message: string; remove: () => Promise<unknown> }
export function Catalog() {
  const { subjectId } = useCourse()
  return subjectId ? (
    <Manage subjectId={subjectId} key={subjectId} />
  ) : (
    <p>请先导入科目，或前往概览创建科目。</p>
  )
}
function Manage({ subjectId }: { subjectId: string }) {
  const { subjects, refresh } = useCourse()
  const { data, reload, waiting } = useLoad(() =>
    Promise.all([
      api.chapters.list(subjectId),
      api.knowledge.list({ subjectId }),
      api.questions.list({ subjectId }),
      api.papers.list(subjectId),
    ]),
  )
  const [dialog, open] = useState<Dialog>()
  const [filter, set] = useState(emptyFilter)
  const { busy, run } = useAction()
  const close = () => open(undefined)
  function saved() {
    close()
    refresh()
    reload()
    toast('已更新')
  }
  if (!data) return waiting
  const [chapters, points, bank, papers] = data
  const pool = bank.filter((q) => [q, ...q.subQuestions].some((v) => matches(v, filter, q)))
  function actions(edit: Dialog, title: string, message: string, remove: () => Promise<unknown>) {
    return (
      <div className="row gap-4">
        <button className="link" onClick={() => open(edit)}>
          编辑
        </button>
        <button onClick={() => open({ kind: 'delete', title, message, remove })}>删除</button>
      </div>
    )
  }
  return (
    <div className="stack">
      <section className="card stack">
        <div className="spread">
          <h2>题库 · {pool.length} 题</h2>
          <button className="primary" onClick={() => open({ kind: 'question' })}>
            新建题目
          </button>
        </div>
        <BankFilters chapters={chapters} value={filter} set={set} />
        <div>
          {pool.map((q) => {
            const meta = [
              typeNames[q.type],
              `${score(q.defaultScore)} 分`,
              chapters.find((c) => c.id === q.chapterId)?.title,
              q.subQuestions.length ? `${q.subQuestions.length} 道子题` : '',
            ]
              .filter(Boolean)
              .join(' · ')
            const summary = plainPreview(q.content)
            return (
              <div key={q.id} className="entry spread manage-row">
                <div>
                  <small>{meta}</small>
                  <p className="line-clamp-2">{summary}</p>
                </div>
                {actions(
                  { kind: 'question', item: q },
                  '删除题目？',
                  summary.slice(0, 55) + '… 将从关联试卷移除，同时删除子题、笔记和作答记录。',
                  () => api.questions.remove(q.id),
                )}
              </div>
            )
          })}
          {!pool.length && <small>暂无匹配题目。</small>}
        </div>
      </section>
      <section className="card stack">
        <h2>本科目模拟卷</h2>
        {papers.map((p) => (
          <div key={p.id} className="entry spread manage-row">
            <div>
              <h3>{p.title}</h3>
              <small>
                {p.durationMinutes} 分钟 · {p.questions.length} 题 · {score(p.totalScore)} 分 ·{' '}
                {p.partialMultipleCredit ? '漏选半分' : '严格全对'}
              </small>
            </div>
            {actions(
              { kind: 'paper', item: p },
              '删除试卷？',
              '将删除「' + p.title + '」，题库中的题目会保留。',
              () => api.papers.remove(p.id),
            )}
          </div>
        ))}
        {!papers.length && <small>暂无模拟卷。</small>}
      </section>
      <section className="card stack">
        <h2>科目管理</h2>
        {subjects.map((s) => (
          <div key={s.id} className="entry spread manage-row">
            <div>
              <h3>{s.name}</h3>
              <small>
                {s.examDate ?? '未设考试日期'}　{s.description}
              </small>
            </div>
            {actions(
              { kind: 'subject', item: s },
              '删除科目？',
              '将永久删除「' + s.name + '」及其全部章节、知识点、题目、试卷和作答记录。建议先备份。',
              () => api.subjects.remove(s.id),
            )}
          </div>
        ))}
      </section>
      {dialog?.kind === 'question' && (
        <QuestionEditor
          chapters={chapters}
          points={points}
          item={dialog.item}
          subjectId={subjectId}
          close={close}
          saved={saved}
        />
      )}
      {dialog?.kind === 'delete' && (
        <Modal title={dialog.title} close={close}>
          <div className="stack">
            <p>{dialog.message}</p>
            <div className="spread">
              <button onClick={close}>取消</button>
              <button
                className="btn danger"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await dialog.remove()
                    saved()
                  })
                }
              >
                确认删除
              </button>
            </div>
          </div>
        </Modal>
      )}
      {dialog?.kind === 'paper' && (
        <Modal title="编辑试卷" close={close}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              const values = paperValues(e.currentTarget)
              run(async () => {
                await api.papers.update(dialog.item.id, values)
                saved()
              })
            }}
          >
            <PaperFields paper={dialog.item} />
            <button className="primary" disabled={busy}>
              保存试卷
            </button>
          </form>
        </Modal>
      )}
      {dialog?.kind === 'subject' && (
        <Modal title="编辑科目" close={close}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              const values = new FormData(e.currentTarget)
              run(async () => {
                await api.subjects.update(dialog.item.id, {
                  name: String(values.get('name')),
                  examDate: String(values.get('date')) || null,
                  description: String(values.get('description')),
                })
                saved()
              })
            }}
          >
            <label>
              科目名称
              <input required name="name" defaultValue={dialog.item.name} />
            </label>
            <label>
              考试日期
              <input type="date" name="date" defaultValue={dialog.item.examDate ?? ''} />
            </label>
            <label>
              描述
              <textarea name="description" defaultValue={dialog.item.description} />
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
