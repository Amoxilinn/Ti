// @vitest-environment jsdom
import { afterEach, describe, it, expect, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { sessionDetailSchema, attemptSchema, type SessionDetail } from '@yanti/shared'
import { RichContent } from './markdown/RichContent'
import { MarkdownEditor } from './markdown/MarkdownEditor'
import { QuestionCard, type Draft, type Item } from './question/QuestionCard'
import { CompositeQuestionView } from './question/CompositeQuestionView'
import { api } from '../api'
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})
describe('统一富文本', () => {
  const content =
    '# 发送时延\n\n**定义** {{重点}} 与 {{$L/R$ 和 `send()`}}，`{{保留}}`\n\n$$T=\\frac{L}{R}$$\n\n```js\nconst x = "{{模板}}"\n```'
  it('渲染标题、行内和块公式、代码高亮与学习重点，跳过代码中的花括号', () => {
    const { container } = render(<RichContent content={content} />)
    expect(screen.getByRole('heading').textContent).toBe('发送时延')
    expect(container.querySelector('strong')?.textContent).toBe('定义')
    expect(container.querySelectorAll('mark')).toHaveLength(2)
    expect(container.querySelector('mark .katex')).toBeTruthy()
    expect(container.querySelector('mark code')?.textContent).toBe('send()')
    expect(container.querySelector('.katex-display')).toBeTruthy()
    expect(container.querySelector('pre .hljs-keyword')?.textContent).toBe('const')
    expect(container.querySelector('pre')?.textContent).toContain('{{模板}}')
    expect(screen.getByText('{{保留}}')).toBeTruthy()
    expect(screen.getByText('js')).toBeTruthy()
  })
  it('背诵时独立显隐，受控全部展开和重新遮罩', () => {
    const props = { content, clozeMode: 'recite' as const }
    const { rerender } = render(<RichContent {...props} />)
    const hidden = () => screen.queryAllByRole('button', { name: '显示重点' })
    expect(hidden()).toHaveLength(2)
    expect(hidden()[0]?.firstElementChild?.getAttribute('aria-hidden')).toBe('true')
    fireEvent.click(hidden()[0]!)
    expect(hidden()).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: '隐藏重点' }))
    expect(hidden()).toHaveLength(2)
    rerender(<RichContent {...props} revealAll />)
    expect(hidden()).toHaveLength(0)
    rerender(<RichContent {...props} revealAll={false} />)
    expect(hidden()).toHaveLength(2)
  })
  it('在光标处插入粘贴图片，选中内容可转为挖空', async () => {
    const upload = vi
      .spyOn(api, 'upload')
      .mockResolvedValue({ url: '/uploads/abc.png', filename: 'abc.png' })
    function Editor() {
      const [v, set] = useState('甲乙')
      return <MarkdownEditor value={v} onChange={set} />
    }
    render(<Editor />)
    const area = screen.getByRole('textbox') as HTMLTextAreaElement
    area.setSelectionRange(1, 1)
    const file = new File(['png'], 'a.png', { type: 'image/png' })
    fireEvent.paste(area, { clipboardData: { files: [file] } })
    await waitFor(() => expect(area.value).toBe('甲![图片](/uploads/abc.png)乙'))
    expect(upload).toHaveBeenCalledWith(file)
    area.setSelectionRange(0, 1)
    fireEvent.click(screen.getByText('挖空'))
    expect(area.value).toMatch(/^\{\{甲\}\}/)
  })
})
const now = new Date().toISOString()
const meta = {
  subjectId: 's',
  createdAt: now,
  updatedAt: now,
  mastery: 'unlearned',
  reviewCount: 0,
  intervalDays: 0,
  nextReviewAt: null,
  lastReviewedAt: null,
  wrongCount: 0,
  consecutiveCorrect: 0,
  inWrongBook: false,
  contentHash: 'xx',
  parentId: 'root',
  subOrder: 1,
}
const root: SessionDetail['questions'][number] = sessionDetailSchema.shape.questions.element.parse({
  ...meta,
  id: 'root',
  type: 'composite',
  content: '共享拓扑与 $x$',
  parentId: null,
  subQuestions: [
    { ...meta, id: 'a', type: 'judge', content: '第一问' },
    {
      ...meta,
      id: 'b',
      type: 'subjective',
      content: '第二问',
      subOrder: 2,
      answer: '参考解答',
      defaultScore: 5,
      scoringPoints: [
        { id: '1', text: '公式正确', score: 2 },
        { id: '2', text: '数值正确', score: 3 },
      ],
    },
  ],
})
const pending = attemptSchema.parse({
  id: 'attempt',
  createdAt: now,
  sessionId: 's',
  questionId: 'b',
  userAnswer: '手写',
  result: 'pending',
  selfRating: null,
  earnedScore: 0,
  maxScore: 5,
})
it('主观题勾选、取消勾选、汇总并确认分数', () => {
  const grade = vi.fn()
  render(
    <QuestionCard
      question={root.subQuestions[1]!}
      attempt={pending}
      answer={vi.fn()}
      change={vi.fn()}
      grade={grade}
    />,
  )
  const [a, b] = screen.getAllByRole('checkbox')
  fireEvent.click(a!)
  expect(screen.getByRole('status').textContent).toBe('2 / 5 分')
  fireEvent.click(b!)
  expect(screen.getByRole('status').textContent).toBe('5 / 5 分')
  fireEvent.click(a!)
  fireEvent.click(screen.getByText('确认得分'))
  expect(grade).toHaveBeenCalledWith({ checkedPoints: ['2'] })
  fireEvent.click(screen.getByText('部分掌握'))
  expect(grade).toHaveBeenLastCalledWith({ selfRating: 'partial' })
})
it('材料子题独立保存答案，折叠共享区不清空草稿', () => {
  const answer = vi.fn()
  function App() {
    const [drafts, set] = useState<Record<string, Draft>>({})
    function card(q: Item) {
      return {
        draft: drafts[q.id],
        change: (d: Draft) => set({ ...drafts, [q.id]: d }),
        answer,
        grade: vi.fn(),
      }
    }
    return <CompositeQuestionView question={root} card={card} />
  }
  render(<App />)
  const [one, two] = screen.getAllByRole('article')
  expect(one?.textContent).toContain('(1)')
  expect(two?.textContent).toContain('(2)')
  fireEvent.click(screen.getByText('正确'))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '独立作答' } })
  fireEvent.click(screen.getByText('收起'))
  expect(screen.getByText('展开')).toBeTruthy()
  fireEvent.click(within(one!).getByText('提交答案'))
  fireEvent.click(within(two!).getByText('核对答案'))
  expect(answer.mock.calls).toEqual([
    [{ questionId: 'a', answer: true }],
    [{ questionId: 'b', answer: '独立作答' }],
  ])
})
it('不暴露填空答案即可渲染多空，提交后使用原作答纠偏', () => {
  const q: Item = { ...root.subQuestions[0]!, type: 'fill', blankCount: 2 }
  const answer = vi.fn()
  const props = { change: vi.fn(), answer, grade: vi.fn(), draft: ['1/2', '2'] }
  const { rerender } = render(<QuestionCard question={q} {...props} />)
  expect(screen.getAllByRole('textbox')).toHaveLength(2)
  fireEvent.click(screen.getByText('提交答案'))
  expect(answer).toHaveBeenCalledWith({ questionId: q.id, answer: ['1/2', '2'] })
  rerender(
    <QuestionCard
      question={{ ...q, answer: ['0.5', '2'] }}
      {...props}
      attempt={{ ...pending, questionId: q.id, userAnswer: props.draft, result: 'partial' }}
    />,
  )
  fireEvent.click(screen.getByText('判定为正确'))
  expect(answer).toHaveBeenLastCalledWith({ questionId: q.id, override: true })
})
it('拖入图片后可以直接预览，代码复制按钮反馈成功', async () => {
  vi.spyOn(api, 'upload').mockResolvedValue({ url: '/uploads/abc.png', filename: 'abc.png' })
  function Editor() {
    const [v, set] = useState('')
    return <MarkdownEditor value={v} onChange={set} />
  }
  const { unmount } = render(<Editor />)
  const area = screen.getByRole('textbox') as HTMLTextAreaElement
  fireEvent.drop(area, { dataTransfer: { files: [new File(['png'], 'a.png', { type: 'image/png' })] } })
  await waitFor(() => expect(area.value).toBe('![图片](/uploads/abc.png)'))
  fireEvent.click(screen.getByText('预览'))
  expect(screen.getByRole('img').getAttribute('src')).toBe('/uploads/abc.png')
  unmount()
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  try {
    render(<RichContent content={'```js\nconst x = 1\n```'} />)
    fireEvent.click(screen.getByText('复制'))
    await screen.findByText('已复制')
    expect(writeText).toHaveBeenCalledWith('const x = 1\n')
  } finally {
    vi.unstubAllGlobals()
  }
})
