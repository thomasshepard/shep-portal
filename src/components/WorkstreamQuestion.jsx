import { useState } from 'react'
import { parseQuestion } from '../lib/workstreamList'

const btn = 'min-h-[44px] px-4 rounded-lg text-sm font-semibold disabled:opacity-60'

/**
 * One open question with its answer buttons, or a box when the answer has to be typed.
 * Props: question (taskView), onAnswer(text) => Promise|void
 */
export default function WorkstreamQuestion({ question, onAnswer }) {
  const { why, options, freeText } = parseQuestion(question.body)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)

  async function send(answer) {
    if (busy || !answer.trim()) return
    setBusy(true)
    try { await onAnswer(answer.trim()) } finally { setBusy(false) }
  }

  return (
    <div className="rounded-xl bg-amber-50 border border-amber-200 p-3">
      <p className="text-[15px] font-semibold text-gray-900 leading-snug">{question.title}</p>
      {why && <p className="mt-1 text-sm text-gray-700 whitespace-pre-line">{why}</p>}
      {freeText ? (
        <form className="mt-2.5 flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); send(text) }}>
          <input
            value={text}
            onChange={e => setText(e.target.value)}
            aria-label={`Your answer: ${question.title}`}
            placeholder="Type your answer"
            className="flex-1 min-w-[10rem] min-h-[44px] rounded-lg border border-gray-300 bg-white px-3 text-base md:text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <button type="submit" disabled={busy || !text.trim()} className={`${btn} bg-blue-600 text-white`}>Send</button>
        </form>
      ) : (
        <div className="mt-2.5 flex flex-wrap gap-2">
          {options.map((o, i) => (
            <button
              key={o}
              type="button"
              disabled={busy}
              onClick={() => send(o)}
              className={`${btn} ${i === 0 ? 'bg-blue-600 text-white hover:bg-blue-700' : 'border border-gray-300 bg-white text-gray-700 hover:bg-gray-50'}`}
            >
              {o}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
