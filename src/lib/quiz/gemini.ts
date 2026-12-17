import 'server-only'
// ============================================================
// Gemini (free tier) question generation — SERVER ONLY. The key lives in GEMINI_API_KEY and is
// never sent to the browser. Unset = the feature reports "not set up" and the paste-from-Claude
// route still works. (The old portal had its key hard-coded in client code; do not do that here.)
// ============================================================

import { AI_INPUT_CHARS, generationInstructions, type RawQuestion, type SourceKind } from './sources'
import type { QuizLanguage } from './types'

const MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash'

export function geminiConfigured(): boolean {
  return !!process.env.GEMINI_API_KEY
}

export async function generateWithGemini(sourceText: string, count: number, language: QuizLanguage, kind: SourceKind): Promise<{ ok: true; items: RawQuestion[] } | { ok: false; error: string }> {
  const key = process.env.GEMINI_API_KEY
  if (!key) return { ok: false, error: 'AI generation isn\'t set up yet (no Gemini key). Use "Copy prompt for Claude" below instead.' }
  const prompt = `${generationInstructions(count, language, kind)}\n\n--- SOURCE TEXT ---\n${sourceText.slice(0, AI_INPUT_CHARS)}`
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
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
      }),
      signal: AbortSignal.timeout(50000),
    })
    if (res.status === 429) return { ok: false, error: 'The free Gemini limit was reached for now. Try again in a minute, or use "Copy prompt for Claude".' }
    if (!res.ok) return { ok: false, error: `Gemini returned an error (${res.status}). Check the key, or use "Copy prompt for Claude".` }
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
