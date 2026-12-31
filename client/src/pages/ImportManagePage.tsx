import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { FileUp, FolderArchive } from 'lucide-react'
import { examPrompt, notesPrompt, type ImportIssue, type ImportQuestion } from '@yanti/shared'
import { api } from '../api'
import { typeNames, useAction, useStart } from '../components/common/ui'
import { CopyButton } from '../components/common/CopyButton'
import { useCourse } from '../components/layout/Shell'
import { RichContent, PreviewImages } from '../components/markdown/RichContent'
import { display } from '../components/question/QuestionCard'
import { Catalog } from '../components/question/Catalog'

type Preview = Awaited<ReturnType<typeof api.preview>>
type Result = Awaited<ReturnType<typeof api.commit>>
type Format = 'json' | 'markdown' | 'auto'
export default function ImportManagePage() {
  const [tab, show] = useState(0)
  return (
    <div className="stack max-w-5xl">
      <h1>导入与内容管理</h1>
      <div className="tabs">
        {['导入内容', 'AI 转换模板', '题库与科目管理'].map((v, i) => (
          <button key={i} aria-pressed={tab === i} onClick={() => show(i)}>
            {v}
          </button>
        ))}
      </div>
      <div hidden={tab !== 0}>
        <ImportPanel />
      </div>
      {tab === 1 && <Templates />}
      {tab === 2 && <Catalog />}
    </div>
  )
}
function Issues({ items, error = false }: { items: ImportIssue[]; error?: boolean }) {
  return items.length ? (
    <ul className={'issues ' + (error ? 'danger' : 'important')}>
      {items.map(({ line, field, message }, i) => (
        <li key={i}>
          {line ? '第 ' + line + ' 行 · ' : ''}
          {field}　{message}
        </li>
      ))}
    </ul>
  ) : null
}
function Sample({ q }: { q: ImportQuestion | ImportQuestion['subQuestions'][number] }) {
  return (
    <div className="entry stack">
      <h3>
        {typeNames[q.type]} · {q.defaultScore} 分
      </h3>
      <RichContent content={q.content} />
      {q.options.map((o) => (
        <div className="row" key={o.key}>
          <b>{o.key}</b>
          <RichContent content={o.content} />
        </div>
      ))}
      {q.type !== 'composite' && <RichContent content={'**答案**　' + display(q.answer)} />}
      {q.explanation && <RichContent content={q.explanation} />}
      {q.subQuestions?.map((item, i) => (
        <Sample key={i} q={item} />
      ))}
    </div>
  )
}
function Stats({ preview: p }: { preview: Preview }) {
  const sample = p.questions.slice(0, 3)
  const material = p.questions.find((q) => q.type === 'composite')
  if (material && !sample.includes(material)) sample.push(material)
  const chapters = new Set(
    [
      ...p.chapters.map((c) => c.title),
      ...p.knowledgePoints.map((k) => k.chapter),
      ...p.questions.flatMap((q) => [q, ...q.subQuestions].map((v) => v.chapter)),
    ].filter(Boolean),
  )
  const paperCount = p.papers?.length ?? (p.paper ? 1 : 0)
  return (
    <>
      <h2>预览与校验</h2>
      <div className="row wrap">
        <strong>{p.subject?.name ?? '使用目标科目'}</strong>
        <span>
          {p.docsCount ?? 1} 份文档
          {p.imageCount ? ` · ${p.imageCount} 张图片` : ''} · {chapters.size} 章 ·{' '}
          {p.knowledgePoints.length} 个知识点 · {p.questions.length} 题 · 材料子题{' '}
          {p.questions.reduce((n, q) => n + q.subQuestions.length, 0)} 道
        </span>
        <span>
          {paperCount > 1
            ? `模拟卷 ${paperCount} 套（${p.papers!.map((item) => item.title).join('、')}）`
            : p.paper
              ? '模拟卷 · ' + p.paper.title
              : '不含模拟卷'}
        </span>
      </div>
      <div className="row wrap">
        {Object.entries(typeNames).map(([type, title]) => (
          <span className="tag" key={type}>
            {title} {p.questions.filter((q) => q.type === type).length}
          </span>
        ))}
      </div>
      <Issues items={p.errors} error />
      <Issues items={p.warnings} />
      {(sample.length > 0 || p.knowledgePoints.length > 0) && (
        <details>
          <summary>展开富文本抽样预览</summary>
          <PreviewImages.Provider value={p.images ?? {}}>
            {p.knowledgePoints.slice(0, 3).map((k, i) => (
              <div key={i} className="entry stack">
                <h3>{k.title}</h3>
                <RichContent content={k.content} clozeMode="recite" />
              </div>
            ))}
            {sample.map((q, i) => (
              <Sample q={q} key={i} />
            ))}
          </PreviewImages.Provider>
        </details>
      )}
    </>
  )
}
function ImportPanel() {
  const { subjects, select, refresh } = useCourse()
  const [target, choose] = useState('')
  const [strategy, policy] = useState<'skip' | 'overwrite'>('skip')
  const [format, detect] = useState<Format>('auto')
  const [content, write] = useState('')
  const [file, pick] = useState<File>()
  const [over, drag] = useState(false)
  const [preview, inspect] = useState<Preview>()
  const [error, fail] = useState('')
  const [result, done] = useState<Result>()
  const picker = useRef<HTMLInputElement>(null)
  const { busy, run } = useAction()
  const session = useStart()
  function reset() {
    inspect(undefined)
    done(undefined)
    fail('')
  }
  function input(upload?: File) {
    if (busy) return
    reset()
    if (upload && !/\.(json|md|zip)$/i.test(upload.name)) {
      fail('仅支持 .json、.md、.zip 文件')
      pick(undefined)
      return
    }
    pick(upload)
  }
  function body() {
    if (file) {
      const data = new FormData()
      data.set('file', file)
      if (target) data.set('subjectId', target)
      data.set('duplicateStrategy', strategy)
      return data
    }
    return {
      subjectId: target || undefined,
      duplicateStrategy: strategy,
      format: format === 'auto' ? undefined : format,
      content,
    }
  }
  const ready = !!file || !!content.trim()
  return (
    <div className="stack">
      <fieldset disabled={busy} className="card stack">
        <div className="cols">
          <label>
            目标科目
            <select
              value={target}
              onChange={(e) => {
                reset()
                choose(e.target.value)
              }}
            >
              <option value="">按文档匹配或创建</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            重复题策略
            <select
              value={strategy}
              onChange={(e) => {
                reset()
                policy(e.target.value as typeof strategy)
              }}
            >
              <option value="skip">跳过重复</option>
              <option value="overwrite">覆盖更新</option>
            </select>
          </label>
        </div>
        <input
          ref={picker}
          type="file"
          accept=".zip,.json,.md"
          hidden
          onChange={(e) => {
            input(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        <div className="stack">
          <div className="spread wrap">
            <h2 className="nowrap">上传 ZIP 资源包（推荐）</h2>
            <small>笔记、题库与图片统一打包上传</small>
          </div>
          <button
            type="button"
            className={'dropzone dropzone-zip ' + (over ? 'over' : '')}
            onClick={() => picker.current?.click()}
            onDragOver={(e) => {
              e.preventDefault()
              drag(true)
            }}
            onDragLeave={() => drag(false)}
            onDrop={(e) => {
              e.preventDefault()
              drag(false)
              input(e.dataTransfer.files[0])
            }}
          >
            <div className="row wrap justify-center">
              {file ? <FileUp /> : <FolderArchive />}
              <strong>
                {file ? file.name + ' · 点击更换' : '拖入或选择 .zip 资源包（也兼容单个 .md / .json）'}
              </strong>
            </div>
            <small>
              支持一个 ZIP 内放多份 .md / .json 与任意图片文件夹（images/、assets/、Typora / Obsidian
              导出目录），自动匹配路径并跳过 macOS 系统隐藏文件
            </small>
          </button>
        </div>
        {!file && (
          <div className="stack paste-section">
            <div className="spread">
              <h2 className="nowrap">粘贴文本</h2>
              <select
                className="select-inline"
                aria-label="文本格式"
                value={format}
                onChange={(e) => {
                  reset()
                  detect(e.target.value as Format)
                }}
              >
                <option value="auto">自动检测</option>
                <option value="json">JSON</option>
                <option value="markdown">Markdown</option>
              </select>
            </div>
            <textarea
              rows={8}
              spellCheck={false}
              aria-label="导入文本"
              placeholder="无图内容也可直接在此粘贴 JSON 或 Markdown，保留原始换行。"
              value={content}
              onChange={(e) => {
                reset()
                write(e.target.value)
              }}
            />
          </div>
        )}
        <div className="spread wrap">
          <small>
            {file ? (
              <button onClick={() => input()}>移除文件，返回粘贴</button>
            ) : (
              '文件上限 32 MiB · 预览不会写入题库'
            )}
          </small>
          <button
            className="primary"
            disabled={!ready}
            onClick={() =>
              run(async () => {
                reset()
                try {
                  inspect(await api.preview(body()))
                } catch (e) {
                  fail((e as Error).message)
                }
              })
            }
          >
            预览校验
          </button>
        </div>
        {busy && <small role="status">正在处理，请稍候…</small>}
        {error && (
          <p role="alert" className="danger">
            {error}
          </p>
        )}
      </fieldset>
      {preview && !result && (
        <section className="card stack">
          <Stats preview={preview} />
          <button
            className="primary self-end"
            disabled={busy || !!preview.errors.length}
            onClick={() =>
              run(async () => {
                try {
                  const r = await api.commit(body())
                  done(r)
                  select(r.subjectId)
                  refresh()
                } catch (e) {
                  inspect(undefined)
                  fail((e as Error).message)
                }
              })
            }
          >
            确认入库
          </button>
        </section>
      )}
      {result && (
        <section className="card stack" role="status">
          <h2>入库完成</h2>
          <p>
            新增章节 {result.addedChapters}　新增知识点 {result.addedKnowledge}
          </p>
          <p>
            题目新增 {result.inserted}　跳过 {result.skipped}　覆盖 {result.overwritten}　生成试卷{' '}
            {result.paperIds?.length ?? (result.paperId ? 1 : 0)}
          </p>
          <div className="row wrap">
            <Link to="/knowledge" className="btn" onClick={() => select(result.subjectId)}>
              查看知识点
            </Link>
            {result.paperId && result.questionIds.length > 0 && (
              <button
                className="primary"
                disabled={session.busy}
                onClick={() => session.start({ mode: 'exam', paperId: result.paperId })}
              >
                立即开考
              </button>
            )}
          </div>
        </section>
      )}
    </div>
  )
}
function Templates() {
  return (
    <div className="stack">
      <ol className="card stack">
        <li>1. 复制对应模板，附上可分享的试卷、复习笔记或 PPT 交给你的 AI 工具转换。</li>
        <li>
          2. 将生成的一个或多个 <code>.md</code> / <code>.json</code> 文档与对应图片文件夹（如{' '}
          <code>images/</code>、<code>assets/</code> 或原笔记图片目录）放在同一目录，统一压缩为{' '}
          <strong>单个 .zip 文件</strong>。
        </li>
        <li>
          3. 回到「导入内容」拖入该 <code>.zip</code> 资源包，预览核对公式、图片与题目无误后一键入库（电脑端与手机离线版同样适用）。
        </li>
      </ol>
      {[
        [examPrompt, '模拟卷 / 试题 → 标准 JSON'],
        [notesPrompt, '复习笔记 / PPT → 带挖空的 Markdown'],
      ].map(([text, title]) => {
        const [intro, example] = text!.split(/格式示例.*?：\n/)
        return (
          <section className="card stack" key={title}>
            <div className="spread wrap">
              <h2>{title}</h2>
              <CopyButton text={text!} label="复制模板" />
            </div>
            <p className="whitespace-pre-wrap">{intro}</p>
            <details>
              <summary>格式示例</summary>
              <pre className="template">{example?.split(/\n原始/)[0]}</pre>
            </details>
          </section>
        )
      })}
    </div>
  )
}
