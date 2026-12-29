import { createRoot } from 'react-dom/client'
import { lazy, Suspense, useEffect } from 'react'
import { BrowserRouter, Routes, Route, Link, Navigate, useParams } from 'react-router-dom'
import { api } from './api'
import { Toast, useAction, useLoad } from './components/common/ui'
import { Brand, Shell, useCourse } from './components/layout/Shell'
import { DashboardPage } from './pages/DashboardPage'
import './styles/base.css'
const KnowledgePage = lazy(() => import('./pages/KnowledgePage'))
const PracticeHubPage = lazy(() => import('./pages/PracticeHubPage'))
const PracticeSessionPage = lazy(() => import('./pages/PracticeSessionPage'))
function Reserved({ title }: { title: string }) {
  return (
    <section className="card stack">
      <h1>{title}</h1>
      <p>此功能将在 Phase 3 开放。</p>
      <Link className="link" to="/practice">
        返回题库
      </Link>
    </section>
  )
}
function CoursePage({ knowledge = false }: { knowledge?: boolean }) {
  const { subjectId } = useCourse()
  if (!subjectId)
    return (
      <Link className="btn" to="/">
        请先在概览中新建科目
      </Link>
    )
  return knowledge ? <KnowledgePage key={subjectId} /> : <PracticeHubPage key={subjectId} />
}
function Session() {
  const { id } = useParams()
  return <PracticeSessionPage key={id} id={id!} />
}
function App() {
  const { data, reload, waiting, set } = useLoad(api.status)
  const { busy, run } = useAction()
  useEffect(() => {
    function lock() {
      set({ passwordRequired: true, authenticated: false })
    }
    window.addEventListener('locked', lock)
    return () => window.removeEventListener('locked', lock)
  }, [set])
  if (!data) return <div className="center-screen">{waiting}</div>
  if (data.passwordRequired && !data.authenticated)
    return (
      <div className="center-screen">
        <form
          className="card stack login"
          onSubmit={(e) => {
            e.preventDefault()
            const password = String(new FormData(e.currentTarget).get('password'))
            run(async () => {
              await api.login(password)
              reload()
            })
          }}
        >
          <Brand />
          <label>
            访问口令
            <input type="password" name="password" required autoFocus autoComplete="current-password" />
          </label>
          <button className="primary" disabled={busy}>
            登录
          </button>
        </form>
      </div>
    )
  return (
    <Suspense fallback={<div className="center-screen">加载中…</div>}>
      <Routes>
        <Route element={<Shell protectedApp={data.passwordRequired} />}>
          <Route index element={<DashboardPage />} />
          <Route path="knowledge" element={<CoursePage knowledge />} />
          <Route path="practice" element={<CoursePage />} />
          <Route path="session/:id" element={<Session />} />
          <Route path="exam/:id?" element={<Reserved title="模拟考试" />} />
          <Route path="wrong" element={<Reserved title="错题本" />} />
          <Route path="import" element={<Reserved title="导入管理" />} />
          <Route path="settings" element={<Reserved title="设置" />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </Suspense>
  )
}
createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <App />
    <Toast />
  </BrowserRouter>,
)
