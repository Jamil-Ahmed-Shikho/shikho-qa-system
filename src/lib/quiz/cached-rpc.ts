import 'server-only'
import { unstable_cache } from 'next/cache'
import { createClient } from '@supabase/supabase-js'
import { getSupabaseServer } from '@/lib/supabase/server'

/** Leaderboards are recalculated at most once every 5 minutes (not on every page open). */
export const LEADERBOARD_CACHE_SECONDS = 300

/**
 * Run a database function as the signed-in person, but remember the answer for 5 minutes.
 * The function still runs with THEIR session (so the database decides what they may see);
 * `keyParts` must say whose answer it is — add the person's id when the answer differs per person.
 */
export async function cachedRpc<T>(
  keyParts: string[],
  fn: string,
  args: Record<string, unknown>,
  perPerson: boolean,
): Promise<{ rows: T[]; myAuthId: string | null }> {
  const supabase = await getSupabaseServer()
  const { data: { session } } = await supabase.auth.getSession()
  const token = session?.access_token
  if (!token) throw new Error('Not signed in.')
  const myAuthId = session.user?.id ?? null
  const key = ['rpc', fn, ...keyParts, ...(perPerson ? [myAuthId ?? 'none'] : [])]
  const run = unstable_cache(
    async () => {
      // Created inside the cached function on purpose: the token is only used when it has to recalculate.
      const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
        global: { headers: { Authorization: `Bearer ${token}` } },
        auth: { persistSession: false, autoRefreshToken: false },
      })
      const { data, error } = await client.rpc(fn, args)
      if (error) throw new Error(error.message)
      return (data ?? []) as T[]
    },
    key,
    { revalidate: LEADERBOARD_CACHE_SECONDS },
  )
  return { rows: await run(), myAuthId }
}
