import { NextResponse } from 'next/server'
import { extractText, getDocumentProxy } from 'unpdf'
import { getAuthUser } from '@/lib/auth/auth.service'
import { getSupabaseAdmin, getSupabaseServer } from '@/lib/supabase/server'
import { writeAuditLogs } from '@/lib/users/audit-log'
import { MAX_SOURCE_CHARS, MAX_UPLOAD_BYTES, parseTags, tidyText } from '@/lib/quiz/sources'

export const maxDuration = 60

export async function POST(request: Request) {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ ok: false, error: 'Please sign in again.' }, { status: 401 })
  const supabase = await getSupabaseServer()
  const { data: can } = await supabase.rpc('can_manage_quizzes')
  if (can !== true) return NextResponse.json({ ok: false, error: 'You don\'t have access to manage quizzes.' }, { status: 403 })

  const form = await request.formData().catch(() => null)
  const file = form?.get('file')
  const title = String(form?.get('title') ?? '').trim()
  if (!(file instanceof File)) return NextResponse.json({ ok: false, error: 'Choose a PDF file.' })
  if (title.length < 2) return NextResponse.json({ ok: false, error: 'Give the source a title.' })
  if (file.size > MAX_UPLOAD_BYTES) return NextResponse.json({ ok: false, error: 'That PDF is over 4 MB. Split it, or paste the text instead.' })

  const bytes = new Uint8Array(await file.arrayBuffer())
  if (String.fromCharCode(...bytes.slice(0, 5)) !== '%PDF-') return NextResponse.json({ ok: false, error: 'That doesn\'t look like a PDF file.' })

  let text = ''
  try {
    const pdf = await getDocumentProxy(bytes.slice())
    const out = await extractText(pdf, { mergePages: true })
    text = tidyText(Array.isArray(out.text) ? out.text.join('\n') : out.text)
  } catch (err) {
    console.error('PDF extraction failed', err instanceof Error ? err.message : err)
    return NextResponse.json({ ok: false, error: 'Could not read that PDF. If it is a scan (pictures of text), paste the text instead.' })
  }
  if (text.length < 100) return NextResponse.json({ ok: false, error: 'No readable text found — this PDF may be scanned images. Paste the text instead.' })
  const truncated = text.length > MAX_SOURCE_CHARS
  if (truncated) text = text.slice(0, MAX_SOURCE_CHARS)

  const id = crypto.randomUUID()
  const path = `${id}.pdf`
  const admin = getSupabaseAdmin()
  const up = await admin.storage.from('quiz-sources').upload(path, bytes, { contentType: 'application/pdf', upsert: false })
  if (up.error) {
    console.error('Source upload failed', up.error.message)
    return NextResponse.json({ ok: false, error: 'Could not store the file. Try again.' })
  }
  const { error } = await supabase.from('quiz_sources').insert({
    id, title, kind: 'pdf', topic: String(form?.get('topic') ?? '').trim() || null, tags: parseTags(String(form?.get('tags') ?? '')),
    body_text: text, original_path: path, original_name: file.name.slice(0, 200), created_by: user.profile.id,
  })
  if (error) {
    await admin.storage.from('quiz-sources').remove([path])
    return NextResponse.json({ ok: false, error: `Something went wrong: ${error.message}` })
  }
  await writeAuditLogs([{ actor_id: user.profile.id, action: 'quiz.source_created', table_name: 'quiz_sources', record_id: id, after_data: { kind: 'pdf', name: file.name } }])
  return NextResponse.json({ ok: true, id, truncated })
}
