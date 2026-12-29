import { useState, useEffect } from 'react'
import {
  BookOpen,
  BookOpenText,
  ChevronDown,
  FileInput,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Monitor,
  Moon,
  NotebookPen,
  Settings2,
  Sun,
} from 'lucide-react'
import { NavLink, Link, Outlet, useLocation, useNavigate, useOutletContext } from 'react-router-dom'
import type { Settings, Subject } from '@yanti/shared'
import { api } from '../../api'
import { useLoad, useAction } from '../common/ui'

type Context = {
  subjectId: string
  subjects: Subject[]
  select: (id: string) => void
  refresh: () => void
  settings?: Settings
  saving: boolean
  saveSettings: (patch: Partial<Settings>) => void
}
export const useCourse = () => useOutletContext<Context>()
const navigation = [
  ['/', LayoutDashboard, '概览'],
  ['/knowledge', BookOpenText, '知识点'],
  ['/practice', ListChecks, '题库'],
  ['/wrong', NotebookPen, '错题本'],
  ['/import', FileInput, '导入管理'],
] as const
const themes = [
  ['light', Sun, '浅色'],
  ['dark', Moon, '深色'],
  ['system', Monitor, '跟随系统'],
] as const
export function Brand() {
  return (
    <Link className="brand" to="/">
      <BookOpen strokeWidth={1.75} />
      硯题
    </Link>
  )
}
export function Shell({ protectedApp }: { protectedApp: boolean }) {
  const { data, reload, waiting } = useLoad(api.subjects.list)
  const { data: settings, set: updateSettings } = useLoad(api.settings)
  const [selected, pick] = useState(() => localStorage.getItem('subject') || '')
  const [theme, change] = useState<Settings['theme']>()
  const current = theme ?? settings?.theme ?? localStorage.getItem('theme') ?? 'light'
  const { run, busy } = useAction()
  const { pathname, search } = useLocation(),
    navigate = useNavigate()
  const session = pathname.startsWith('/session/') || pathname.startsWith('/exam/')
  const subjectId = data?.find((s) => s.id === selected)?.id ?? data?.[0]?.id ?? ''
  function select(id: string) {
    pick(id)
    localStorage.setItem('subject', id)
  }
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const sync = () =>
      document.documentElement.classList.toggle(
        'dark',
        current === 'dark' || (current === 'system' && mq.matches),
      )
    sync()
    localStorage.setItem('theme', current)
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [current])
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  function saveSettings(patch: Partial<Settings>) {
    run(async () => {
      const before = theme
      if (patch.theme) change(patch.theme)
      try {
        updateSettings(await api.preferences(patch))
      } catch (e) {
        change(before)
        throw e
      }
    })
  }
  const ThemeIcon = themes.find(([v]) => v === current)?.[1] ?? Sun
  return (
    <div className={'shell ' + (session ? 'session-shell' : '')}>
      <aside className="sidebar">
        <Brand />
        <div className="subject-picker">
          <select
            aria-label="当前科目"
            value={subjectId}
            onChange={(e) => {
              select(e.target.value)
              if (session) navigate('/practice')
              else if (search) navigate(pathname)
            }}
          >
            {!data?.length && <option value="">暂无科目</option>}
            {data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <ChevronDown />
        </div>
        <nav>
          {navigation.map(([to, Icon, title]) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) => (isActive || (session && to === '/practice') ? 'active' : '')}
            >
              <Icon strokeWidth={1.75} />
              {title}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="mobile theme-picker">
            <ThemeIcon />
            <select
              aria-label="主题"
              value={current}
              disabled={busy}
              onChange={(e) => saveSettings({ theme: e.target.value as Settings['theme'] })}
            >
              {themes.map(([key, , title]) => (
                <option key={key} value={key}>
                  {title}
                </option>
              ))}
            </select>
          </div>
          <div className="theme-switch desktop">
            {themes.map(([key, Icon, title]) => (
              <button
                key={key}
                title={title}
                aria-label={title}
                aria-pressed={current === key}
                disabled={busy}
                onClick={() => saveSettings({ theme: key })}
              >
                <Icon />
              </button>
            ))}
          </div>
          <div className="spread">
            <NavLink to="/settings" className="settings" aria-label="设置">
              <Settings2 />
              <span>设置</span>
            </NavLink>
            {protectedApp && (
              <button
                title="退出登录"
                onClick={() =>
                  run(async () => {
                    await api.logout()
                    window.dispatchEvent(new Event('locked'))
                  })
                }
              >
                <LogOut />
              </button>
            )}
          </div>
        </div>
      </aside>
      <main>
        {data ? (
          <Outlet
            context={
              {
                subjectId,
                subjects: data,
                select,
                refresh: reload,
                settings,
                saving: busy,
                saveSettings,
              } satisfies Context
            }
          />
        ) : (
          waiting
        )}
      </main>
    </div>
  )
}
