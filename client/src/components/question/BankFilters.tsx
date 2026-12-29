import type { Chapter, Question, SubQuestion } from '@yanti/shared'
import { typeNames } from '../common/ui'
import { useCourse } from '../layout/Shell'

export const emptyFilter = { chapter: '', type: '', search: '' }
export function matches(q: Question | SubQuestion, f: typeof emptyFilter, root?: Question) {
  return (
    (!f.type || q.type === f.type) &&
    (!f.chapter || (q.chapterId ?? root?.chapterId) === f.chapter) &&
    [q.content, q.source, q.personalNote, ...q.tags, root?.content]
      .join(' ')
      .toLowerCase()
      .includes(f.search.trim().toLowerCase())
  )
}
export function BankFilters({
  chapters,
  value,
  set,
}: {
  chapters: Chapter[]
  value: typeof emptyFilter
  set: (filter: typeof emptyFilter) => void
}) {
  const { subjectId, subjects, select } = useCourse()
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      <label>
        科目
        <select value={subjectId} onChange={(e) => select(e.target.value)}>
          {subjects.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        章节
        <select value={value.chapter} onChange={(e) => set({ ...value, chapter: e.target.value })}>
          <option value="">全部章节</option>
          {chapters.map((v) => (
            <option key={v.id} value={v.id}>
              {v.title}
            </option>
          ))}
        </select>
      </label>
      <label>
        题型
        <select value={value.type} onChange={(e) => set({ ...value, type: e.target.value })}>
          <option value="">全部题型</option>
          {Object.entries(typeNames).map(([v, title]) => (
            <option key={v} value={v}>
              {title}
            </option>
          ))}
        </select>
      </label>
      <label>
        关键词
        <input
          type="search"
          placeholder="题干、来源或笔记"
          value={value.search}
          onChange={(e) => set({ ...value, search: e.target.value })}
        />
      </label>
    </div>
  )
}
