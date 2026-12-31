'use client'

import Link from 'next/link'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { createScheduledNowAction, pauseScheduleAction, saveScheduleAction } from '@/lib/quiz/schedule-actions'
import { EMPTY_SCHEDULE, WEEKDAYS, type ScheduleInput, type ScheduleProblem } from '@/lib/quiz/schedule-types'
import { QUIZ_SITES } from '@/lib/quiz/types'
import { TEAM_NAMES } from '@/types/database.types'
import { useUnsavedGuard } from '@/lib/ui/use-unsaved'
import { card, dangerBtn, errorBox, ghostBtn, input, label, Pill, primaryBtn } from './ui'

type Schedule = ScheduleInput & { id: string; active: boolean }
interface Props {
  schedules: Schedule[]
  upcoming: { id: string; title: string; status: string; when: string }[]
  questions: { language: 'bn' | 'en'; topic: string | null }[]
}

function toggle<T>(list: T[], v: T): T[] { return list.includes(v) ? list.filter((x) => x !== v) : [...list, v] }
const check = { display: 'flex', gap: '6px', alignItems: 'center', fontSize: '14px' } as const
const row = { display: 'flex', gap: '14px', flexWrap: 'wrap', marginBottom: '14px' } as const

export function ScheduleManager({ schedules, upcoming, questions }: Props) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [form, setForm] = useState<ScheduleInput | null>(null)
  const [saved, setSaved] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [problems, setProblems] = useState<ScheduleProblem[]>([])
  useUnsavedGuard(form !== null && JSON.stringify(form) !== saved)

  const matching = (s: ScheduleInput) => questions.filter((q) => q.language === s.language && (s.topics.length === 0 || (q.topic !== null && s.topics.includes(q.topic)))).length
  const topicsFor = (language: ScheduleInput['language']) => [...new Set(questions.filter((q) => q.language === language && q.topic).map((q) => q.topic as string))].sort()
  const open = (s: ScheduleInput) => {
    // Ticks left over from archived sources are dropped: they match nothing and have no box to untick.
    const current = new Set(topicsFor(s.language))
    const next = { ...s, topics: s.topics.filter((t) => current.has(t)) }
    const gone = s.topics.length - next.topics.length
    setForm(next); setSaved(JSON.stringify(next)); setError(null)
    setNote(gone ? `${gone} archived topic${gone === 1 ? " was" : "s were"} removed from this schedule. Tick the topics you want before saving (none ticked means any topic).` : null)
  }
  const set = (patch: Partial<ScheduleInput>) => setForm((f) => (f ? { ...f, ...patch } : f))

  function run(fn: () => Promise<{ ok: true; created: number; problems: ScheduleProblem[] } | { ok: false; error: string }>) {
    setError(null); setNote(null); setProblems([])
    start(async () => {
      const r = await fn()
      if (!r.ok) { setError(r.error); return }
      setForm(null)
      setProblems(r.problems)
      setNote(r.created === 0 ? (r.problems.length ? 'Saved, but no quizzes could be created.' : 'Saved. No new quizzes were needed.') : `${r.created} quiz${r.created === 1 ? '' : 'zes'} created for the next 7 days.`)
      router.refresh()
    })
  }

  const topics = form ? topicsFor(form.language) : []

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {error && <div role="alert" style={errorBox}>{error}</div>}
      {note && <div role="status" style={{ fontSize: '14px', fontWeight: 600, color: 'var(--status-green)' }}>{note}</div>}
      {problems.length > 0 && (
        <div role="alert" style={errorBox}>
          Not created:
          <ul style={{ margin: '6px 0 0', paddingLeft: '18px' }}>{problems.slice(0, 8).map((p, i) => <li key={i}>{p.schedule}, {p.date}: {p.problem}</li>)}</ul>
        </div>
      )}

      {schedules.map((s) => {
        const have = matching(s)
        return (
          <div key={s.id} style={card}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
              <div style={{ fontWeight: 600, fontSize: '15px' }}>{s.name}</div>
              <Pill bg={s.active ? '#E5F5EC' : 'var(--surface-1)'} color={s.active ? 'var(--status-green)' : 'var(--text-muted)'}>{s.active ? 'On' : 'Paused'}</Pill>
            </div>
            <div style={{ fontSize: '13px', color: 'var(--text-muted)', margin: '6px 0 10px' }}>
              {WEEKDAYS.filter((d) => s.weekdays.includes(d.dow)).map((d) => d.label).join(', ')} at {s.startTime}, open {s.openMinutes} min · {s.questionCount} questions in {s.durationMinutes} min · {s.teamNames.join(', ')}{s.siteNames.length ? ` (${s.siteNames.join(', ')})` : ''}
            </div>
            {s.active && have < s.questionCount * 4 && (
              <p style={{ fontSize: '13px', color: 'var(--alert)', margin: '0 0 10px' }}>
                Only {have} approved questions match. {have < s.questionCount ? `At least ${s.questionCount} are needed, so no quiz can be created.` : `Add more (${s.questionCount * 4} or more is best) so questions don't repeat.`}
              </p>
            )}
            <div style={{ display: 'flex', gap: '8px' }}>
              <button type="button" style={ghostBtn} disabled={pending} onClick={() => open(s)}>{s.active ? 'Edit' : 'Edit and turn on'}</button>
              {s.active && <button type="button" style={dangerBtn} disabled={pending} onClick={() => {
                if (!confirm('Pause this schedule? Its quizzes that have not opened yet are removed, with their calendar invites.')) return
                setError(null); setNote(null)
                start(async () => {
                  const r = await pauseScheduleAction(s.id)
                  if (!r.ok) { setError(r.error); return }
                  setNote(`Paused. ${r.removed} upcoming quiz${r.removed === 1 ? '' : 'zes'} removed.`)
                  router.refresh()
                })
              }}>Pause</button>}
            </div>
          </div>
        )
      })}

      {!form && (
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <button type="button" style={primaryBtn} onClick={() => open({ ...EMPTY_SCHEDULE })}>+ New schedule</button>
          {schedules.some((s) => s.active) && <button type="button" style={ghostBtn} disabled={pending} onClick={() => run(createScheduledNowAction)}>{pending ? 'Working…' : 'Create missing quizzes now'}</button>}
        </div>
      )}

      {form && (
        <div style={card}>
          <h2 style={{ fontSize: '16px', fontWeight: 600, margin: '0 0 12px' }}>{form.id ? 'Edit schedule' : 'New schedule'}</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '12px', marginBottom: '14px' }}>
            <div><label style={label} htmlFor="sc-name">Name (becomes the quiz title)</label><input id="sc-name" style={input} maxLength={80} placeholder="e.g. Sales Daily Quiz" value={form.name} onChange={(e) => set({ name: e.target.value })} /></div>
            <div><label style={label} htmlFor="sc-lang">Question language</label><select id="sc-lang" style={input} value={form.language} onChange={(e) => set({ language: e.target.value as 'bn' | 'en', topics: [] })}><option value="bn">বাংলা (Bangla)</option><option value="en">English</option></select></div>
            <div><label style={label} htmlFor="sc-time">Opens at (Dhaka time)</label><input id="sc-time" type="time" style={input} value={form.startTime} onChange={(e) => set({ startTime: e.target.value })} /></div>
            <div><label style={label} htmlFor="sc-open">Stays open (minutes)</label><input id="sc-open" type="number" min={5} max={720} style={input} value={form.openMinutes} onChange={(e) => set({ openMinutes: Number(e.target.value) })} /></div>
            <div><label style={label} htmlFor="sc-dur">Time per agent (minutes)</label><input id="sc-dur" type="number" min={1} max={60} style={input} value={form.durationMinutes} onChange={(e) => set({ durationMinutes: Number(e.target.value) })} /></div>
            <div><label style={label} htmlFor="sc-count">Questions per agent</label><input id="sc-count" type="number" min={1} max={50} style={input} value={form.questionCount} onChange={(e) => set({ questionCount: Number(e.target.value) })} /></div>
          </div>
          <div style={label}>Days</div>
          <div style={row}>{WEEKDAYS.map((d) => <label key={d.dow} style={check}><input type="checkbox" checked={form.weekdays.includes(d.dow)} onChange={() => set({ weekdays: toggle(form.weekdays, d.dow) })} /> {d.label}</label>)}</div>
          <div style={label}>Teams</div>
          <div style={row}>{TEAM_NAMES.map((t) => <label key={t} style={check}><input type="checkbox" checked={form.teamNames.includes(t)} onChange={() => set({ teamNames: toggle(form.teamNames, t) })} /> {t}</label>)}</div>
          <div style={label}>Sites (none ticked = all sites)</div>
          <div style={row}>{QUIZ_SITES.map((s) => <label key={s} style={check}><input type="checkbox" checked={form.siteNames.includes(s)} onChange={() => set({ siteNames: toggle(form.siteNames, s) })} /> {s}</label>)}</div>
          <div style={label}>Question topics (none ticked = any topic)</div>
          <div style={{ ...row, maxHeight: '140px', overflowY: 'auto' }}>
            {topics.length === 0 && <span style={{ fontSize: '13px', color: 'var(--text-muted)' }}>No topics on the approved questions in this language.</span>}
            {topics.map((t) => <label key={t} style={check}><input type="checkbox" checked={form.topics.includes(t)} onChange={() => set({ topics: toggle(form.topics, t) })} /> {t}</label>)}
          </div>
          <p style={{ fontSize: '13px', margin: '0 0 10px', color: matching(form) < form.questionCount * 4 ? 'var(--alert)' : 'var(--text-muted)' }}>{matching(form)} approved questions match. {form.questionCount * 4} or more is best.</p>
          <label style={{ ...check, marginBottom: '8px' }}><input type="checkbox" checked={form.includeOjt} onChange={(e) => set({ includeOjt: e.target.checked })} /> Include OJT and re-training agents</label>
          <label style={{ ...check, marginBottom: '14px' }}><input type="checkbox" checked={form.sendInvites} onChange={(e) => set({ sendInvites: e.target.checked })} /> Send Google Calendar invites (one for each day, sent when the quiz is created)</label>
          <div style={{ display: 'flex', gap: '10px' }}>
            <button type="button" style={primaryBtn} disabled={pending} onClick={() => {
              if (!confirm('Save and publish the quizzes for the next 7 days? Agents in these teams will see them.')) return
              run(() => saveScheduleAction(form))
            }}>{pending ? 'Saving…' : 'Save and create quizzes'}</button>
            <button type="button" style={ghostBtn} disabled={pending} onClick={() => setForm(null)}>Close</button>
          </div>
        </div>
      )}

      {upcoming.length > 0 && (
        <div style={card}>
          <h2 style={{ fontSize: '16px', fontWeight: 600, margin: '0 0 6px' }}>Coming up</h2>
          <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: '0 0 8px' }}>Open a quiz to see its questions, move it back to draft to change it, or cancel it.</p>
          {upcoming.map((q) => (
            <div key={q.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', padding: '7px 0', borderTop: '1px solid var(--border)', fontSize: '13.5px' }}>
              <Link href={`/quizzes/${q.id}`} prefetch={false} style={{ color: 'var(--brand)', fontWeight: 600 }}>{q.title}</Link>
              <span style={{ color: 'var(--text-muted)' }}>{q.when}{q.status !== 'published' ? ` · ${q.status}` : ''}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
