import { createContext, memo, useContext, useRef, useState, type ReactNode } from 'react'
import Markdown, { type Components } from 'react-markdown'
import gfm from 'remark-gfm'
import math from 'remark-math'
import katex from 'rehype-katex'
import highlight from 'rehype-highlight'
import { visit, SKIP } from 'unist-util-visit'
import type { Root, ElementContent, Element } from 'hast'
import { Check, Copy, ZoomIn, ZoomOut } from 'lucide-react'
import { Modal } from '../common/ui'
import { resolveAssetUrl, toast } from '../../api'
import 'katex/dist/katex.min.css'
import '../../styles/reading.css'

// Work on sibling nodes before KaTeX/highlighting. Inline code and formulae
// can be inside a gap, but their own contents are always opaque.
function readingMarkup() {
  return (tree: Root, file: { value: unknown }) => {
    const source = String(file.value)
    visit(tree, 'element', (node: Element) => {
      if (node.tagName === 'pre') return SKIP
      if (node.tagName === 'code') {
        const start = node.position?.start.offset
        if (
          start !== undefined &&
          source.startsWith('$$', start) &&
          String(node.properties.className).includes('math-inline')
        )
          node.properties.className = ['math-display']
        return SKIP
      }
      if (!node.children.some((n) => n.type === 'text' && n.value.includes('{{'))) return
      const result: ElementContent[] = []
      let gap: ElementContent[] | undefined
      for (const child of node.children) {
        if (child.type !== 'text') {
          ;(gap ?? result).push(child)
          continue
        }
        for (const value of child.value.split(/(\{\{|\}\})/)) {
          if (!value) continue
          if (value === '{{' && !gap) gap = []
          else if (value === '}}' && gap) {
            result.push({ type: 'element', tagName: 'mark', properties: {}, children: gap })
            gap = undefined
          } else (gap ?? result).push({ type: 'text', value })
        }
      }
      if (gap) result.push({ type: 'text', value: '{{' }, ...gap)
      node.children = result
    })
  }
}
type Mode = 'study' | 'recite'
const Cloze = createContext({ mode: 'study' as Mode, reveal: false })
function Gap({ children }: { children?: ReactNode }) {
  const { mode, reveal } = useContext(Cloze)
  const [open, set] = useState(reveal)
  if (mode === 'study') return <mark>{children}</mark>
  return (
    <button
      type="button"
      className="gap-mask"
      aria-expanded={open}
      aria-label={open ? '隐藏重点' : '显示重点'}
      onClick={() => set(!open)}
    >
      <span aria-hidden={!open}>{children}</span>
    </button>
  )
}
function CodeBlock({ children, node }: { children?: ReactNode; node?: Element }) {
  const ref = useRef<HTMLPreElement>(null)
  const [copied, set] = useState(false)
  const code = node?.children[0]
  const language =
    code?.type === 'element' ? String(code.properties.className).match(/language-([^, ]+)/)?.[1] : null
  async function copy() {
    const text = ref.current?.textContent ?? ''
    try {
      if (navigator.clipboard) await navigator.clipboard.writeText(text)
      else {
        const area = document.createElement('textarea')
        ;(ref.current?.closest('dialog') ?? document.body).append(area)
        area.value = text
        area.select()
        const ok = document.execCommand('copy')
        area.remove()
        if (!ok) throw Error()
      }
      set(true)
      window.setTimeout(() => set(false), 1800)
    } catch {
      toast('复制失败，请手动选择代码')
    }
  }
  return (
    <div className="codebox">
      <div className="spread">
        <span>{language || 'text'}</span>
        <button type="button" onClick={copy}>
          {copied ? <Check /> : <Copy />}
          {copied ? '已复制' : '复制'}
        </button>
      </div>
      <pre ref={ref}>{children}</pre>
    </div>
  )
}
export const PreviewImages = createContext<Record<string, string>>({})
function Picture({ src, alt }: { src?: string; alt?: string }) {
  const [zoom, set] = useState(0)
  const images = useContext(PreviewImages)
  if (src && Object.hasOwn(images, src)) src = images[src]
  else src = resolveAssetUrl(src)
  return (
    <>
      <img
        className="figure"
        src={src}
        alt={alt}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.stopPropagation()
            set(1)
          }
        }}
        onClick={() => set(1)}
      />
      {zoom > 0 && (
        <Modal kind="lightbox" title={alt || '查看图片'} close={() => set(0)}>
          <div className="zoom-bar">
            <button aria-label="缩小" disabled={zoom <= 0.5} onClick={() => set(zoom - 0.5)}>
              <ZoomOut />
            </button>
            <button onClick={() => set(1)}>{zoom * 100}%</button>
            <button aria-label="放大" disabled={zoom >= 5} onClick={() => set(zoom + 0.5)}>
              <ZoomIn />
            </button>
          </div>
          <div
            className="zoom-image"
            onClick={(e) => {
              if (e.currentTarget === e.target) set(0)
            }}
          >
            <img src={src} alt={alt} style={{ width: zoom * 100 + '%', maxHeight: zoom * 72 + 'dvh' }} />
          </div>
        </Modal>
      )}
    </>
  )
}
const components: Components = {
  mark: Gap,
  pre: CodeBlock,
  img: Picture,
  table: ({ children }) => (
    <div className="overflow-x-auto">
      <table>{children}</table>
    </div>
  ),
}
export const RichContent = memo(function RichContent({
  content,
  clozeMode = 'study',
  revealAll = false,
}: {
  content: string
  clozeMode?: Mode
  revealAll?: boolean
}) {
  return (
    <div className="reading">
      <Cloze.Provider
        key={clozeMode + revealAll + content}
        value={{ mode: clozeMode, reveal: revealAll }}
      >
        <Markdown
          remarkPlugins={[gfm, math]}
          rehypePlugins={[readingMarkup, katex, highlight]}
          components={components}
        >
          {content}
        </Markdown>
      </Cloze.Provider>
    </div>
  )
})
