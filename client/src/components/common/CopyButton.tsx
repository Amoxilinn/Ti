import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { toast } from '../../api'
export function CopyButton({ text, label = '复制' }: { text: string; label?: string }) {
  const [copied, set] = useState('')
  async function copy() {
    try {
      if (navigator.clipboard) await navigator.clipboard.writeText(text)
      else {
        const area = document.createElement('textarea')
        area.value = text
        document.body.append(area)
        area.select()
        try {
          if (!document.execCommand('copy')) throw Error()
        } finally {
          area.remove()
        }
      }
      set(text)
      window.setTimeout(() => set(''), 1800)
    } catch {
      toast('复制失败，请手动选择文本')
    }
  }
  return (
    <button className="btn" type="button" onClick={copy}>
      {copied === text ? (
        <>
          <Check />
          已复制
        </>
      ) : (
        <>
          <Copy />
          {label}
        </>
      )}
    </button>
  )
}
