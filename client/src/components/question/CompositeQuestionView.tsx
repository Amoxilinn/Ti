import { useState, type ReactNode } from 'react'
import { ChevronDown, ChevronUp, ScrollText } from 'lucide-react'
import { RichContent } from '../markdown/RichContent'
import { QuestionCard, type CardProps, type Item, type RootQuestion } from './QuestionCard'

export function CompositeQuestionView({
  question,
  card,
  tools,
}: {
  question: RootQuestion
  card: (item: Item) => Omit<CardProps, 'question' | 'index'>
  tools?: ReactNode
}) {
  const [open, set] = useState(true)
  return (
    <div className="composite">
      <section className={'material card ' + (open ? 'expanded' : '')}>
        <h2 className="desktop">共享材料</h2>
        <button className="mobile spread w-full" aria-expanded={open} onClick={() => set(!open)}>
          <span className="row">
            <ScrollText />
            共享材料
          </span>
          <span className="row">
            {open ? '收起' : '展开'}
            {open ? <ChevronUp /> : <ChevronDown />}
          </span>
        </button>
        <div className="material-content stack">
          <RichContent content={question.content} />
          {question.explanation && <RichContent content={question.explanation} />}
          {tools}
        </div>
      </section>
      <div className="children stack">
        {question.subQuestions.map((q, index) => (
          <QuestionCard key={q.id} index={index} question={q} {...card(q)} />
        ))}
      </div>
    </div>
  )
}
