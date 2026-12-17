import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { query } from '@/lib/db'

// POST — log analytics events (batched)
export async function POST(req: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { events } = await req.json() as { events: { event_type: string; event_name: string; metadata?: Record<string, unknown> }[] }
  if (!events?.length) return NextResponse.json({ ok: true })

  // Cap batch size
  const batch = events.slice(0, 20)

  const values: string[] = []
  for (const e of batch) {
    const orgId = session.org_id ? `'${(session.org_id as string).replace(/'/g, "''")}'` : 'NULL'
    const meta = e.metadata ? `'${JSON.stringify(e.metadata).replace(/'/g, "''")}'::jsonb` : "'{}'::jsonb"
    values.push(`(${orgId}, '${session.id.replace(/'/g, "''")}', '${(session.role || '').replace(/'/g, "''")}', '${(e.event_type || '').replace(/'/g, "''")}', '${(e.event_name || '').replace(/'/g, "''")}', ${meta})`)
  }

  await query(`INSERT INTO analytics_events (org_id, user_id, user_role, event_type, event_name, metadata) VALUES ${values.join(', ')}`)

  return NextResponse.json({ ok: true })
}
