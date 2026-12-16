'use client'

import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { saveQuizAction } from '@/lib/quiz/actions'
import { QUIZ_SITES, type QuizInput, type QuizQuestion } from '@/lib/quiz/types'
import { TEAM_NAMES } from '@/types/database.types'
import { card, errorBox, input, label, primaryBtn } from './ui'

interface Props {
  initial: QuizInput
  approved: QuizQuestion[]
  teamLeads: { id: string; name: string; team_name: string | null }[]
}

function toggle<T>(list: T[], v: T): T[] { return list.includes(v) ? list.filter((x) => x !== v) : [...list, v] }

export function QuizForm({ initial, approved, teamLeads }: Props) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [f, setF] = useState<QuizInput>(initial)
  const [error, setError] = useState<string | null>(null)
  const [showAllLang, setShowAllLang] = useState(false)

  const pool = useMemo(() => approved.filter((q) => showAllLang || q.language === f.language || f.questionIds.includes(q.id)), [approved, f.language, f.questionIds, showAllLang])
  const set = (patch: Partial<QuizInput>) => setF((p) => ({ ...p, ...patch }))
  const usingAgents = f.agentRefs.trim().length > 0

  function save() {
    setError(null)
    start(async () => {
      const r = await saveQuizAction(f)
      if (!r.ok) { setError(r.error); return }
      router.push(`/quizzes/${r.id}`)
      router.refresh()
    })
  }

  const section = (title: string, hint?: string) => (
    <div style={{ marginBottom: '10px' }}>
      <h2 style={{ fontSize: '16px', fontWeight: 600, margin: 0 }}>{title}</h2>
      {hint && <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: '3px 0 0' }}>{hint}</p>}
    </div>
  )

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {error && <div role="alert" style={errorBox}>{error}</div>}

      <div style={card}>
        {section('Basics')}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
          <div style={{ gridColumn: '1 / -1' }}><label style={label} htmlFor="qz-title">Title</label>
            <input id="qz-title" style={input} value={f.title} maxLength={120} placeholder="e.g. Daily Quiz — Class 7 offer" onChange={(e) => set({ title: e.target.value })} /></div>
          <div><label style={label} htmlFor="qz-lang">Language</label>
            <select id="qz-lang" style={input} value={f.language} onChange={(e) => set({ language: e.target.value as 'bn' | 'en' })}><option value="en">English</option><option value="bn">বাংলা (Bangla)</option></select></div>
        </div>
      </div>

      <div style={card}>
        {section('When it is live', 'Agents can START any time inside the window and then get the full time below, even if that runs past the closing time. All times are Dhaka time.')}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
          <div><label style={label} htmlFor="qz-start">Opens</label><input id="qz-start" type="datetime-local" style={input} value={f.windowStart} onChange={(e) => set({ windowStart: e.target.value })} /></div>
          <div><label style={label} htmlFor="qz-end">Closes (last time to start)</label><input id="qz-end" type="datetime-local" style={input} value={f.windowEnd} onChange={(e) => set({ windowEnd: e.target.value })} /></div>
          <div><label style={label} htmlFor="qz-dur">Time per agent (minutes)</label><input id="qz-dur" type="number" min={1} max={60} style={input} value={f.durationMinutes} onChange={(e) => set({ durationMinutes: Number(e.target.value) })} /></div>
          <div><label style={label} htmlFor="qz-count">Questions per agent</label><input id="qz-count" type="number" min={1} max={50} style={input} value={f.questionCount} onChange={(e) => set({ questionCount: Number(e.target.value) })} /></div>
        </div>
      </div>

      <div style={card}>
        {section('Who takes it', 'Only agents with an activated login can take a quiz, so only they are counted. Leave sites and Team Leads empty to include everyone in the chosen teams.')}
        <div style={{ opacity: usingAgents ? 0.45 : 1 }}>
          <div style={label}>Teams</div>
          <label style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '14px', marginBottom: '6px' }}>
            <input type="checkbox" checked={f.allTeams} disabled={usingAgents} onChange={(e) => set({ allTeams: e.target.checked, teamNames: [] })} /> All teams
          </label>
          <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap', marginBottom: '14px' }}>
            {TEAM_NAMES.map((t) => (
              <label key={t} style={{ display: 'flex', gap: '6px', alignItems: 'center', fontSize: '14px', opacity: f.allTeams ? 0.5 : 1 }}>
                <input type="checkbox" disabled={f.allTeams || usingAgents} checked={f.teamNames.includes(t)} onChange={() => set({ teamNames: toggle(f.teamNames, t) })} /> {t}
              </label>
            ))}
          </div>
          <div style={label}>Sites (none ticked = all sites)</div>
          <div style={{ display: 'flex', gap: '14px', marginBottom: '14px' }}>
            {QUIZ_SITES.map((s) => (
              <label key={s} style={{ display: 'flex', gap: '6px', alignItems: 'center', fontSize: '14px' }}>
                <input type="checkbox" disabled={usingAgents} checked={f.siteNames.includes(s)} onChange={() => set({ siteNames: toggle(f.siteNames, s) })} /> {s}
              </label>
            ))}
          </div>
          <div style={label}>Team Leads (none ticked = all Team Leads)</div>
          <div style={{ maxHeight: '160px', overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: '8px 10px', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: '4px 12px', marginBottom: '14px' }}>
            {teamLeads.map((t) => (
              <label key={t.id} style={{ display: 'flex', gap: '6px', alignItems: 'center', fontSize: '13px' }}>
                <input type="checkbox" disabled={usingAgents} checked={f.teamLeaderIds.includes(t.id)} onChange={() => set({ teamLeaderIds: toggle(f.teamLeaderIds, t.id) })} /> {t.name}{t.team_name ? ` · ${t.team_name}` : ''}
              </label>
            ))}
          </div>
        </div>
        <label style={label} htmlFor="qz-agents">Or specific agents only (paste emails or employee IDs, one per line) — overrides the choices above</label>
        <textarea id="qz-agents" rows={3} style={{ ...input, marginBottom: '12px' }} value={f.agentRefs} onChange={(e) => set({ agentRefs: e.target.value })} />
        <label style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '14px' }}>
          <input type="checkbox" checked={f.includeOjt} onChange={(e) => set({ includeOjt: e.target.checked })} /> Include OJT and re-training agents (off = certified agents only)
        </label>
      </div>

      <div style={card}>
        {section('Question pool', `Pick approved questions. Each agent gets ${f.questionCount} of them, chosen so agents under the same Team Lead share as few as possible — so make the pool at least 4× that (${f.questionCount * 4}) if you can.`)}
        <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '10px', fontSize: '13px' }}>
          <b>{f.questionIds.length} selected</b>
          <button type="button" style={{ background: 'none', border: 'none', color: 'var(--brand)', cursor: 'pointer', fontSize: '13px' }} onClick={() => set({ questionIds: Array.from(new Set([...f.questionIds, ...pool.map((q) => q.id)])) })}>Select all shown</button>
          <button type="button" style={{ background: 'none', border: 'none', color: 'var(--brand)', cursor: 'pointer', fontSize: '13px' }} onClick={() => set({ questionIds: [] })}>Clear</button>
          <label style={{ display: 'flex', gap: '6px', alignItems: 'center' }}><input type="checkbox" checked={showAllLang} onChange={(e) => setShowAllLang(e.target.checked)} /> Show other-language questions too</label>
        </div>
        {pool.length === 0 && <div style={{ fontSize: '14px', color: 'var(--text-muted)' }}>No approved questions in this language yet. Add and approve some in the Question Bank first.</div>}
        <div style={{ maxHeight: '340px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {pool.map((q) => (
            <label key={q.id} style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', fontSize: '14px', padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', background: f.questionIds.includes(q.id) ? 'var(--brand-light)' : 'transparent' }}>
              <input type="checkbox" style={{ marginTop: '3px' }} checked={f.questionIds.includes(q.id)} onChange={() => set({ questionIds: toggle(f.questionIds, q.id) })} />
              <span style={{ overflowWrap: 'anywhere' }}>{q.question_text}<span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>{q.topic ? `  ·  ${q.topic}` : ''}{q.language !== f.language ? '  ·  other language' : ''}</span></span>
            </label>
          ))}
        </div>
      </div>

      <div><button style={primaryBtn} disabled={pending} onClick={save}>{pending ? 'Saving…' : 'Save draft'}</button></div>
    </div>
  )
}
