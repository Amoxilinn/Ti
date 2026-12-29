import { createRoot } from 'react-dom/client'
import { BookOpen } from 'lucide-react'
import { useEffect, useState } from 'react'
import './styles/base.css'
function App() {
  const [status, setStatus] = useState('正在连接学习服务…')
  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((data) =>
        setStatus(data.passwordRequired ? '服务已连接 · 已开启口令保护' : '学习服务已连接'),
      )
      .catch(() => setStatus('暂时无法连接学习服务'))
  }, [])
  return (
    <main>
      <h1>
        <BookOpen strokeWidth={1.75} />
        硯题
      </h1>
      <p>期末复习与题库系统</p>
      <small role="status">{status}</small>
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
