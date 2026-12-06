#!/usr/bin/env node
// ============================================================
// SHIKHO SALES EXCELLENCE PORTAL
// One-time catch-up: fill agent_revenue_transactions.purchase_type (schema_124)
// on every ALREADY-STORED historical row.
//
// Why a separate script rather than just re-running backfill-revenue.mjs:
// that script's stop rule is "N consecutive pages older than (today - 12
// months)". A year has passed since the original backfill (Sept 2025), so
// today's 12-month cutoff has rolled forward past part of what's already
// stored (watermark 2025-09-04) — a literal re-run would stop early and
// leave the oldest ~3 months of rows with purchase_type still null. This
// script has no date cutoff at all: it walks the id cursor from the
// newest live event down past the LOWEST crm_event_id already in the
// table (the table itself defines the target range, not a rolling date).
//
// Every write is the SAME full-row upsert backfill-revenue.mjs uses
// (mapEventToRow, keyed on crm_event_id) — so this also refreshes
// last_seen_at / missing_from_crm_since (schema_023) and would pick up
// any newly-matchable agent for an owner that resolved since the
// original run. Nothing about matching changes; it's a resync, not a
// different write path.
//
//   node --env-file=.env.local scripts/backfill-purchase-type.mjs --pages=1 --page-limit=10
//     Dry run, no writes.
//   node --env-file=.env.local scripts/backfill-purchase-type.mjs --live
//     The real run.
// ============================================================

import { createClient } from '@supabase/supabase-js'
import { mapEventToRow, leadOwnerIdOf, crmTimestamp } from './lib/revenue-mapping.mjs'

const args = new Map(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=')
    return [k, v ?? true]
  })
)
const LIVE = args.has('live')
const PAGE_CAP = args.has('pages') ? Number(args.get('pages')) : Infinity
const REQUEST_DELAY_MS = args.has('delay-ms') ? Number(args.get('delay-ms')) : 800
const PAGE_LIMIT = args.has('page-limit') ? Number(args.get('page-limit')) : LIVE ? 500 : 10
const EVENT_TYPES = 'shikho_purchase_completed,installment_enrollment'
// Same margin backfill-revenue.mjs uses on resume — ids don't track creation
// time exactly (back-dated events), so stop a bit below the known floor,
// not exactly at it.
const ID_FLOOR_OVERLAP = 400000

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function requireEnv(name) {
  const v = process.env[name]
  if (!v) throw new Error(`Missing required env var: ${name}`)
  return v
}

const CRM_API_BASE = requireEnv('CRM_API_BASE').replace(/\/$/, '').replace(/\/api\/v1$/, '')
const CRM_BEARER_TOKEN = requireEnv('CRM_BEARER_TOKEN')
const supabase = createClient(requireEnv('NEXT_PUBLIC_SUPABASE_URL'), requireEnv('SUPABASE_SERVICE_ROLE_KEY'), {
  auth: { persistSession: false },
})

function buildLogRefId(now = Date.now()) {
  return `shikho-qa-ptbackfill-${now}`
}

async function crmFetch(path, attempt = 1) {
  try {
    const res = await fetch(`${CRM_API_BASE}/api/v1${path}`, {
      headers: {
        Authorization: `Bearer ${CRM_BEARER_TOKEN}`,
        Accept: 'application/json',
        'X-Log-Ref-Id': buildLogRefId(),
      },
      signal: AbortSignal.timeout(30000),
    })
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      const err = new Error(`CRM API ${res.status} on ${path}: ${body.slice(0, 300)}`)
      err.transient = res.status >= 500
      throw err
    }
    return await res.json()
  } catch (err) {
    const transient = err.transient === undefined ? true : err.transient
    if (transient && attempt < 4) {
      const wait = attempt * 5000
      console.warn(`  CRM request failed (${err.message}) — retry ${attempt}/3 in ${wait / 1000}s`)
      await sleep(wait)
      return crmFetch(path, attempt + 1)
    }
    throw err
  }
}

async function getEventsBeforeId(beforeId) {
  const filter = beforeId ? `;id:${beforeId}` : ''
  const cond = beforeId ? ';id:<' : ''
  const q =
    `?search=type:${EVENT_TYPES}${filter}` +
    `&conditions=type:in${cond}&join=and&page=1&limit=${PAGE_LIMIT}` +
    `&orderBy=id&sortedBy=desc`
  const body = await crmFetch(`/events${q}`)
  return body.data ?? []
}

async function getCrmUserEmail(crmUserId) {
  try {
    const raw = await crmFetch(`/users/${crmUserId}`)
    return typeof raw?.email === 'string' && raw.email.trim() ? raw.email.trim().toLowerCase() : null
  } catch (err) {
    console.error('  CRM user lookup failed for', crmUserId, ':', err.message)
    return null
  }
}

const matchCache = new Map()
async function resolveAgentId(leadOwnerId) {
  if (matchCache.has(leadOwnerId)) return matchCache.get(leadOwnerId)
  const { data: byCrmId } = await supabase.from('users').select('id').eq('crm_agent_id', leadOwnerId).maybeSingle()
  if (byCrmId) {
    matchCache.set(leadOwnerId, byCrmId.id)
    return byCrmId.id
  }
  await sleep(REQUEST_DELAY_MS)
  const email = await getCrmUserEmail(leadOwnerId)
  if (!email) {
    matchCache.set(leadOwnerId, null)
    return null
  }
  const { data: byEmail } = await supabase.from('users').select('id, crm_agent_id').eq('email', email).maybeSingle()
  if (!byEmail) {
    matchCache.set(leadOwnerId, null)
    return null
  }
  if (byEmail.crm_agent_id === null && LIVE) {
    await supabase.from('users').update({ crm_agent_id: leadOwnerId }).eq('id', byEmail.id).is('crm_agent_id', null)
  }
  matchCache.set(leadOwnerId, byEmail.id)
  return byEmail.id
}

async function buildRow(event) {
  const leadOwnerId = leadOwnerIdOf(event)
  const agentId = leadOwnerId !== null && leadOwnerId !== undefined ? await resolveAgentId(leadOwnerId) : null
  const result = mapEventToRow(event, agentId)
  if (result.skipped) {
    console.warn('  skipping event', event.id, '-', result.skipped)
    return null
  }
  return result.row
}

async function main() {
  console.log(LIVE ? '=== LIVE RUN — writing to Supabase ===' : '=== DRY RUN — no writes ===')
  console.log('page cap this invocation:', PAGE_CAP === Infinity ? '(none — runs to completion)' : PAGE_CAP)
  console.log('request delay:', REQUEST_DELAY_MS, 'ms')

  let cursor = args.has('before-id') ? Number(args.get('before-id')) : null

  const { data: lowest, error: lowErr } = await supabase
    .from('agent_revenue_transactions')
    .select('crm_event_id')
    .order('crm_event_id', { ascending: true })
    .limit(1)
  if (lowErr) throw new Error(`Reading the floor failed: ${lowErr.message}`)
  const floor = lowest?.length ? Number(lowest[0].crm_event_id) - ID_FLOOR_OVERLAP : 0
  console.log(`target floor: events with id < ${floor} are out of the already-stored range — stopping there`)
  console.log(cursor ? `starting from events with id < ${cursor}` : 'starting from the newest live event')

  let totalEvents = 0, totalWritten = 0, totalMatched = 0, totalSkipped = 0, totalFilled = 0, pagesThisRun = 0, page = 0

  while (pagesThisRun < PAGE_CAP) {
    const events = await getEventsBeforeId(cursor)
    pagesThisRun++
    page = pagesThisRun
    if (events.length === 0) {
      console.log(`request ${page}: empty — reached the end of the CRM's event history`)
      break
    }

    const rows = []
    for (const event of events) {
      totalEvents++
      const row = await buildRow(event)
      if (row) {
        rows.push(row)
        if (row.agent_id) totalMatched++
        if (row.purchase_type) totalFilled++
      } else {
        totalSkipped++
      }
    }

    if (LIVE && rows.length > 0) {
      const { error } = await supabase.from('agent_revenue_transactions').upsert(rows, { onConflict: 'crm_event_id' })
      if (error) throw new Error(`Upsert failed on page ${page}: ${error.message}`)
    }
    totalWritten += rows.length

    const dates = events.map((e) => crmTimestamp(e.created_at)).filter(Boolean).sort()
    const oldestOnPage = dates[0]
    const newestOnPage = dates[dates.length - 1]
    const nextCursor = Math.min(...events.map((e) => Number(e.id)))
    console.log(
      `page ${page}: ${events.length} events, created ${oldestOnPage?.slice(0, 10)}..${newestOnPage?.slice(0, 10)}` +
        ` — ${rows.length} ${LIVE ? 'written' : 'would write'}, ${totalFilled} with a purchase_type so far, next id < ${nextCursor}`
    )

    if (nextCursor < floor) {
      console.log(`request ${page}: next cursor (${nextCursor}) is below the stored floor (${floor}) — done`)
      break
    }
    if (cursor && nextCursor >= cursor) {
      throw new Error(`Cursor did not advance (id ${cursor} -> ${nextCursor}). Stopping instead of looping the CRM.`)
    }
    cursor = nextCursor
    await sleep(REQUEST_DELAY_MS)
  }

  console.log('\n=== summary ===')
  console.log('pages fetched this invocation:', pagesThisRun)
  console.log('events seen:', totalEvents)
  console.log(LIVE ? 'rows written:' : 'rows that WOULD be written:', totalWritten)
  console.log('matched to an agent:', totalMatched)
  console.log('carried a purchase_type:', totalFilled)
  console.log('skipped (bad data):', totalSkipped)
  if (!LIVE) console.log('\nThis was a dry run — nothing was written. Pass --live to write for real.')
}

main().catch((err) => {
  console.error('\nFATAL:', err.message)
  process.exit(1)
})
