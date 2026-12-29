import 'server-only'
// ============================================================
// Gemini (free tier) question generation — SERVER ONLY. The key lives in GEMINI_API_KEY and is
// never sent to the browser. Unset = the feature reports "not set up" and the paste-from-Claude
// route still works. (The old portal had its key hard-coded in client code; do not do that here.)
// ============================================================

import { AI_INPUT_CHARS, generationInstructions, type GenerationExtras, type RawQuestion, type SourceKind } from './sources'
import type { QuizLanguage } from './types'

// Tried in order: Google retires/overloads models often (2.5-flash already returns 404 for new keys).
const MODELS = [process.env.GEMINI_MODEL, 'gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-flash-latest'].filter((m): m is string => !!m)

export function geminiConfigured(): boolean {
  return !!process.env.GEMINI_API_KEY
}

export async function generateWithGemini(sourceText: string, count: number, language: QuizLanguage, kind: SourceKind, extras: GenerationExtras = {}): Promise<{ ok: true; items: RawQuestion[] } | { ok: false; error: string }> {
  const key = process.env.GEMINI_API_KEY
  if (!key) return { ok: false, error: 'AI generation isn\'t set up yet (no Gemini key). Use "Copy prompt for Claude" below instead.' }
  const prompt = `${generationInstructions(count, language, kind, extras)}\n\n--- SOURCE TEXT ---\n${sourceText.slice(0, AI_INPUT_CHARS)}`
  try {
    const body = JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              question: { type: 'STRING' },
              options: { type: 'ARRAY', items: { type: 'STRING' } },
              correct_index: { type: 'INTEGER' },
              explanation: { type: 'STRING' },
            },
            required: ['question', 'options', 'correct_index', 'explanation'],
          },
        },
      },
    })
    let res: Response | null = null
    for (const model of MODELS) {
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body, signal: AbortSignal.timeout(45000),
      })
      if (res.ok || (res.status !== 404 && res.status !== 503)) break
    }
    if (!res) return { ok: false, error: 'Gemini could not be reached.' }
    if (res.status === 429) return { ok: false, error: 'The free Gemini limit was reached for now. Try again in a minute, or use "Copy prompt for Claude".' }
    if (!res.ok) return { ok: false, error: `Gemini returned an error (${res.status}). Try again in a minute, or use "Copy prompt for Claude".` }
    const json = await res.json()
    const text: string | undefined = json?.candidates?.[0]?.content?.parts?.[0]?.text
    if (!text) return { ok: false, error: 'Gemini returned no questions. Try again.' }
    const parsed = JSON.parse(text)
    if (!Array.isArray(parsed)) return { ok: false, error: 'Gemini replied in an unexpected format. Try again.' }
    return { ok: true, items: parsed as RawQuestion[] }
  } catch (err) {
    console.error('Gemini call failed', err instanceof Error ? err.message : err)
    return { ok: false, error: 'Could not reach Gemini (timed out or failed). Try again, or use "Copy prompt for Claude".' }
  }
}

const TRANSCRIBE_PROMPT = `Transcribe this PDF into clean plain text for a training team.
- Keep the original language(s) exactly (Bangla stays Bangla, English stays English). Do not translate, summarise or add anything.
- Use the correct, readable characters (fix broken or legacy-font encoding; read the page as a person would).
- Keep the reading order. Put each heading on its own line. Write tables as one row per line with cells separated by " | ".
- Skip page numbers, repeated headers/footers and decorative text. Do not use markdown symbols such as ** or #.
Output only the text.`

/** Reads a PDF with Gemini (handles odd fonts, Bangla and scans). Returns the text or a plain reason it failed. */
export async function transcribePdfWithGemini(pdf: Uint8Array): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const key = process.env.GEMINI_API_KEY
  if (!key) return { ok: false, error: 'no key' }
  const body = JSON.stringify({
    contents: [{ role: 'user', parts: [{ inline_data: { mime_type: 'application/pdf', data: Buffer.from(pdf).toString('base64') } }, { text: TRANSCRIBE_PROMPT }] }],
    generationConfig: { temperature: 0, maxOutputTokens: 60000 },
  })
  try {
    let res: Response | null = null
    for (const model of MODELS) {
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body, signal: AbortSignal.timeout(55000),
      })
      if (res.ok || (res.status !== 404 && res.status !== 503)) break
    }
    if (!res || !res.ok) return { ok: false, error: `Gemini returned ${res?.status ?? 'no response'}` }
    const json = await res.json()
    const parts: { text?: string }[] = json?.candidates?.[0]?.content?.parts ?? []
    const text = parts.map((p) => p.text ?? '').join('').trim()
    if (text.length < 50) return { ok: false, error: 'Gemini returned no text' }
    return { ok: true, text }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'failed' }
  }
}
