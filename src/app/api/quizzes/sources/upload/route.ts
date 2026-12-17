import { NextResponse } from 'next/server'
import { extractText, getDocumentProxy } from 'unpdf'
import { getAuthUser } from '@/lib/auth/auth.service'
import { getSupabaseAdmin, getSupabaseServer } from '@/lib/supabase/server'
import { writeAuditLogs } from '@/lib/users/audit-log'
import { transcribePdfWithGemini } from '@/lib/quiz/gemini'
import { MAX_SOURCE_CHARS, MAX_UPLOAD_BYTES, parseTags, tidyText } from '@/lib/quiz/sources'

// Two steps, so the PDF never passes through this function's request body (Vercel caps that at ~4.5 MB):
//  1. { step: 'prepare' }  -> a one-time signed URL; the browser uploads the file straight to private storage.
//  2. { step: 'process', path, title, ... } -> we read it back from storage and turn it into clean text.
export const maxDuration = 120

const fail = (error: string) => NextResponse.json({ ok: false, error })

export async function POST(request: Request) {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ ok: false, error: 'Please sign in again.' }, { status: 401 })
  const supabase = await getSupabaseServer()
  const { data: can } = await supabase.rpc('can_manage_quizzes')
  if (can !== true) return NextResponse.json({ ok: false, error: 'You don\'t have access to manage quizzes.' }, { status: 403 })

  const body = await request.json().catch(() => null) as { step?: string; path?: string; title?: string; topic?: string; tags?: string; name?: string } | null
  const admin = getSupabaseAdmin()

  if (body?.step === 'prepare') {
    const path = `${crypto.randomUUID()}.pdf`
    const { data, error } = await admin.storage.from('quiz-sources').createSignedUploadUrl(path)
    if (error || !data) { console.error('signed upload failed', error?.message); return fail('Could not start the upload. Try again.') }
    return NextResponse.json({ ok: true, path, token: data.token })
  }

  if (body?.step !== 'process') return fail('Unknown request.')
  const path = String(body.path ?? '')
  const title = String(body.title ?? '').trim()
  if (!/^[0-9a-f-]{36}\.pdf$/i.test(path)) return fail('Unknown file.')
  if (title.length < 2) return fail('Give the source a title.')

  const dl = await admin.storage.from('quiz-sources').download(path)
  if (dl.error || !dl.data) return fail('The upload did not arrive. Try again.')
  const bytes = new Uint8Array(await dl.data.arrayBuffer())
  const discard = () => admin.storage.from('quiz-sources').remove([path])
  if (bytes.length > MAX_UPLOAD_BYTES) { await discard(); return fail('That PDF is over 5 MB. Split it, or paste the text instead.') }
  if (String.fromCharCode(...bytes.slice(0, 5)) !== '%PDF-') { await discard(); return fail('That doesn\'t look like a PDF file.') }

  // Best reading first: Gemini reads the pages like a person (fixes odd fonts / Bangla, handles scans).
  // If it isn't available, fall back to plain text extraction.
  let text = ''
  let how = 'gemini'
  const g = await transcribePdfWithGemini(bytes)
  if (g.ok) text = tidyText(g.text)
  else {
    how = 'basic'
    try {
      const pdf = await getDocumentProxy(bytes.slice())
      const out = await extractText(pdf, { mergePages: true })
      text = tidyText(Array.isArray(out.text) ? out.text.join('\n') : out.text)
    } catch (err) {
      console.error('PDF extraction failed', err instanceof Error ? err.message : err)
    }
  }
  if (text.length < 100) { await discard(); return fail('No readable text found in this PDF. Paste the text instead.') }
  const truncated = text.length > MAX_SOURCE_CHARS
  if (truncated) text = text.slice(0, MAX_SOURCE_CHARS)

  const id = crypto.randomUUID()
  const { error } = await supabase.from('quiz_sources').insert({
    id, title, kind: 'pdf', topic: String(body.topic ?? '').trim() || null, tags: parseTags(String(body.tags ?? '')),
    body_text: text, original_path: path, original_name: String(body.name ?? 'file.pdf').slice(0, 200), created_by: user.profile.id,
  })
  if (error) { await discard(); return fail(`Something went wrong: ${error.message}`) }
  await writeAuditLogs([{ actor_id: user.profile.id, action: 'quiz.source_created', table_name: 'quiz_sources', record_id: id, after_data: { kind: 'pdf', name: body.name, read_with: how } }])
  return NextResponse.json({ ok: true, id, truncated, readWith: how })
}
