// Call Library rules (schema_154). Pure — safe to import from client components.

export const CLIP_MIN_SECONDS = 5
export const CLIP_MAX_SECONDS = 300
export const CLIP_LIFE_DAYS = 60 // from the CALL date — the CRM keeps recordings about 2 months
export const EXPIRING_SOON_DAYS = 14
export const LOW_CLIP_COUNT = 3
export const MONTHLY_CLIP_TARGET = 15
export const NOTE_MAX = 300
/** Counselors' home shows the library only once coaches have filled it this far. */
export const AGENT_CARD_MIN_CLIPS = 10
/** Who can recommend a clip: coaches and admins to anyone, a Team Lead to their own team. */
export const REPORT_ROLES = ['super_admin', 'qa_manager', 'qa_auditor', 'team_lead', 'manager', 'executive']
export const RECOMMENDER_ROLES = ['super_admin', 'qa_manager', 'qa_auditor', 'team_lead']
/** A call is suggested to coaches when its audit scored at least this and it ran long enough to hold a good part. */
export const SUGGEST_MIN_SCORE = 95
export const SUGGEST_MIN_SECONDS = 180
export const SUGGEST_DAYS = 10
export const LIBRARY_CHANNELS = ['Telesales', 'Retention', 'TS3P', 'CX Inbound', 'Engagement']
export const COACH_ROLES = ['super_admin', 'qa_manager', 'qa_auditor']

export function daysLeft(callStartedAt: string, now = Date.now()): number {
  const ends = new Date(callStartedAt).getTime() + CLIP_LIFE_DAYS * 86_400_000
  return Math.max(0, Math.ceil((ends - now) / 86_400_000))
}

export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function parseClock(value: string): number | null {
  const m = value.trim().match(/^(?:(\d{1,3}):)?(\d{1,4})$/)
  if (!m) return null
  const secs = Number(m[2])
  if (m[1] !== undefined && secs > 59) return null
  return (m[1] ? Number(m[1]) * 60 : 0) + secs
}

/** Scorecard items about CRM data entry cannot be heard on a call, so the library leaves them out. */
export function isAudibleParameter(name: string): boolean {
  return !/\bCRM\b|lead stage|documentation/i.test(name)
}

// ── Course names ──────────────────────────────────────────────
// The sales data holds the same course in Bangla and in English. Each is
// translated to one English label so it appears once. Order matters: longer
// phrases first.
const COURSE_WORDS: [RegExp, string][] = [
  [/প্রি\s*টেস্ট \+ টেস্ট পরীক্ষা প্রস্তুতি/g, 'Pre-Test + Test Exam Preparation'],
  [/বার্ষিক পরীক্ষা প্রস্তুতি/g, 'Annual Exam Preparation'],
  [/কমপ্লিট এক্সাম প্রিপারেশন/g, 'Complete Exam Preparation'],
  [/কমপ্লিট প্রিপারেশন/g, 'Complete Preparation'],
  [/বোর্ড প্রিপারেশন/g, 'Board Preparation'],
  [/২য় বর্ষ প্রস্তুতি/g, '2nd Year Preparation'],
  [/বৃত্তি এক্সাম ব্যাচ/g, 'Scholarship Exam Batch'],
  [/লক্ষ্য (জিপিএ|GPA)-[৫5]/g, 'Target GPA-5'],
  [/রিভিশন/g, 'Revision'],
  [/মডেল টেস্ট/g, 'Model Test'],
  [/ব্যবসায় শিক্ষা/g, 'Business Studies'],
  [/বিজ্ঞান/g, 'Science'],
  [/মানবিক/g, 'Humanities'],
  [/কমন/g, 'Common'],
  [/মেডিকেল/g, 'Medical'],
  [/ডেন্টাল/g, 'Dental'],
  [/ইঞ্জিনিয়ারিং/g, 'Engineering'],
  [/ভার্সিটি/g, 'Varsity'],
  [/ঢাবি/g, 'DU'],
  [/গুচ্ছ/g, 'Cluster'],
  [/ম্যাথ/g, 'Math'],
  [/প্রি-/g, 'Pre-'],
  [/ক্লাস/g, 'Class'],
  [/(?<=\s)ক(?=\s|$)/g, 'A'],
  [/(?<=\s)খ(?=\s|$)/g, 'B'],
]

export function courseLabel(raw: string): string {
  let s = raw.normalize('NFC').replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)))
  for (const [from, to] of COURSE_WORDS) {
    s = s.replace(new RegExp(from.source.normalize('NFC').replace('২', '2').replace('৫', '5'), 'g'), to)
  }
  return s.replace(/[’‘]/g, "'").replace(/[–—]/g, '-').replace(/[()]/g, ' ').replace(/'\s+/g, "'").replace(/\s+/g, ' ').trim()
}

function courseKey(label: string): string {
  return label.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
}

const BATCH_CLASS: Record<string, number> = {
  'SSC27': 10, 'SSC28': 10, 'SSC29': 9, 'SSC30': 8, 'SSC31': 7, 'SSC32': 6, 'HSC28': 11, 'HSC27': 12,
}

export function courseClass(label: string): number | null {
  const explicit = label.match(/Class\s*(\d{1,2})/i)
  if (explicit) return Number(explicit[1])
  const batch = label.match(/(SSC|HSC)\s*'?(\d{2})/i)
  return batch ? BATCH_CLASS[`${batch[1].toUpperCase()}${batch[2]}`] ?? null : null
}

/** The CRM's class code ("C9", "C9V2", "C11") → 9, 9, 11. */
export function classFromCode(code: string | null): number | null {
  const m = code?.match(/^C\s*(\d{1,2})/i)
  return m ? Number(m[1]) : null
}

export interface CourseOption { label: string; classNo: number | null; sold7d: number; sold90d: number }

export function mergeCourses(rows: { course_name: string; sold_7d: number; sold_90d: number }[]): CourseOption[] {
  const byKey = new Map<string, CourseOption>()
  for (const r of rows) {
    if (/\btest (hsc|class)\b|report card qa|প্রোডাকশনে|class test/i.test(r.course_name)) continue
    const label = courseLabel(r.course_name)
    const key = courseKey(label)
    const found = byKey.get(key)
    if (found) { found.sold7d += r.sold_7d; found.sold90d += r.sold_90d }
    else byKey.set(key, { label, classNo: courseClass(label), sold7d: r.sold_7d, sold90d: r.sold_90d })
  }
  return [...byKey.values()].sort((a, b) => b.sold7d - a.sold7d || b.sold90d - a.sold90d || a.label.localeCompare(b.label))
}

// ── Recording format ──────────────────────────────────────────
// A clip is a byte range of the MP3, which only works when the bitrate is
// constant. Reads the first frame header; null = not a format we can cut.
export function mp3Layout(head: Uint8Array): { bytesPerSecond: number; dataOffset: number } | null {
  let i = 0
  if (head.length > 10 && head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) {
    i = 10 + ((head[6] << 21) | (head[7] << 14) | (head[8] << 7) | head[9])
  }
  for (; i + 4 <= head.length; i++) {
    if (head[i] !== 0xff || (head[i + 1] & 0xe0) !== 0xe0) continue
    const version = (head[i + 1] >> 3) & 3
    const layer = (head[i + 1] >> 1) & 3
    const table = version === 3
      ? [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
      : [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]
    const kbps = table[head[i + 2] >> 4]
    if (version === 1 || layer !== 1 || !kbps) continue
    return { bytesPerSecond: (kbps * 1000) / 8, dataOffset: i }
  }
  return null
}
