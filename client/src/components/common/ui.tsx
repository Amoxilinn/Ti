import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { X } from 'lucide-react'
import { api, ApiError, type Start } from '../../api'
import type { QuestionType } from '@yanti/shared'

export const typeNames: Record<QuestionType, string> = {
  single: '单选题',
  multiple: '多选题',
  judge: '判断题',
  fill: '填空题',
  subjective: '主观题',
  composite: '材料综合题',
}
export const masteryNames = { unlearned: '未学', fuzzy: '模糊', mastered: '已掌握' }
export const percent = (n: number) => Math.round(n * 100) + '%'
export const score = (n: number) => Number(n.toFixed(2))
export function plainPreview(md: string) {
  return md
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, (_, alt: string) =>
      alt.trim() ? `[图: ${alt.trim()}]` : '[图]',
    )
    .replace(/\{\{([\s\S]*?)\}\}/g, '$1')
    .replace(/```[\s\S]*?```/g, '[代码]')
    .replace(/[`*_#>-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
export const dateTime = (s: string) =>
  new Date(s).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
export function Toast() {
  const [message, set] = useState('')
  useEffect(() => {
    let timer: number
    function show(e: Event) {
      set((e as CustomEvent<string>).detail)
      window.clearTimeout(timer)
      timer = window.setTimeout(() => set(''), 3100)
    }
    window.addEventListener('notice', show)
    return () => {
      window.removeEventListener('notice', show)
      window.clearTimeout(timer)
    }
  }, [])
  if (!message) return null
  const target = Array.from(document.querySelectorAll('dialog[open]')).at(-1) ?? document.body
  return createPortal(
    <div className="toast" role="status">
      {message}
    </div>,
    target,
  )
}
export function Modal({
  title,
  close,
  children,
  kind = '',
}: {
  title: string
  close: () => void
  children: ReactNode
  kind?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return createPortal(
    <dialog
      aria-label={title}
      ref={ref}
      className={kind}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="modal-body">
        <header className="spread">
          <h2>{title}</h2>
          <button type="button" aria-label="关闭" className="icon" onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>,
    document.body,
  )
}
export function useLoad<T>(load: () => Promise<T>, key = '') {
  const [data, set] = useState<T>()
  const [version, reload] = useState(0)
  const [failed, fail] = useState(false)
  useEffect(() => {
    let live = true
    fail(false)
    load().then(
      (value) => {
        if (live) set(value)
      },
      () => {
        if (live) fail(true)
      },
    )
    return () => {
      live = false
    }
  }, [key, version])
  return {
    data,
    set,
    reload: () => reload((v) => v + 1),
    waiting: failed ? (
      <button onClick={() => reload((v) => v + 1)}>加载失败，点击重试</button>
    ) : (
      <p className="muted">加载中…</p>
    ),
  }
}
export function useAction() {
  const [busy, set] = useState(false)
  const active = useRef(false)
  function run(task: () => Promise<unknown>) {
    if (active.current) return
    active.current = true
    set(true)
    task()
      .catch((e) => {
        if (!(e instanceof ApiError)) console.error(e)
      })
      .finally(() => {
        active.current = false
        set(false)
      })
  }
  return { busy, run }
}
export function useStart() {
  const navigate = useNavigate()
  const { busy, run } = useAction()
  return {
    busy,
    start: (body: Start) =>
      run(async () => {
        const session = await api.sessions.create(body)
        navigate((session.mode === 'exam' ? '/exam/' : '/session/') + session.id)
      }),
  }
}
export function useKeys(handler: (key: string) => boolean) {
  useEffect(() => {
    function listen(e: KeyboardEvent) {
      if (
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.repeat ||
        document.querySelector('dialog[open]') ||
        (e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable=true]'))
      )
        return
      if (handler(e.key)) e.preventDefault()
    }
    window.addEventListener('keydown', listen)
    return () => window.removeEventListener('keydown', listen)
  }, [handler])
}
