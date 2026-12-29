import type { Rating } from './types.js'
const day = 86400000
export function daysUntil(examDate: string, now = new Date()) {
  return (Date.parse(examDate) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / day
}
export function scheduleReview(input: {
  reviewCount: number
  intervalDays: number
  rating: Rating
  examDate?: string | null
  now?: Date
}) {
  const { rating, examDate, now = new Date() } = input
  const reviewCount =
    rating === 'unknown'
      ? 0
      : rating === 'fuzzy'
        ? 1
        : input.intervalDays < 2
          ? 1
          : input.reviewCount + 1
  let intervalDays =
    rating === 'unknown' ? 0.25 : rating === 'fuzzy' ? 1 : [2, 4, 7, 12][Math.min(3, reviewCount - 1)]!
  const remaining = examDate ? daysUntil(examDate, now) : Infinity
  if (remaining > 1 && intervalDays >= remaining)
    intervalDays = Math.max(0.5, Math.floor(remaining * 0.6))
  return {
    reviewCount,
    intervalDays,
    mastery: rating === 'unknown' ? ('unlearned' as const) : rating,
    lastReviewedAt: now.toISOString(),
    nextReviewAt: new Date(now.getTime() + intervalDays * day).toISOString(),
  }
}
