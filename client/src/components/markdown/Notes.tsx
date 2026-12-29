import { useState } from 'react'
import { ChevronDown, NotebookPen } from 'lucide-react'
import { MarkdownEditor } from './MarkdownEditor'
import { useAction } from '../common/ui'

export function Notes({
  initial,
  save,
  title = '个人口诀 / 批注',
}: {
  initial: string
  save: (text: string) => Promise<unknown>
  title?: string
}) {
  const [open, toggle] = useState(!!initial),
    [text, set] = useState(initial),
    [saved, update] = useState(initial)
  const { busy, run } = useAction()
  return (
    <section className="notes">
      <button className="row" aria-expanded={open} onClick={() => toggle(!open)}>
        <NotebookPen />
        {title}
        <ChevronDown />
      </button>
      {open ? (
        <div className="stack">
          <MarkdownEditor label="笔记" value={text} onChange={set} rows={3} />
          <button
            className="btn self-end"
            disabled={busy || text === saved}
            onClick={() =>
              run(async () => {
                await save(text)
                update(text)
              })
            }
          >
            保存批注
          </button>
        </div>
      ) : null}
    </section>
  )
}
