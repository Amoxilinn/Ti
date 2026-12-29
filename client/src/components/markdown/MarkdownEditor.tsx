import { useRef, useState } from 'react'
import { Braces, Eye, ImagePlus, Pencil } from 'lucide-react'
import { api } from '../../api'
import { useAction } from '../common/ui'
import { RichContent } from './RichContent'

export function MarkdownEditor({
  value,
  onChange,
  rows = 8,
  label = '正文',
}: {
  value: string
  onChange: (text: string) => void
  rows?: number
  label?: string
}) {
  // An image upload may finish after other fields in the parent have changed.
  const latestChange = useRef(onChange)
  latestChange.current = onChange
  const [preview, set] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null),
    picker = useRef<HTMLInputElement>(null)
  const { busy, run } = useAction()
  function insert(text: string, select = false) {
    const el = area.current!
    const start = el.selectionStart
    el.setRangeText(text, start, el.selectionEnd, 'end')
    latestChange.current(el.value)
    el.focus()
    if (select) el.setSelectionRange(start + 2, start + text.length - 2)
  }
  function upload(files: FileList) {
    const images = Array.from(files).filter((f) => f.type.startsWith('image/'))
    if (!images.length) return false
    run(async () => {
      const results = await Promise.all(images.map((image) => api.upload(image)))
      if (area.current) insert(results.map((r) => '![图片](' + r.url + ')').join('\n\n'))
    })
    return true
  }
  return (
    <div className="editor">
      <div className="spread wrap">
        <span>{label}</span>
        <div className="row">
          {!preview && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  const el = area.current!
                  insert('{{' + (value.slice(el.selectionStart, el.selectionEnd) || '挖空') + '}}', true)
                }}
              >
                <Braces />
                挖空
              </button>
              <input
                hidden
                ref={picker}
                type="file"
                accept="image/*"
                multiple
                onChange={(e) => {
                  if (e.target.files) upload(e.target.files)
                  e.target.value = ''
                }}
              />
              <button type="button" disabled={busy} onClick={() => picker.current?.click()}>
                <ImagePlus />
                {busy ? '上传中…' : '图片'}
              </button>
            </>
          )}
          <button type="button" disabled={busy} onClick={() => set(!preview)}>
            {preview ? (
              <>
                <Pencil />
                编辑
              </>
            ) : (
              <>
                <Eye />
                预览
              </>
            )}
          </button>
        </div>
      </div>
      {preview ? (
        <RichContent content={value || '暂无内容'} />
      ) : (
        <textarea
          aria-label={label}
          rows={rows}
          readOnly={busy}
          ref={area}
          value={value}
          placeholder="支持 Markdown、公式、粘贴或拖入图片"
          onChange={(e) => onChange(e.target.value)}
          onPaste={(e) => {
            if (upload(e.clipboardData.files)) e.preventDefault()
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            upload(e.dataTransfer.files)
          }}
        />
      )}
    </div>
  )
}
