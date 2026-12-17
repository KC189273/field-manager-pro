import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { query, queryOne } from '@/lib/db'
import { getOrgFilter } from '@/lib/org'

export async function GET(req: NextRequest) {
  const session = await getSession()
  if (!session || session.role !== 'developer') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  try {
  const orgFilter = await getOrgFilter(session)
  const orgId = orgFilter.orgId

  // ── User metrics ──
  const totalUsers = await queryOne<{ total: number; active: number }>(`
    SELECT
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE is_active = TRUE)::int AS active
    FROM users
    ${orgId ? `WHERE org_id = '${orgId.replace(/'/g, "''")}'` : ''}
  `)

  const usersByRole = await query<{ role: string; count: number }>(`
    SELECT role, COUNT(*)::int AS count
    FROM users
    WHERE is_active = TRUE
    ${orgId ? `AND org_id = '${orgId.replace(/'/g, "''")}'` : ''}
    GROUP BY role ORDER BY count DESC
  `)

  // User growth (monthly)
  const userGrowth = await query<{ month: string; count: number }>(`
    SELECT TO_CHAR(created_at, 'YYYY-MM') AS month, COUNT(*)::int AS count
    FROM users
    ${orgId ? `WHERE org_id = '${orgId.replace(/'/g, "''")}'` : ''}
    GROUP BY month ORDER BY month
  `)

  // ── Active users (DAU/WAU/MAU from analytics_events) ──
  const activeUsers = await queryOne<{ dau: number; wau: number; mau: number }>(`
    SELECT
      COUNT(DISTINCT user_id) FILTER (WHERE created_at >= CURRENT_DATE)::int AS dau,
      COUNT(DISTINCT user_id) FILTER (WHERE created_at >= CURRENT_DATE - INTERVAL '7 days')::int AS wau,
      COUNT(DISTINCT user_id) FILTER (WHERE created_at >= CURRENT_DATE - INTERVAL '30 days')::int AS mau
    FROM analytics_events
    ${orgId ? `WHERE org_id = '${orgId.replace(/'/g, "''")}'` : ''}
  `)

  // ── Feature usage (top pages from analytics) ──
  const featureUsage = await query<{ feature: string; users: number; views: number }>(`
    SELECT
      event_name AS feature,
      COUNT(DISTINCT user_id)::int AS users,
      COUNT(*)::int AS views
    FROM analytics_events
    WHERE event_type = 'page_view'
      AND created_at >= CURRENT_DATE - INTERVAL '30 days'
      ${orgId ? `AND org_id = '${orgId.replace(/'/g, "''")}'` : ''}
    GROUP BY event_name
    ORDER BY views DESC
    LIMIT 20
  `)

  // ── Operational metrics ──
  // Note: shifts table has no org_id column — count all shifts
  const ops = await queryOne<{
    total_visits: number
    total_shifts: number
    total_conversations: number
    total_escalations: number
    coaching_this_month: number
  }>(`
    SELECT
      (SELECT COUNT(*)::int FROM dm_store_visits ${orgId ? `WHERE org_id = '${orgId.replace(/'/g, "''")}'` : ''}) AS total_visits,
      (SELECT COUNT(*)::int FROM shifts) AS total_shifts,
      (SELECT COUNT(*)::int FROM support_conversations ${orgId ? `WHERE org_id = '${orgId.replace(/'/g, "''")}'` : ''}) AS total_conversations,
      (SELECT COUNT(*)::int FROM support_conversations WHERE status = 'escalated' ${orgId ? `AND org_id = '${orgId.replace(/'/g, "''")}'` : ''}) AS total_escalations,
      (SELECT COUNT(*)::int FROM dm_store_visits WHERE submitted_at >= DATE_TRUNC('month', CURRENT_DATE) ${orgId ? `AND org_id = '${orgId.replace(/'/g, "''")}'` : ''}) AS coaching_this_month
  `)

  // ── AI stats ──
  const aiStats = await queryOne<{ total_convs: number; resolved: number; escalated: number; avg_turns: number }>(`
    SELECT
      COUNT(*)::int AS total_convs,
      COUNT(*) FILTER (WHERE status = 'resolved')::int AS resolved,
      COUNT(*) FILTER (WHERE status = 'escalated')::int AS escalated,
      ROUND(AVG(turn_count))::int AS avg_turns
    FROM support_conversations
    ${orgId ? `WHERE org_id = '${orgId.replace(/'/g, "''")}'` : ''}
  `)

  // ── Memory system stats ──
  const memoryStats = await queryOne<{ total_memories: number; users_with_memories: number }>(`
    SELECT
      COUNT(*)::int AS total_memories,
      COUNT(DISTINCT user_id)::int AS users_with_memories
    FROM user_memories
  `)

  // ── Changelog stats (features shipped) ──
  const featuresShipped = await query<{ month: string; count: number }>(`
    SELECT TO_CHAR(change_date, 'YYYY-MM') AS month, COUNT(*)::int AS count
    FROM app_changelog
    GROUP BY month ORDER BY month
  `)

  const totalFeatures = await queryOne<{ count: number }>(`SELECT COUNT(*)::int AS count FROM app_changelog`)

  // ── Daily active trend (last 30 days) ──
  const dailyActive = await query<{ day: string; count: number }>(`
    SELECT created_at::date::text AS day, COUNT(DISTINCT user_id)::int AS count
    FROM analytics_events
    WHERE created_at >= CURRENT_DATE - INTERVAL '30 days'
    ${orgId ? `AND org_id = '${orgId.replace(/'/g, "''")}'` : ''}
    GROUP BY day ORDER BY day
  `)

  return NextResponse.json({
    totalUsers,
    usersByRole,
    userGrowth,
    activeUsers,
    featureUsage,
    ops,
    aiStats,
    memoryStats,
    featuresShipped,
    totalFeatures: totalFeatures?.count ?? 0,
    dailyActive,
  })
  } catch (err) {
    console.error('Analytics report error:', err)
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}

// POST — generate AI investor email
export async function POST(req: NextRequest) {
  const session = await getSession()
  if (!session || session.role !== 'developer') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  // Gather all the same data
  const reportRes = await fetch(new URL('/api/analytics/report', req.url), {
    headers: { cookie: req.headers.get('cookie') || '' },
  })
  const data = await reportRes.json()

  const Anthropic = (await import('@anthropic-ai/sdk')).default
  const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! })

  const response = await anthropic.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 2048,
    system: `You write professional, compelling investor update emails for a SaaS startup called Field Manager Pro — a field team management platform for wireless retail. Write in Shaun Gephart's voice: confident, data-driven, conversational but professional. Use specific numbers from the data. Include a "From → To" growth narrative section. Format as clean HTML email with inline styles. Use a modern, clean design with subtle purple (#7c3aed) accents. No images — text and numbers only.`,
    messages: [{
      role: 'user',
      content: `Generate an investor update email using this data:\n\n${JSON.stringify(data, null, 2)}\n\nToday's date: ${new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}\n\nInclude sections:\n1. Key Metrics Snapshot (current numbers)\n2. From → To Story (how we started vs where we are now)\n3. Product Velocity (features shipped, AI capabilities)\n4. User Engagement (most used features, AI assistant stats)\n5. What's Next (forward-looking — neural memory system just launched, analytics dashboard, brain visualization)\n\nMake it compelling but honest. Real numbers, real story.`
    }],
  })

  const html = response.content.filter(b => b.type === 'text').map(b => b.text).join('')

  return NextResponse.json({ html })
}
