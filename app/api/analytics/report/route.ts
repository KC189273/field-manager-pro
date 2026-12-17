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

  // ── User metrics (active only for main counts) ──
  const totalUsers = await queryOne<{ total: number; active: number }>(`
    SELECT
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE is_active = TRUE)::int AS active
    FROM users
    WHERE (is_hidden = FALSE OR is_hidden IS NULL)
    ${orgId ? `AND org_id = '${orgId.replace(/'/g, "''")}'` : ''}
  `)

  const usersByRole = await query<{ role: string; count: number }>(`
    SELECT role, COUNT(*)::int AS count
    FROM users
    WHERE is_active = TRUE AND (is_hidden = FALSE OR is_hidden IS NULL)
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

  // ── Active users (DAU/WAU/MAU from ALL activity: shifts, visits, chats, conversations, tasks, analytics) ──
  const activeUsers = await queryOne<{ dau: number; wau: number; mau: number }>(`
    WITH all_activity AS (
      SELECT user_id, clock_in_at AS ts FROM shifts WHERE clock_in_at IS NOT NULL
      UNION ALL
      SELECT submitted_by_id, submitted_at FROM dm_store_visits WHERE submitted_at IS NOT NULL
      UNION ALL
      SELECT user_id, created_at FROM support_conversations
      UNION ALL
      SELECT sender_id, created_at FROM chat_messages
      UNION ALL
      SELECT created_by, created_at FROM tasks WHERE created_by IS NOT NULL
      UNION ALL
      SELECT user_id, created_at FROM analytics_events
    )
    SELECT
      COUNT(DISTINCT user_id) FILTER (WHERE ts >= CURRENT_DATE)::int AS dau,
      COUNT(DISTINCT user_id) FILTER (WHERE ts >= CURRENT_DATE - INTERVAL '7 days')::int AS wau,
      COUNT(DISTINCT user_id) FILTER (WHERE ts >= CURRENT_DATE - INTERVAL '30 days')::int AS mau
    FROM all_activity
  `)

  // ── Feature usage (top pages from analytics events) ──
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

  // ── Daily active trend (last 90 days from all activity sources) ──
  const dailyActive = await query<{ day: string; count: number }>(`
    WITH all_activity AS (
      SELECT user_id, clock_in_at::date AS d FROM shifts WHERE clock_in_at >= CURRENT_DATE - INTERVAL '90 days'
      UNION ALL
      SELECT submitted_by_id, submitted_at::date FROM dm_store_visits WHERE submitted_at >= CURRENT_DATE - INTERVAL '90 days'
      UNION ALL
      SELECT user_id, created_at::date FROM support_conversations WHERE created_at >= CURRENT_DATE - INTERVAL '90 days'
      UNION ALL
      SELECT sender_id, created_at::date FROM chat_messages WHERE created_at >= CURRENT_DATE - INTERVAL '90 days'
      UNION ALL
      SELECT user_id, created_at::date FROM analytics_events WHERE created_at >= CURRENT_DATE - INTERVAL '90 days'
    )
    SELECT d::text AS day, COUNT(DISTINCT user_id)::int AS count
    FROM all_activity
    WHERE d >= CURRENT_DATE - INTERVAL '90 days'
    GROUP BY d ORDER BY d
  `)

  // ── Weekly active trend (historical, all time) ──
  const weeklyActive = await query<{ week: string; count: number }>(`
    WITH all_activity AS (
      SELECT user_id, DATE_TRUNC('week', clock_in_at)::date AS w FROM shifts WHERE clock_in_at IS NOT NULL
      UNION ALL
      SELECT submitted_by_id, DATE_TRUNC('week', submitted_at)::date FROM dm_store_visits WHERE submitted_at IS NOT NULL
      UNION ALL
      SELECT user_id, DATE_TRUNC('week', created_at)::date FROM support_conversations
      UNION ALL
      SELECT sender_id, DATE_TRUNC('week', created_at)::date FROM chat_messages
    )
    SELECT w::text AS week, COUNT(DISTINCT user_id)::int AS count
    FROM all_activity
    GROUP BY w ORDER BY w
  `)

  // ── Monthly active users (historical) ──
  const monthlyActive = await query<{ month: string; count: number }>(`
    WITH all_activity AS (
      SELECT user_id, DATE_TRUNC('month', clock_in_at) AS m FROM shifts WHERE clock_in_at IS NOT NULL
      UNION ALL
      SELECT submitted_by_id, DATE_TRUNC('month', submitted_at) FROM dm_store_visits WHERE submitted_at IS NOT NULL
      UNION ALL
      SELECT user_id, DATE_TRUNC('month', created_at) FROM support_conversations
      UNION ALL
      SELECT sender_id, DATE_TRUNC('month', created_at) FROM chat_messages
      UNION ALL
      SELECT created_by, DATE_TRUNC('month', created_at) FROM tasks WHERE created_by IS NOT NULL
    )
    SELECT TO_CHAR(m, 'YYYY-MM') AS month, COUNT(DISTINCT user_id)::int AS count
    FROM all_activity
    GROUP BY month ORDER BY month
  `)

  // ── Avg daily shifts (operational engagement) ──
  const avgDailyShifts = await queryOne<{ avg_daily: number }>(`
    SELECT ROUND(AVG(cnt))::int AS avg_daily FROM (
      SELECT clock_in_at::date AS d, COUNT(*)::int AS cnt
      FROM shifts
      WHERE clock_in_at >= CURRENT_DATE - INTERVAL '30 days'
      GROUP BY d
    ) sub
  `)

  // ── Store visit frequency (visits per week, last 12 weeks) ──
  const visitFrequency = await query<{ week: string; count: number }>(`
    SELECT DATE_TRUNC('week', submitted_at)::date::text AS week, COUNT(*)::int AS count
    FROM dm_store_visits
    WHERE submitted_at >= CURRENT_DATE - INTERVAL '84 days'
    ${orgId ? `AND org_id = '${orgId.replace(/'/g, "''")}'` : ''}
    GROUP BY week ORDER BY week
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
    weeklyActive,
    monthlyActive,
    avgDailyShifts: avgDailyShifts?.avg_daily ?? 0,
    visitFrequency,
  })
  } catch (err) {
    console.error('Analytics report error:', err)
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}

// ── Helper: build inline bar chart for email ──
function emailBar(label: string, value: number, maxVal: number, color = '#7c3aed') {
  const pct = maxVal ? Math.round((value / maxVal) * 100) : 0
  return `<tr>
    <td style="padding:4px 8px;font-size:13px;color:#374151;width:140px;white-space:nowrap">${label}</td>
    <td style="padding:4px 8px;width:100%">
      <div style="background:#f3f4f6;border-radius:4px;height:16px;overflow:hidden">
        <div style="background:${color};height:100%;width:${pct}%;border-radius:4px;min-width:2px"></div>
      </div>
    </td>
    <td style="padding:4px 8px;font-size:13px;color:#6b7280;text-align:right;white-space:nowrap;font-family:monospace">${value.toLocaleString()}</td>
  </tr>`
}

function emailStatCard(label: string, value: string | number, color = '#7c3aed') {
  return `<td style="padding:12px;text-align:center;border:1px solid #e5e7eb;border-radius:8px">
    <div style="font-size:28px;font-weight:bold;color:${color};font-family:monospace">${value}</div>
    <div style="font-size:11px;color:#6b7280;text-transform:uppercase;letter-spacing:1px;margin-top:4px">${label}</div>
  </td>`
}

function emailSparkBars(data: { label: string; value: number }[], maxVal: number, color = '#7c3aed') {
  if (!data.length) return '<p style="color:#9ca3af;font-size:13px">No data yet</p>'
  const barW = Math.max(8, Math.floor(400 / data.length))
  const bars = data.map(d => {
    const h = maxVal ? Math.max(2, Math.round((d.value / maxVal) * 80)) : 2
    return `<td style="vertical-align:bottom;padding:0 1px;text-align:center">
      <div style="font-size:9px;color:#9ca3af;margin-bottom:2px">${d.value || ''}</div>
      <div style="width:${barW}px;height:${h}px;background:${color};border-radius:2px 2px 0 0;margin:0 auto"></div>
      <div style="font-size:8px;color:#9ca3af;margin-top:3px;transform:rotate(-45deg);white-space:nowrap">${d.label}</div>
    </td>`
  }).join('')
  return `<table style="border-collapse:collapse"><tr>${bars}</tr></table>`
}

// POST — generate AI investor email
export async function POST(req: NextRequest) {
  const session = await getSession()
  if (!session || session.role !== 'developer') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  try {
  // Gather all the same data
  const reportRes = await fetch(new URL('/api/analytics/report', req.url), {
    headers: { cookie: req.headers.get('cookie') || '' },
  })
  const data = await reportRes.json()
  if (data.error) return NextResponse.json({ error: data.error }, { status: 500 })

  const today = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
  const resolutionRate = data.aiStats?.total_convs
    ? Math.round((data.aiStats.resolved / data.aiStats.total_convs) * 100) : 0

  // ── Ask AI for just the narrative sections ──
  const Anthropic = (await import('@anthropic-ai/sdk')).default
  const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! })

  const aiResponse = await anthropic.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 1500,
    system: `You write investor update narratives for Field Manager Pro, a SaaS field team management platform for wireless retail built by Shaun Gephart. Write in his voice: confident, data-driven, conversational but professional. Output ONLY plain text paragraphs (no HTML, no headers, no markdown). Use specific numbers from the data provided.`,
    messages: [{
      role: 'user',
      content: `Write TWO short paragraphs using this data:\n\n${JSON.stringify(data, null, 2)}\n\nParagraph 1 — "From → To" growth narrative: How the platform started (single developer, idea stage) compared to where it is now. Reference real numbers.\n\nParagraph 2 — "What's Next": Forward-looking section about recent AI capabilities (neural memory system that learns from every user conversation, brain visualization, real-time analytics). Keep it compelling but honest. 3-4 sentences each max.`
    }],
  })

  const aiText = aiResponse.content.filter(b => b.type === 'text').map(b => b.text).join('')
  const paragraphs = aiText.split('\n\n').filter(p => p.trim())
  const growthNarrative = paragraphs[0] || ''
  const whatsNext = paragraphs[1] || paragraphs[0] || ''

  // ── Role labels ──
  const roleMap: Record<string, string> = {
    employee: 'Employees', manager: 'DMs', ops_field_leader: 'Field Leaders',
    ops_manager: 'Ops Managers', owner: 'Owners', sales_director: 'Sales Directors',
    developer: 'Developers', prospect: 'Prospects',
  }

  // ── Build comprehensive HTML email ──
  const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;padding:0;background:#f9fafb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif">
<div style="max-width:640px;margin:0 auto;background:#ffffff">

  <!-- Header -->
  <div style="background:linear-gradient(135deg,#7c3aed,#4f46e5);padding:32px 24px;text-align:center">
    <h1 style="color:#ffffff;margin:0;font-size:22px;font-weight:700">Field Manager Pro</h1>
    <p style="color:#c4b5fd;margin:6px 0 0;font-size:14px">Investor Analytics Report — ${today}</p>
  </div>

  <div style="padding:24px">

    <!-- Growth Narrative -->
    <div style="background:#f5f3ff;border-left:4px solid #7c3aed;padding:16px 20px;border-radius:0 8px 8px 0;margin-bottom:24px">
      <h2 style="margin:0 0 8px;font-size:14px;color:#7c3aed;text-transform:uppercase;letter-spacing:1px">From → To</h2>
      <p style="margin:0;font-size:14px;color:#374151;line-height:1.6">${growthNarrative}</p>
    </div>

    <!-- Key Metrics -->
    <h2 style="font-size:14px;color:#7c3aed;text-transform:uppercase;letter-spacing:1px;margin:24px 0 12px;border-bottom:1px solid #e5e7eb;padding-bottom:8px">Key Metrics</h2>
    <table style="width:100%;border-collapse:separate;border-spacing:8px"><tr>
      ${emailStatCard('Total Users', data.totalUsers?.total ?? 0)}
      ${emailStatCard('Active Users', data.totalUsers?.active ?? 0, '#059669')}
      ${emailStatCard('DAU', data.activeUsers?.dau ?? 0, '#2563eb')}
      ${emailStatCard('MAU', data.activeUsers?.mau ?? 0, '#2563eb')}
    </tr></table>

    <!-- Operational Metrics -->
    <h2 style="font-size:14px;color:#7c3aed;text-transform:uppercase;letter-spacing:1px;margin:24px 0 12px;border-bottom:1px solid #e5e7eb;padding-bottom:8px">Operational Metrics</h2>
    <table style="width:100%;border-collapse:separate;border-spacing:8px"><tr>
      ${emailStatCard('Store Visits', (data.ops?.total_visits ?? 0).toLocaleString(), '#059669')}
      ${emailStatCard('Shifts Logged', (data.ops?.total_shifts ?? 0).toLocaleString(), '#059669')}
      ${emailStatCard('Avg Shifts/Day', data.avgDailyShifts ?? 0, '#059669')}
    </tr><tr>
      ${emailStatCard('Coaching (Month)', data.ops?.coaching_this_month ?? 0, '#ec4899')}
      ${emailStatCard('Features Shipped', data.totalFeatures ?? 0, '#f59e0b')}
      ${emailStatCard('AI Memories', data.memoryStats?.total_memories ?? 0, '#ec4899')}
    </tr></table>

    <!-- AI Assistant -->
    <h2 style="font-size:14px;color:#7c3aed;text-transform:uppercase;letter-spacing:1px;margin:24px 0 12px;border-bottom:1px solid #e5e7eb;padding-bottom:8px">AI Assistant</h2>
    <table style="width:100%;border-collapse:separate;border-spacing:8px"><tr>
      ${emailStatCard('Conversations', data.aiStats?.total_convs ?? 0)}
      ${emailStatCard('Resolution Rate', `${resolutionRate}%`, '#059669')}
      ${emailStatCard('Escalated', data.aiStats?.escalated ?? 0, '#ef4444')}
      ${emailStatCard('AI Memories', data.memoryStats?.total_memories ?? 0, '#ec4899')}
    </tr></table>

    <!-- Users by Role -->
    <h2 style="font-size:14px;color:#7c3aed;text-transform:uppercase;letter-spacing:1px;margin:24px 0 12px;border-bottom:1px solid #e5e7eb;padding-bottom:8px">Users by Role</h2>
    <table style="width:100%;border-collapse:collapse">
      ${(data.usersByRole || []).map((r: { role: string; count: number }) => emailBar(roleMap[r.role] || r.role, r.count, data.usersByRole[0]?.count || 1)).join('')}
    </table>

    <!-- Feature Usage -->
    <h2 style="font-size:14px;color:#7c3aed;text-transform:uppercase;letter-spacing:1px;margin:24px 0 12px;border-bottom:1px solid #e5e7eb;padding-bottom:8px">Top Features (30 Days)</h2>
    ${(data.featureUsage || []).length > 0 ? `<table style="width:100%;border-collapse:collapse">
      ${(data.featureUsage || []).slice(0, 15).map((f: { feature: string; views: number }) => emailBar(f.feature, f.views, data.featureUsage[0]?.views || 1, '#4f46e5')).join('')}
    </table>` : '<p style="color:#9ca3af;font-size:13px">Analytics tracking just launched — data populating</p>'}

    <!-- User Growth -->
    <h2 style="font-size:14px;color:#7c3aed;text-transform:uppercase;letter-spacing:1px;margin:24px 0 12px;border-bottom:1px solid #e5e7eb;padding-bottom:8px">User Growth (Monthly Signups)</h2>
    ${emailSparkBars(
      (data.userGrowth || []).map((g: { month: string; count: number }) => ({ label: g.month.slice(5), value: g.count })),
      Math.max(...(data.userGrowth || []).map((g: { count: number }) => g.count), 1)
    )}

    <!-- Product Velocity -->
    <h2 style="font-size:14px;color:#7c3aed;text-transform:uppercase;letter-spacing:1px;margin:24px 0 12px;border-bottom:1px solid #e5e7eb;padding-bottom:8px">Product Velocity (Features Shipped/Month)</h2>
    ${emailSparkBars(
      (data.featuresShipped || []).map((f: { month: string; count: number }) => ({ label: f.month.slice(5), value: f.count })),
      Math.max(...(data.featuresShipped || []).map((f: { count: number }) => f.count), 1),
      '#f59e0b'
    )}

    <!-- Monthly Active Users -->
    <h2 style="font-size:14px;color:#7c3aed;text-transform:uppercase;letter-spacing:1px;margin:24px 0 12px;border-bottom:1px solid #e5e7eb;padding-bottom:8px">Monthly Active Users</h2>
    ${emailSparkBars(
      (data.monthlyActive || []).map((m: { month: string; count: number }) => ({ label: m.month.slice(5), value: m.count })),
      Math.max(...(data.monthlyActive || []).map((m: { count: number }) => m.count), 1),
      '#8b5cf6'
    )}

    <!-- Daily Active Trend -->
    <h2 style="font-size:14px;color:#7c3aed;text-transform:uppercase;letter-spacing:1px;margin:24px 0 12px;border-bottom:1px solid #e5e7eb;padding-bottom:8px">Daily Active Users (90 Days)</h2>
    ${(data.dailyActive || []).length > 0 ? emailSparkBars(
      (data.dailyActive || []).slice(-30).map((d: { day: string; count: number }) => ({ label: d.day.slice(5), value: d.count })),
      Math.max(...(data.dailyActive || []).map((d: { count: number }) => d.count), 1),
      '#2563eb'
    ) : '<p style="color:#9ca3af;font-size:13px">No activity data</p>'}

    <!-- Store Visit Frequency -->
    <h2 style="font-size:14px;color:#7c3aed;text-transform:uppercase;letter-spacing:1px;margin:24px 0 12px;border-bottom:1px solid #e5e7eb;padding-bottom:8px">Store Visits per Week (12 Weeks)</h2>
    ${emailSparkBars(
      (data.visitFrequency || []).map((v: { week: string; count: number }) => ({ label: v.week.slice(5), value: v.count })),
      Math.max(...(data.visitFrequency || []).map((v: { count: number }) => v.count), 1),
      '#ec4899'
    )}

    <!-- What's Next -->
    <div style="background:#f0fdf4;border-left:4px solid #059669;padding:16px 20px;border-radius:0 8px 8px 0;margin-top:24px">
      <h2 style="margin:0 0 8px;font-size:14px;color:#059669;text-transform:uppercase;letter-spacing:1px">What's Next</h2>
      <p style="margin:0;font-size:14px;color:#374151;line-height:1.6">${whatsNext}</p>
    </div>

  </div>

  <!-- Footer -->
  <div style="background:#f9fafb;padding:20px 24px;text-align:center;border-top:1px solid #e5e7eb">
    <p style="margin:0;font-size:12px;color:#9ca3af">Field Manager Pro — fieldmanagerpro.app</p>
    <p style="margin:4px 0 0;font-size:11px;color:#d1d5db">Generated ${today}</p>
  </div>

</div>
</body></html>`

  return NextResponse.json({ html })
  } catch (err) {
    console.error('Investor email error:', err)
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
