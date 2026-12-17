// ============================================================
// SHIKHO QA SYSTEM — Daily Quiz module (schema_141): shared types.
// Pure — safe to import from client components.
// ============================================================

export type QuizLanguage = 'bn' | 'en'
export type QuestionStatus = 'draft' | 'approved' | 'archived'
export type QuizStatus = 'draft' | 'published' | 'cancelled'

export interface QuizQuestion {
  id: string
  question_text: string
  options: string[]
  correct_index: number
  explanation: string | null
  language: QuizLanguage
  topic: string | null
  source_ref: string | null
  status: QuestionStatus
  created_at: string
}

export interface QuizDef {
  id: string
  title: string
  language: QuizLanguage
  status: QuizStatus
  all_teams: boolean
  team_names: string[]
  site_names: string[]
  team_leader_ids: string[]
  agent_ids: string[]
  include_ojt: boolean
  window_start: string
  window_end: string
  duration_seconds: number
  question_count: number
  created_at: string
}

export interface QuizInput {
  id?: string
  title: string
  language: QuizLanguage
  allTeams: boolean
  teamNames: string[]
  siteNames: string[]
  teamLeaderIds: string[]
  /** Pasted emails / employee IDs, one per line or comma-separated. Non-empty = exactly these agents. */
  agentRefs: string
  includeOjt: boolean
  /** datetime-local values (Dhaka time), e.g. "2026-12-17T10:00". */
  windowStart: string
  windowEnd: string
  durationMinutes: number
  questionCount: number
  questionIds: string[]
}

export interface QuestionInput {
  id?: string
  questionText: string
  options: string[]
  correctIndex: number
  explanation: string
  language: QuizLanguage
  topic: string
  status: QuestionStatus
}

export type MyQuizState = 'upcoming' | 'live' | 'in_progress' | 'done' | 'missed'

export interface MyQuiz {
  quiz_id: string
  title: string
  language: QuizLanguage
  window_start: string
  window_end: string
  duration_seconds: number
  question_count: number
  state: MyQuizState
  attempt_id: string | null
  score: number | null
  total: number | null
  score_percent: number | null
  review_available: boolean
}

export interface AttemptQuestion {
  id: string
  text: string
  options: string[]
  selected: number | null
}

export interface AttemptView {
  attempt_id: string
  quiz_id: string
  title: string
  language: QuizLanguage
  status: 'in_progress' | 'submitted' | 'expired'
  started_at: string
  deadline_at: string
  server_now: string
  window_end: string
  total: number
  score: number | null
  score_percent: number | null
  questions: AttemptQuestion[]
}

export interface ReviewQuestion extends AttemptQuestion {
  explanation: string | null
  correct: number | null
}

export interface AttemptReview {
  title: string
  score: number
  total: number
  score_percent: number
  questions: ReviewQuestion[]
}

export const QUIZ_SITES = ['Dhaka', 'Jashore'] as const

/** "2026-12-17T10:00" typed in Dhaka time → an ISO instant (Dhaka is UTC+6, no DST). */
export function dhakaLocalToIso(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null
  const d = new Date(`${value}:00+06:00`)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

/** An ISO instant → "2026-12-17T10:00" in Dhaka time, for a datetime-local input. */
export function isoToDhakaLocal(iso: string): string {
  const d = new Date(new Date(iso).getTime() + 6 * 3600 * 1000)
  return d.toISOString().slice(0, 16)
}
