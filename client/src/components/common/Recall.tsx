import '../../styles/knowledge.css'
import { useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import type { KnowledgePoint, Rating } from '@yanti/shared'
import { api, toast } from '../../api'
import { dateTime, masteryNames, useAction, useKeys } from './ui'
import { RichContent } from '../markdown/RichContent'

export function Recall({
  point,
  onReview,
  reciting = false,
}: {
  point: KnowledgePoint
  onReview?: (point: KnowledgePoint) => void
  reciting?: boolean
}) {
  const [mask, toggle] = useState(reciting),
    [show, reveal] = useState(false)
  const { busy, run } = useAction()
  const [latest, set] = useState(point)
  useKeys((key) => {
    if (key === ' ' && mask) {
      reveal(!show)
      return true
    }
    return false
  })
  function rate(rating: Rating) {
    run(async () => {
      const next = await api.knowledge.review(point.id, rating)
      set(next)
      toast('下次复习 · ' + dateTime(next.nextReviewAt!))
      onReview?.(next)
    })
  }
  return (
    <>
      <div className="spread wrap">
        <div className="row wrap">
          <span className={'tag ' + latest.mastery}>{masteryNames[latest.mastery]}</span>
          <span className={'tag ' + (point.importance === 3 ? 'important' : '')}>
            {['', '了解', '重点', '必考'][point.importance]}
          </span>
          {point.tags.map((tag) => (
            <span key={tag} className="muted">
              #{tag}
            </span>
          ))}
        </div>
        <div className="row">
          {mask && (
            <button className="link" title="Space" onClick={() => reveal(!show)}>
              {show ? '重新遮罩' : '全部展开'}
            </button>
          )}
          <button
            aria-pressed={mask}
            className="btn"
            onClick={() => {
              toggle(!mask)
              reveal(false)
            }}
          >
            {mask ? <EyeOff /> : <Eye />}背诵遮罩
          </button>
        </div>
      </div>
      <h2 className="recall-title">{point.title}</h2>
      <RichContent content={point.content} clozeMode={mask ? 'recite' : 'study'} revealAll={show} />
      {onReview && (
        <div className="stack">
          <div className="rating">
            {(
              [
                ['unknown', '不会', '重排'],
                ['fuzzy', '模糊', '1 天后'],
                ['mastered', '已掌握', '递增'],
              ] as const
            ).map(([v, name, interval]) => (
              <button
                className={'btn ' + (v === 'unknown' ? 'wrong' : v)}
                key={v}
                disabled={busy}
                onClick={() => rate(v)}
              >
                {name}
                <small>{interval}</small>
              </button>
            ))}
          </div>
          {latest.nextReviewAt && <small>下次复习 · {dateTime(latest.nextReviewAt)}</small>}
        </div>
      )}
    </>
  )
}
