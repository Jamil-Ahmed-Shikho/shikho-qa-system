// Pure: who is invited to which quiz calendar event (one event per Team Lead's group; Google caps guests ~200).

export interface CalendarTarget { agent_id: string; agent_name: string; agent_email: string; tl_id: string | null; tl_name: string | null; tl_email: string | null }
export interface CalendarQuiz { id: string; title: string; windowStartIso: string; windowEndIso: string; durationMinutes: number }

const MAX_GUESTS = 180

/** Splits targets into one group per Team Lead (chunked), each with its de-duplicated guest list. */
export function buildGroups(targets: CalendarTarget[], organizerEmail: string): { key: string; attendees: string[] }[] {
  const byTl = new Map<string, { agents: Set<string>; tl: string | null }>()
  for (const t of targets) {
    const k = t.tl_id ?? 'none'
    const g = byTl.get(k) ?? { agents: new Set<string>(), tl: t.tl_email?.toLowerCase() ?? null }
    g.agents.add(t.agent_email.toLowerCase())
    byTl.set(k, g)
  }
  const out: { key: string; attendees: string[] }[] = []
  for (const [k, g] of byTl) {
    const agents = [...g.agents].filter((e) => e !== organizerEmail.toLowerCase())
    for (let i = 0; i < agents.length; i += MAX_GUESTS) {
      const chunk = agents.slice(i, i + MAX_GUESTS)
      const attendees = g.tl && g.tl !== organizerEmail.toLowerCase() ? [...chunk, g.tl] : chunk
      out.push({ key: `${k}:${i / MAX_GUESTS}`, attendees })
    }
  }
  return out
}

