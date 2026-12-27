// Pure rules for the agent-wise quiz view. Weeks are sales weeks (Saturday–Friday); a missed quiz
// counts as 0, the same as the leaderboard.
import { agentDays, type TrendRow } from './trend'

export type WrongAnswer = {
  agent_id: string
  day: string
  quiz: string
  question_id: string
  question: string
  topic: string | null
  chosen: string | null
  correct: string
}

export type WeekStat = { score: number; taken: number; days: number } | null

export type AgentQuizRow = {
  agentId: string
  name: string
  tl: string
  tlKey: string
  lastWeek: WeekStat
  thisWeek: WeekStat
  delta: number | null
  wrong: number
}

export function agentQuizRows(rows: TrendRow[], wrong: WrongAnswer[], thisWeekStart: string): AgentQuizRow[] {
  const people = new Map<string, TrendRow>()
  // Rows arrive oldest first, so the last one carries the agent's latest Team Lead.
  for (const r of rows) people.set(r.agent_id, r)
  const days = agentDays(rows)
  const week = (agentId: string, current: boolean): WeekStat => {
    const list = days.filter((d) => d.agent_id === agentId && (d.day >= thisWeekStart) === current)
    if (!list.length) return null
    return {
      score: list.reduce((a, d) => a + (d.pct ?? 0), 0) / list.length,
      taken: list.filter((d) => d.attended).length,
      days: list.length,
    }
  }
  const wrongCount = new Map<string, number>()
  for (const w of wrong) wrongCount.set(w.agent_id, (wrongCount.get(w.agent_id) ?? 0) + 1)

  return [...people.values()]
    .map((p) => {
      const lastWeek = week(p.agent_id, false)
      const thisWeek = week(p.agent_id, true)
      return {
        agentId: p.agent_id,
        name: p.name,
        tl: p.tl,
        tlKey: p.tl_id ?? 'none',
        lastWeek,
        thisWeek,
        delta: lastWeek && thisWeek ? thisWeek.score - lastWeek.score : null,
        wrong: wrongCount.get(p.agent_id) ?? 0,
      }
    })
    // Who needs help first: lowest score in the latest week they have.
    .sort((a, b) => (a.thisWeek ?? a.lastWeek)!.score - (b.thisWeek ?? b.lastWeek)!.score || a.name.localeCompare(b.name))
}

export type HardQuestion = { id: string; question: string; topic: string | null; correct: string; agents: number; times: number }

export function hardestQuestions(wrong: WrongAnswer[], limit: number): HardQuestion[] {
  const map = new Map<string, { w: WrongAnswer; agents: Set<string>; times: number }>()
  for (const w of wrong) {
    const e = map.get(w.question_id) ?? { w, agents: new Set<string>(), times: 0 }
    e.agents.add(w.agent_id)
    e.times += 1
    map.set(w.question_id, e)
  }
  return [...map.values()]
    .map(({ w, agents, times }) => ({ id: w.question_id, question: w.question, topic: w.topic, correct: w.correct, agents: agents.size, times }))
    .sort((a, b) => b.agents - a.agents || b.times - a.times || a.question.localeCompare(b.question))
    .slice(0, limit)
}
