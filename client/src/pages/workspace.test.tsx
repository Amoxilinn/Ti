// @vitest-environment jsdom
import { beforeEach, afterEach, it, expect, vi } from 'vitest'
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { createApp } from '../../../server/src/app'
import { api } from '../api'
import { Shell } from '../components/layout/Shell'
import MockExamPage from './MockExamPage'
import ImportManagePage from './ImportManagePage'
import WrongBookPage from './WrongBookPage'
import SettingsPage from './SettingsPage'

let app: ReturnType<typeof createApp>
beforeEach(() => {
  app = createApp({ dataDir: ':memory:', password: '', disableSeed: false })
  vi.stubGlobal('fetch', (path: string, init?: RequestInit) => app.request(path, init))
  vi.stubGlobal('scrollTo', vi.fn())
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }))
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
})
afterEach(() => {
  cleanup()
  app.close()
  localStorage.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
function show(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<Shell protectedApp={false} />}>
          <Route path="exam/:id" element={<MockExamPage />} />
          <Route path="wrong" element={<WrongBookPage />} />
          <Route path="settings" element={<SettingsPage protectedApp={false} />} />
          <Route path="import" element={<ImportManagePage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}
async function click(text: string) {
  fireEvent.click(await screen.findByText(text))
}
it('模拟考试在交卷前隐藏答案，自评踩分点并展示薄弱报告和勾选记录', async () => {
  const q = (await api.questions.list({ type: 'subjective' })).find((q) => q.type === 'subjective')!
  const s = await api.sessions.create({ mode: 'exam', subjectId: q.subjectId, questionIds: [q.id] })
  show('/exam/' + s.id)
  fireEvent.change(await screen.findByLabelText('我的作答'), { target: { value: '第一步' } })
  expect(screen.queryByText('参考答案')).toBeNull()
  expect(screen.queryByText(q.scoringPoints[0]!.text)).toBeNull()
  await click('交卷')
  await click('确认交卷')
  expect(await screen.findByText('参考答案')).toBeTruthy()
  expect((screen.getByLabelText('我的作答') as HTMLTextAreaElement).value).toBe('第一步')
  fireEvent.click(screen.getAllByRole('checkbox')[0]!)
  expect(screen.getByRole('status').textContent).toBe('4 / 20 分')
  await click('确认得分')
  expect(await screen.findByText('薄弱知识点')).toBeTruthy()
  expect(screen.getByText('薄弱章节')).toBeTruthy()
  expect(screen.getAllByText('失分 16')).toHaveLength(2)
  expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(1)
  expect((await api.sessions.get(s.id)).status).toBe('submitted')
})
it('到期考试自动交卷一次并允许纸上作答自评', async () => {
  const q = (await api.questions.list({ type: 'subjective' }))[0]!
  const s = await api.sessions.create({
    mode: 'exam',
    subjectId: q.subjectId,
    questionIds: [q.id],
    config: { durationMinutes: 1 },
  })
  app.store.run(
    'UPDATE exam_sessions SET started_at=? WHERE id=?',
    new Date(Date.now() - 61000).toISOString(),
    s.id,
  )
  const submit = vi.spyOn(api.sessions, 'submit')
  show('/exam/' + s.id)
  expect(await screen.findByText(/核对纸上作答/)).toBeTruthy()
  await click('不会')
  expect(await screen.findByText('全卷复盘')).toBeTruthy()
  expect(submit).toHaveBeenCalledTimes(1)
})
it('筛选子题并保留共享材料，移出错题不影响收藏', async () => {
  const [q] = await api.questions.list({ type: 'composite' })
  const item = q!.subQuestions[0]!
  await api.questions.wrong(item.id, true)
  await api.questions.favorite(item.id, true)
  show('/wrong')
  const input = await screen.findByRole('searchbox')
  fireEvent.change(input, { target: { value: '无匹配内容' } })
  expect(screen.getByText(/当前筛选下暂无错题/)).toBeTruthy()
  fireEvent.change(input, { target: { value: item.content.slice(0, 4) } })
  expect(screen.getByText(/企业获得/)).toBeTruthy()
  await click('展开答案与笔记')
  expect(screen.getByText(item.content)).toBeTruthy()
  await click('移出错题本')
  expect(await screen.findByText(/当前筛选下暂无错题/)).toBeTruthy()
  await click('收藏夹 1')
  await click('取消收藏')
  expect(await screen.findByText(/当前筛选下暂无收藏/)).toBeTruthy()
})
it.each([
  [
    'JSON',
    JSON.stringify({
      subject: '测试科目',
      questions: [{ type: 'judge', content: '命题', answer: false }],
    }),
  ],
  ['Markdown', '---\nsubject: 测试科目\nkind: knowledge\n---\n## 核心概念\n{{速度}}和时间'],
])('%s 粘贴先拦截错误，再预览并入库', async (format, content) => {
  show('/import')
  const area = await screen.findByLabelText('导入文本')
  fireEvent.change(area, { target: { value: '{"questions":[' } })
  await click('预览校验')
  const confirm = (await screen.findByText('确认入库')) as HTMLButtonElement
  expect(confirm.disabled).toBe(true)
  expect(screen.getByText(/第 1 行/)).toBeTruthy()
  fireEvent.change(area, { target: { value: content } })
  expect(screen.queryByText('确认入库')).toBeNull()
  await click('预览校验')
  await click('展开富文本抽样预览')
  expect(screen.getByText(format === 'JSON' ? '命题' : '核心概念')).toBeTruthy()
  await click('确认入库')
  expect(await screen.findByText('入库完成')).toBeTruthy()
  expect((await api.subjects.list()).some((s) => s.name === '测试科目')).toBe(true)
})
it('偏好通过 PATCH 持久化，切换网卡后重新生成本地 SVG', async () => {
  vi.spyOn(api, 'network').mockResolvedValue({
    port: 3000,
    localhost: 'http://localhost:3000',
    urls: ['http://10.0.0.3:3000', 'http://10.0.0.4:3000'],
  })
  show('/settings')
  const qr = await screen.findByRole('img', { name: '局域网二维码' })
  const before = qr.querySelector('path')!.getAttribute('d')
  const select = screen.getByLabelText('局域网地址') as HTMLSelectElement
  fireEvent.change(select, { target: { value: select.options[1]!.value } })
  expect(qr.querySelector('path')!.getAttribute('d')).not.toBe(before)
  fireEvent.change(screen.getByLabelText('主题模式'), { target: { value: 'dark' } })
  await waitFor(() => expect(document.documentElement.classList.contains('dark')).toBe(true))
  await waitFor(async () => expect((await api.settings()).theme).toBe('dark'))
})
