// ============================================================
// Quiz module — Source Library helpers (schema_143). Pure: safe in client components.
// ============================================================

import type { QuestionInput, QuizLanguage } from './types'
import { validateQuestion } from './validation'

export type SourceKind = 'pdf' | 'text' | 'mistakes'
export type SourceStatus = 'draft' | 'active' | 'archived'

export interface QuizSource {
  id: string
  title: string
  kind: SourceKind
  topic: string | null
  tags: string[]
  body_text: string
  original_name: string | null
  status: SourceStatus
  archived_reason: 'manual' | 'expired' | null
  valid_until: string | null
  created_at: string
  reviewed_at: string | null
}

export interface MistakeRow {
  parameter_id: string
  parameter_name: string
  category_name: string
  rubric_name: string
  fails: number
  scored: number
  remarks: { text: string; agent: string }[]
}

export const MAX_SOURCE_CHARS = 120000
export const AI_INPUT_CHARS = 30000
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024 // the browser uploads straight to storage, so Vercel's ~4.5 MB body cap doesn't apply

/** Tidy raw PDF/pasted text: normalise line breaks, drop page-number-only lines and runs of blanks. */
export function tidyText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => !/^(page\s*)?\d{1,3}(\s*(of|\/)\s*\d{1,3})?$/i.test(l))
    .join('\n')
    // Letter-spaced headings ("P R O D U C T") are common in designed PDFs.
    .replace(/\b(?:[A-Z] ){3,}[A-Z]\b/g, (m) => m.replace(/ /g, ''))
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Remove phone numbers, emails, links, long ids and the named people from free text. */
export function scrubPii(text: string, names: string[] = []): string {
  let out = text
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]')
    .replace(/https?:\/\/\S+/gi, '[link]')
    .replace(/\+?880[\s-]?\d[\d\s-]{8,12}\d/g, '[phone]')
    .replace(/\b01[3-9][\d\s-]{8,10}\b/g, '[phone]')
    .replace(/\b\d{6,}\b/g, '[id]')
  const tokens = new Set<string>()
  for (const n of names) {
    const full = n.trim()
    if (full.length >= 3) tokens.add(full)
    for (const part of full.split(/\s+/)) if (part.length >= 3) tokens.add(part)
  }
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  for (const t of [...tokens].sort((a, b) => b.length - a.length)) {
    out = out.replace(new RegExp(`\\b${esc(t)}\\b`, 'gi'), '[agent]')
  }
  return out
}

export function buildDigestText(rows: MistakeRow[], days: number, team: string | null): string {
  const lines: string[] = [
    `Mistake digest — last ${days} day${days === 1 ? '' : 's'}${team ? ` — ${team}` : ' — all teams'}`,
    'Rubric parameters agents failed most often, with the Sales Coach remarks (names and phone numbers removed).',
    '',
  ]
  rows.forEach((r, i) => {
    const pct = r.scored > 0 ? Math.round((r.fails / r.scored) * 100) : 0
    lines.push(`${i + 1}. ${r.parameter_name} (${r.category_name} · ${r.rubric_name}) — failed in ${r.fails} of ${r.scored} audits (${pct}%)`)
    const remarks = r.remarks.map((m) => scrubPii(m.text, [m.agent]).replace(/\s+/g, ' ').trim()).filter(Boolean)
    if (remarks.length) {
      lines.push('Sales Coach remarks:')
      for (const m of remarks) lines.push(`- ${m.slice(0, 300)}`)
    }
    lines.push('')
  })
  return lines.join('\n').slice(0, MAX_SOURCE_CHARS)
}

const LANG_NAME: Record<QuizLanguage, string> = { bn: 'Bangla (বাংলা)', en: 'English' }

export const MIN_GENERATE = 10
export const MAX_GENERATE = 50
export const MAX_GUIDE_CHARS = 6000

/** `guide` is the quiz team's own rules; `asked` is what has already been made from this source; `title` names it. */
export interface GenerationExtras { guide?: string; asked?: string[]; title?: string }

export function generationInstructions(count: number, language: QuizLanguage, kind: SourceKind, extras: GenerationExtras = {}): string {
  const base = [
    `Write ${count} multiple-choice questions in ${LANG_NAME[language]} for frontline sales/counselling agents at an ed-tech company, using ONLY the source text.`,
    'Each question has exactly 4 options, one correct. Make wrong options plausible, not silly. Keep questions short and clear.',
    'Add a one-sentence explanation of why the right answer is right.',
    'The correct answer must be stated in the source text. Never ask about something the text does not say.',
    'Never include phone numbers or email addresses, or the names of agents, students or guardians. Teachers and mentors named in the source may be named.',
    'Every question must test a different fact or situation. Never ask the same thing again in other words, reversed or with the options changed.',
    `If the source does not hold enough different points for ${count} questions, write fewer. Do not pad or repeat.`,
  ]
  if (kind === 'mistakes') base.push('The source lists mistakes agents made. Write scenario-style questions on how to handle those situations correctly — do not ask who made a mistake. For this source only, the correct practice may also come from the house rules below, not just from the source text. Apply the call, CRM and follow-up rules to the mistakes listed.')
  // The model doesn't know the date or what kind of document it is reading unless told.
  base.push(`Today's date is ${new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10)} (Bangladesh).`)
  if (extras.title?.trim()) base.push(`The source is titled: ${extras.title.trim().slice(0, 150)}`)
  const guide = extras.guide?.trim()
  if (guide) base.push('', 'House rules from the training team (follow them as long as they do not break the rules above):', guide.slice(0, MAX_GUIDE_CHARS))
  const asked = (extras.asked ?? []).slice(0, 150)
  if (asked.length) base.push('', 'These questions already exist. Do not repeat any of them, in any wording or language:', ...asked.map((q) => `- ${q.replace(/\s+/g, ' ').slice(0, 200)}`))
  return base.join('\n')
}

export function buildClaudePrompt(sourceText: string, count: number, language: QuizLanguage, kind: SourceKind, extras: GenerationExtras = {}): string {
  return [
    generationInstructions(count, language, kind, extras),
    '',
    'Reply with ONLY a JSON array, no other text, in exactly this shape (correct_index is 0-based):',
    '[{"question":"...","options":["...","...","...","..."],"correct_index":1,"explanation":"..."}]',
    '',
    '--- SOURCE TEXT ---',
    sourceText.slice(0, AI_INPUT_CHARS),
  ].join('\n')
}

export interface RawQuestion { question?: unknown; options?: unknown; correct_index?: unknown; correct?: unknown; explanation?: unknown }

/** Pull a JSON array out of model/pasted text (tolerates ```json fences and surrounding prose). */
export function parseQuestionJson(raw: string): { items: RawQuestion[] } | { error: string } {
  let t = raw.trim()
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fence) t = fence[1].trim()
  const start = t.indexOf('['), end = t.lastIndexOf(']')
  if (start === -1 || end <= start) return { error: 'No JSON list found. Paste the whole reply, starting with [ and ending with ].' }
  try {
    const parsed = JSON.parse(t.slice(start, end + 1))
    if (!Array.isArray(parsed)) return { error: 'Expected a list of questions.' }
    return { items: parsed as RawQuestion[] }
  } catch {
    return { error: 'That isn\'t valid JSON. Ask Claude to reply with only the JSON list and paste it again.' }
  }
}

export interface Prepared { valid: QuestionInput[]; skipped: number }

export function prepareQuestions(items: RawQuestion[], language: QuizLanguage, topic: string, existingTexts: Set<string>): Prepared {
  const valid: QuestionInput[] = []
  let skipped = 0
  const seen = new Set(existingTexts)
  for (const it of items) {
    const options = Array.isArray(it.options) ? it.options.map((o) => String(o).trim()) : []
    const idx = Number(it.correct_index ?? it.correct)
    const q: QuestionInput = {
      questionText: String(it.question ?? '').trim(),
      options,
      correctIndex: idx,
      explanation: String(it.explanation ?? '').trim().slice(0, 600),
      language,
      topic: topic.slice(0, 100),
      status: 'draft',
    }
    const key = q.questionText.toLowerCase()
    if (validateQuestion(q) || seen.has(key)) { skipped++; continue }
    seen.add(key)
    valid.push(q)
  }
  return { valid, skipped }
}

export function parseTags(raw: string): string[] {
  return Array.from(new Set(raw.split(/[,\n]+/).map((s) => s.trim().toLowerCase()).filter(Boolean))).slice(0, 12)
}
