'use client'

import { useEffect, useState } from 'react'

interface ReportData {
  totalUsers: { total: number; active: number } | null
  usersByRole: { role: string; count: number }[]
  userGrowth: { month: string; count: number }[]
  activeUsers: { dau: number; wau: number; mau: number } | null
  featureUsage: { feature: string; users: number; views: number }[]
  ops: { total_visits: number; total_shifts: number; total_conversations: number; total_escalations: number; coaching_this_month: number } | null
  aiStats: { total_convs: number; resolved: number; escalated: number; avg_turns: number } | null
  memoryStats: { total_memories: number; users_with_memories: number } | null
  featuresShipped: { month: string; count: number }[]
  totalFeatures: number
  dailyActive: { day: string; count: number }[]
  weeklyActive: { week: string; count: number }[]
  monthlyActive: { month: string; count: number }[]
  avgDailyShifts: number
  visitFrequency: { week: string; count: number }[]
}

function roleLabel(r: string) {
  const map: Record<string, string> = {
    employee: 'Employees', manager: 'DMs', ops_field_leader: 'Field Leaders',
    ops_manager: 'Ops Managers', owner: 'Owners', sales_director: 'Sales Directors',
    developer: 'Developers', prospect: 'Prospects', customer: 'Customers',
    barber: 'Barbers', shop_owner: 'Shop Owners',
  }
  return map[r] || r
}

function StatCard({ label, value, sub, color = 'violet' }: { label: string; value: string | number; sub?: string; color?: string }) {
  const borderColor = color === 'violet' ? 'border-violet-500/20' : color === 'blue' ? 'border-blue-500/20' : color === 'pink' ? 'border-pink-500/20' : color === 'amber' ? 'border-amber-500/20' : 'border-green-500/20'
  const textColor = color === 'violet' ? 'text-violet-400' : color === 'blue' ? 'text-blue-400' : color === 'pink' ? 'text-pink-400' : color === 'amber' ? 'text-amber-400' : 'text-green-400'
  return (
    <div className={`bg-gray-900/60 border ${borderColor} rounded-xl p-5`}>
      <p className="text-gray-500 text-xs uppercase tracking-wider mb-1">{label}</p>
      <p className={`${textColor} text-3xl font-bold font-mono`}>{value}</p>
      {sub && <p className="text-gray-600 text-xs mt-1">{sub}</p>}
    </div>
  )
}

function MiniBar({ data, maxVal }: { data: { label: string; value: number }[]; maxVal: number }) {
  return (
    <div className="space-y-1.5">
      {data.map((d, i) => (
        <div key={i} className="flex items-center gap-2">
          <span className="text-gray-400 text-xs w-28 truncate">{d.label}</span>
          <div className="flex-1 h-3 bg-gray-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-violet-600 to-blue-500 rounded-full transition-all"
              style={{ width: `${maxVal ? (d.value / maxVal) * 100 : 0}%` }}
            />
          </div>
          <span className="text-gray-500 text-xs w-10 text-right font-mono">{d.value}</span>
        </div>
      ))}
    </div>
  )
}

function SparkLine({ data, color = '#8b5cf6' }: { data: number[]; color?: string }) {
  if (!data.length) return null
  const max = Math.max(...data, 1)
  const w = 200, h = 40
  const points = data.map((v, i) => `${(i / (data.length - 1)) * w},${h - (v / max) * h}`).join(' ')
  return (
    <svg width={w} height={h} className="inline-block">
      <polyline points={points} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" />
    </svg>
  )
}

export default function AnalyticsPage() {
  const [data, setData] = useState<ReportData | null>(null)
  const [loading, setLoading] = useState(true)
  const [emailHtml, setEmailHtml] = useState<string | null>(null)
  const [generating, setGenerating] = useState(false)
  const [emailSent, setEmailSent] = useState(false)

  useEffect(() => {
    fetch('/api/analytics/report')
      .then(r => r.json())
      .then(d => { setData(d); setLoading(false) })
      .catch(() => setLoading(false))
  }, [])

  const generateEmail = async () => {
    setGenerating(true)
    try {
      const r = await fetch('/api/analytics/report', { method: 'POST' })
      const d = await r.json()
      setEmailHtml(d.html)
    } catch {}
    setGenerating(false)
  }

  const sendEmail = async () => {
    if (!emailHtml) return
    setEmailSent(false)
    try {
      // Strip any markdown code fences from HTML
      let cleanHtml = emailHtml
      if (cleanHtml.startsWith('```')) {
        cleanHtml = cleanHtml.replace(/^```html?\n?/, '').replace(/\n?```$/, '')
      }
      const r = await fetch('/api/analytics/send-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ html: cleanHtml }),
      })
      if (r.ok) setEmailSent(true)
    } catch {}
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-950 flex items-center justify-center">
        <div className="text-center">
          <div className="w-12 h-12 border-2 border-violet-500/30 border-t-violet-500 rounded-full animate-spin mx-auto mb-4" />
          <p className="text-violet-400 text-sm">Loading analytics...</p>
        </div>
      </div>
    )
  }

  if (!data) return <div className="min-h-screen bg-gray-950 flex items-center justify-center text-gray-500">Failed to load</div>

  const resolutionRate = data.aiStats && data.aiStats.total_convs
    ? Math.round((data.aiStats.resolved / data.aiStats.total_convs) * 100) : 0

  return (
    <div className="min-h-screen bg-gray-950 pb-24">
      {/* Header */}
      <div className="border-b border-gray-800 px-6 py-5">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <div>
            <h1 className="text-white text-xl font-bold">Investor Analytics</h1>
            <p className="text-gray-500 text-sm mt-0.5">Field Manager Pro — Real-time platform metrics</p>
          </div>
          <div className="flex gap-3">
            <button
              onClick={generateEmail}
              disabled={generating}
              className="px-4 py-2 bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition"
            >
              {generating ? 'Generating...' : 'Generate Investor Email'}
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-6 py-6 space-y-8">
        {/* Key Metrics */}
        <section>
          <h2 className="text-gray-400 text-xs uppercase tracking-wider font-mono mb-4">Key Metrics</h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <StatCard label="Total Users" value={data.totalUsers?.total ?? 0} sub={`${data.totalUsers?.active ?? 0} active`} />
            <StatCard label="DAU" value={data.activeUsers?.dau ?? 0} sub="Today" color="blue" />
            <StatCard label="WAU" value={data.activeUsers?.wau ?? 0} sub="Last 7 days" color="blue" />
            <StatCard label="MAU" value={data.activeUsers?.mau ?? 0} sub="Last 30 days" color="blue" />
          </div>
        </section>

        {/* Operational Metrics */}
        <section>
          <h2 className="text-gray-400 text-xs uppercase tracking-wider font-mono mb-4">Operational Metrics</h2>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
            <StatCard label="Store Visits" value={(data.ops?.total_visits ?? 0).toLocaleString()} sub="All time" color="green" />
            <StatCard label="Shifts Logged" value={(data.ops?.total_shifts ?? 0).toLocaleString()} sub="All time" color="green" />
            <StatCard label="Avg Shifts/Day" value={data.avgDailyShifts ?? 0} sub="Last 30 days" color="green" />
            <StatCard label="Coaching This Month" value={data.ops?.coaching_this_month ?? 0} color="pink" />
            <StatCard label="Features Shipped" value={data.totalFeatures} sub={`${data.featuresShipped.length} months of dev`} color="amber" />
            <StatCard label="AI Memories" value={data.memoryStats?.total_memories ?? 0} sub={`${data.memoryStats?.users_with_memories ?? 0} users`} color="pink" />
          </div>
        </section>

        {/* AI Assistant */}
        <section>
          <h2 className="text-gray-400 text-xs uppercase tracking-wider font-mono mb-4">AI Assistant</h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <StatCard label="Total Conversations" value={data.aiStats?.total_convs ?? 0} color="violet" />
            <StatCard label="Resolution Rate" value={`${resolutionRate}%`} sub={`${data.aiStats?.resolved ?? 0} resolved`} color="green" />
            <StatCard label="Escalated" value={data.aiStats?.escalated ?? 0} color="pink" />
            <StatCard label="Avg Turns" value={data.aiStats?.avg_turns ?? 0} sub="per conversation" color="blue" />
          </div>
        </section>

        {/* Daily Active Users (90 days) */}
        <section>
          <h2 className="text-gray-400 text-xs uppercase tracking-wider font-mono mb-4">Daily Active Users (90 Days)</h2>
          <div className="bg-gray-900/40 border border-gray-800 rounded-xl p-5">
            {data.dailyActive.length > 0 ? (
              <>
                <SparkLine data={data.dailyActive.map(d => d.count)} color="#3b82f6" />
                <div className="flex justify-between text-xs text-gray-500 mt-2">
                  <span>{data.dailyActive[0]?.day}</span>
                  <span>Peak: {Math.max(...data.dailyActive.map(d => d.count))} users</span>
                  <span>{data.dailyActive[data.dailyActive.length - 1]?.day}</span>
                </div>
              </>
            ) : (
              <p className="text-gray-600 text-sm">No activity data</p>
            )}
          </div>
        </section>

        <div className="grid md:grid-cols-2 gap-8">
          {/* Monthly Active Users (historical) */}
          <section>
            <h2 className="text-gray-400 text-xs uppercase tracking-wider font-mono mb-4">Monthly Active Users</h2>
            <div className="bg-gray-900/40 border border-gray-800 rounded-xl p-5">
              {(data.monthlyActive || []).length > 0 ? (
                <>
                  <SparkLine data={data.monthlyActive.map(m => m.count)} color="#8b5cf6" />
                  <div className="mt-4 space-y-1">
                    {data.monthlyActive.map(m => (
                      <div key={m.month} className="flex justify-between text-xs">
                        <span className="text-gray-500">{m.month}</span>
                        <span className="text-violet-400 font-mono">{m.count} users</span>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <p className="text-gray-600 text-sm">No data</p>
              )}
            </div>
          </section>

          {/* User Growth (new signups per month) */}
          <section>
            <h2 className="text-gray-400 text-xs uppercase tracking-wider font-mono mb-4">User Growth (New Signups)</h2>
            <div className="bg-gray-900/40 border border-gray-800 rounded-xl p-5">
              {data.userGrowth.length > 0 ? (
                <>
                  <SparkLine data={data.userGrowth.map(g => g.count)} color="#10b981" />
                  <div className="mt-4 space-y-1">
                    {data.userGrowth.map(g => (
                      <div key={g.month} className="flex justify-between text-xs">
                        <span className="text-gray-500">{g.month}</span>
                        <span className="text-green-400 font-mono">+{g.count} new</span>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <p className="text-gray-600 text-sm">No growth data yet</p>
              )}
            </div>
          </section>

          {/* Users by Role */}
          <section>
            <h2 className="text-gray-400 text-xs uppercase tracking-wider font-mono mb-4">Users by Role</h2>
            <div className="bg-gray-900/40 border border-gray-800 rounded-xl p-5">
              <MiniBar
                data={data.usersByRole.map(r => ({ label: roleLabel(r.role), value: r.count }))}
                maxVal={data.usersByRole[0]?.count || 1}
              />
            </div>
          </section>

          {/* Store Visit Frequency (weekly) */}
          <section>
            <h2 className="text-gray-400 text-xs uppercase tracking-wider font-mono mb-4">Store Visits per Week (12 Weeks)</h2>
            <div className="bg-gray-900/40 border border-gray-800 rounded-xl p-5">
              {(data.visitFrequency || []).length > 0 ? (
                <>
                  <SparkLine data={data.visitFrequency.map(v => v.count)} color="#ec4899" />
                  <div className="flex justify-between text-xs text-gray-500 mt-2">
                    <span>{data.visitFrequency[0]?.week}</span>
                    <span>Avg: {Math.round(data.visitFrequency.reduce((a, v) => a + v.count, 0) / data.visitFrequency.length)}/week</span>
                    <span>{data.visitFrequency[data.visitFrequency.length - 1]?.week}</span>
                  </div>
                </>
              ) : (
                <p className="text-gray-600 text-sm">No visit data</p>
              )}
            </div>
          </section>

          {/* Feature Usage */}
          <section>
            <h2 className="text-gray-400 text-xs uppercase tracking-wider font-mono mb-4">Top Features (30 Days)</h2>
            <div className="bg-gray-900/40 border border-gray-800 rounded-xl p-5">
              {data.featureUsage.length > 0 ? (
                <MiniBar
                  data={data.featureUsage.slice(0, 12).map(f => ({ label: f.feature, value: f.views }))}
                  maxVal={data.featureUsage[0]?.views || 1}
                />
              ) : (
                <p className="text-gray-600 text-sm">Page view tracking just launched — data will populate as users navigate</p>
              )}
            </div>
          </section>

          {/* Weekly Active Trend */}
          <section>
            <h2 className="text-gray-400 text-xs uppercase tracking-wider font-mono mb-4">Weekly Active Users (All Time)</h2>
            <div className="bg-gray-900/40 border border-gray-800 rounded-xl p-5">
              {(data.weeklyActive || []).length > 0 ? (
                <>
                  <SparkLine data={data.weeklyActive.map(w => w.count)} color="#6366f1" />
                  <div className="flex justify-between text-xs text-gray-500 mt-2">
                    <span>{data.weeklyActive[0]?.week}</span>
                    <span>Peak: {Math.max(...data.weeklyActive.map(w => w.count))} users</span>
                    <span>{data.weeklyActive[data.weeklyActive.length - 1]?.week}</span>
                  </div>
                </>
              ) : (
                <p className="text-gray-600 text-sm">No data</p>
              )}
            </div>
          </section>
        </div>

        {/* Product Velocity */}
        <section>
          <h2 className="text-gray-400 text-xs uppercase tracking-wider font-mono mb-4">Product Velocity (Features Shipped per Month)</h2>
          <div className="bg-gray-900/40 border border-gray-800 rounded-xl p-5">
            {data.featuresShipped.length > 0 ? (
              <div className="flex items-end gap-2 h-32">
                {data.featuresShipped.map(f => {
                  const max = Math.max(...data.featuresShipped.map(x => x.count), 1)
                  return (
                    <div key={f.month} className="flex-1 flex flex-col items-center gap-1">
                      <span className="text-violet-400 text-[10px] font-mono">{f.count}</span>
                      <div
                        className="w-full bg-gradient-to-t from-violet-600 to-violet-400 rounded-t"
                        style={{ height: `${(f.count / max) * 100}%`, minHeight: 4 }}
                      />
                      <span className="text-gray-600 text-[9px] -rotate-45 origin-top-left w-10 truncate">{f.month.slice(5)}</span>
                    </div>
                  )
                })}
              </div>
            ) : (
              <p className="text-gray-600 text-sm">No changelog data</p>
            )}
          </div>
        </section>

        {/* AI-generated email */}
        {emailHtml && (
          <section>
            <h2 className="text-gray-400 text-xs uppercase tracking-wider font-mono mb-4 flex items-center justify-between">
              <span>Generated Investor Email</span>
              <div className="flex gap-2">
                <button
                  onClick={sendEmail}
                  className="px-3 py-1.5 bg-green-600 hover:bg-green-500 text-white text-xs font-medium rounded-lg transition"
                >
                  {emailSent ? 'Sent!' : 'Send to Me'}
                </button>
                <button
                  onClick={() => setEmailHtml(null)}
                  className="px-3 py-1.5 bg-gray-700 hover:bg-gray-600 text-white text-xs font-medium rounded-lg transition"
                >
                  Dismiss
                </button>
              </div>
            </h2>
            <div className="bg-white rounded-xl p-6 overflow-auto max-h-[600px]">
              <div dangerouslySetInnerHTML={{ __html: emailHtml.replace(/^```html?\n?/, '').replace(/\n?```$/, '') }} />
            </div>
          </section>
        )}
      </div>
    </div>
  )
}
