// ============================================================
// Quiz module — input validation. Pure. The database re-checks everything that matters
// (CHECK constraints, publish rules); this gives plain-language errors first.
// ============================================================

import { dhakaLocalToIso, type QuestionInput, type QuizInput } from './types'

export function validateQuestion(i: QuestionInput): string | null {
  const text = i.questionText.trim()
  if (text.length < 3) return 'Write the question.'
  if (text.length > 600) return 'The question is too long (600 characters max).'
  const opts = i.options.map((o) => o.trim())
  if (opts.length < 2 || opts.length > 6) return 'A question needs 2 to 6 options.'
  if (opts.some((o) => !o)) return 'Every option needs text (remove an empty one).'
  if (new Set(opts.map((o) => o.toLowerCase())).size !== opts.length) return 'Two options are identical.'
  if (!Number.isInteger(i.correctIndex) || i.correctIndex < 0 || i.correctIndex >= opts.length) return 'Choose the correct option.'
  if (i.explanation.trim().length > 600) return 'The explanation is too long (600 characters max).'
  if (i.topic.trim().length > 100) return 'The topic is too long (100 characters max).'
  return null
}

export function validateQuiz(i: QuizInput): string | null {
  const title = i.title.trim()
  if (title.length < 2 || title.length > 120) return 'Give the quiz a title (2–120 characters).'
  const start = dhakaLocalToIso(i.windowStart)
  const end = dhakaLocalToIso(i.windowEnd)
  if (!start || !end) return 'Set both the opening and closing time of the window.'
  if (new Date(end) <= new Date(start)) return 'The window must close after it opens.'
  if (!Number.isInteger(i.durationMinutes) || i.durationMinutes < 1 || i.durationMinutes > 60) return 'Time per agent must be 1–60 minutes.'
  if (!Number.isInteger(i.questionCount) || i.questionCount < 1 || i.questionCount > 50) return 'Questions per agent must be 1–50.'
  if (!i.allTeams && i.teamNames.length === 0 && !i.agentRefs.trim()) return 'Choose at least one team, or all teams, or list specific agents.'
  if (i.questionIds.length < i.questionCount) {
    return `The pool needs at least ${i.questionCount} approved questions (you picked ${i.questionIds.length}). A bigger pool gives each agent a different mix.`
  }
  return null
}

export function splitRefs(raw: string): string[] {
  return Array.from(new Set(raw.split(/[\n,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean)))
}
