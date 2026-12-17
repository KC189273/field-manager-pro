import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { query, queryOne } from '@/lib/db'
import { getOrgFilter } from '@/lib/org'

// GET — load all users as brain nodes + their relationships + memory counts
export async function GET(req: NextRequest) {
  const session = await getSession()
  if (!session || session.role !== 'developer') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  try {
  const orgFilter = await getOrgFilter(session)
  const orgId = orgFilter.orgId

  // Inline org filter to avoid prepared statement issues with pooler
  const orgWhere = orgId ? ` AND u.org_id = '${orgId.replace(/'/g, "''")}'` : ''

  // Get all active users with memory counts, conversation counts, and last activity
  const nodes = await query<{
    id: string
    full_name: string
    role: string
    manager_id: string | null
    memory_count: number
    conversation_count: number
    last_active: string | null
  }>(`
    SELECT
      u.id,
      u.full_name,
      u.role,
      u.manager_id,
      COALESCE(m.cnt, 0)::int AS memory_count,
      COALESCE(c.cnt, 0)::int AS conversation_count,
      COALESCE(c.last_conv, ae.last_event)::text AS last_active
    FROM users u
    LEFT JOIN (
      SELECT user_id, COUNT(*) AS cnt FROM user_memories GROUP BY user_id
    ) m ON m.user_id = u.id
    LEFT JOIN (
      SELECT user_id, COUNT(*) AS cnt, MAX(created_at) AS last_conv FROM support_conversations GROUP BY user_id
    ) c ON c.user_id = u.id
    LEFT JOIN (
      SELECT user_id, MAX(created_at) AS last_event FROM analytics_events GROUP BY user_id
    ) ae ON ae.user_id = u.id
    WHERE u.is_active = TRUE
      AND (u.is_hidden = FALSE OR u.is_hidden IS NULL)
      ${orgWhere}
    ORDER BY u.full_name
  `)

  // Build edges from manager relationships
  const edges = nodes
    .filter(n => n.manager_id)
    .map(n => ({ source: n.manager_id, target: n.id }))

  return NextResponse.json({ nodes, edges })
  } catch (err) {
    console.error('Brain API error:', err)
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}

// GET /api/brain?userId=xxx — load a specific user's memory bank
export async function POST(req: NextRequest) {
  const session = await getSession()
  if (!session || session.role !== 'developer') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { userId } = await req.json()
  if (!userId) return NextResponse.json({ error: 'userId required' }, { status: 400 })

  const user = await queryOne<{ id: string; full_name: string; role: string; email: string }>(`
    SELECT id, full_name, role, email FROM users WHERE id = $1
  `, [userId])
  if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 })

  const memories = await query<{
    id: string
    memory_type: string
    content: string
    importance: number
    created_at: string
    last_referenced: string
  }>(`
    SELECT id, memory_type, content, importance, created_at::text, last_referenced::text
    FROM user_memories WHERE user_id = $1
    ORDER BY importance DESC, last_referenced DESC
  `, [userId])

  const conversations = await query<{
    id: string
    status: string
    turn_count: number
    created_at: string
    resolved_at: string | null
  }>(`
    SELECT id, status, turn_count, created_at::text, resolved_at::text
    FROM support_conversations WHERE user_id = $1
    ORDER BY created_at DESC LIMIT 20
  `, [userId])

  const patterns = await query<{
    pattern_type: string
    pattern_key: string
    pattern_value: unknown
    confidence: number
  }>(`
    SELECT pattern_type, pattern_key, pattern_value, confidence
    FROM user_behavior_patterns WHERE user_id = $1
    ORDER BY confidence DESC
  `, [userId])

  // Recent analytics
  const recentActivity = await query<{ event_name: string; count: number }>(`
    SELECT event_name, COUNT(*)::int AS count
    FROM analytics_events
    WHERE user_id = $1 AND created_at >= NOW() - INTERVAL '30 days'
    GROUP BY event_name
    ORDER BY count DESC
    LIMIT 15
  `, [userId])

  return NextResponse.json({
    user,
    memories,
    conversations,
    patterns,
    recentActivity,
  })
}
