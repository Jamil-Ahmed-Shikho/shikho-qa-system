// ============================================================
// SHIKHO QA SYSTEM — a fatal error's incident time range, formatted the
// same way everywhere it's shown: the scorecard (while marking), the
// result views, and the audit-result email. Pure, no DOM.
// ============================================================

/** Whole seconds -> "M:SS" (or "H:MM:SS" once it reaches an hour). */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const two = (n: number) => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${two(m)}:${two(sec)}` : `${m}:${two(sec)}`
}

/**
 * Parses "M:SS", "MM:SS" or "H:MM:SS" (lenient about digit counts) into
 * whole seconds. `null` when it doesn't look like a clock time, so the
 * caller can tell "not filled in yet" apart from "typed something odd".
 */
export function parseClock(text: string): number | null {
  const trimmed = text.trim()
  if (!trimmed) return null
  const parts = trimmed.split(':').map((p) => p.trim())
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => !/^\d{1,2}$/.test(p))) return null
  const nums = parts.map(Number)
  const [h, m, sec] = nums.length === 3 ? nums : [0, nums[0], nums[1]]
  if (m > 59 || sec > 59) return null
  return h * 3600 + m * 60 + sec
}

/** "3:35–6:35" for a known range, or null when either end is missing. */
export function formatIncidentRange(startSeconds: number | null, endSeconds: number | null): string | null {
  if (startSeconds === null || endSeconds === null) return null
  return `${formatClock(startSeconds)}–${formatClock(endSeconds)}`
}
