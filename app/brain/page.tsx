'use client'

import { useEffect, useState, useRef, useCallback, useMemo } from 'react'

// ── Types ──
interface BrainNode {
  id: string
  full_name: string
  role: string
  manager_id: string | null
  memory_count: number
  conversation_count: number
  last_active: string | null
  // Computed for simulation
  x: number
  y: number
  vx: number
  vy: number
  radius: number
}

interface Edge {
  source: string
  target: string
}

interface UserDetail {
  user: { id: string; full_name: string; role: string; email: string }
  memories: { id: string; memory_type: string; content: string; importance: number; created_at: string; last_referenced: string }[]
  conversations: { id: string; status: string; turn_count: number; created_at: string; resolved_at: string | null }[]
  patterns: { pattern_type: string; pattern_key: string; pattern_value: unknown; confidence: number }[]
  recentActivity: { event_name: string; count: number }[]
}

// ── Role colors ──
const ROLE_COLORS: Record<string, string> = {
  developer: '#f59e0b',
  owner: '#f59e0b',
  sales_director: '#f59e0b',
  ops_manager: '#8b5cf6',
  ops_field_leader: '#8b5cf6',
  manager: '#6366f1',
  employee: '#3b82f6',
  prospect: '#6b7280',
}

const ROLE_GLOW: Record<string, string> = {
  developer: 'rgba(245, 158, 11, 0.4)',
  owner: 'rgba(245, 158, 11, 0.4)',
  sales_director: 'rgba(245, 158, 11, 0.4)',
  ops_manager: 'rgba(139, 92, 246, 0.4)',
  ops_field_leader: 'rgba(139, 92, 246, 0.4)',
  manager: 'rgba(99, 102, 241, 0.4)',
  employee: 'rgba(59, 130, 246, 0.3)',
  prospect: 'rgba(107, 114, 128, 0.2)',
}

function roleLabel(r: string) {
  return r === 'ops_field_leader' ? 'Field Leader'
    : r === 'ops_manager' ? 'Ops Manager'
    : r === 'sales_director' ? 'Sales Director'
    : r.charAt(0).toUpperCase() + r.slice(1)
}

// ── Force simulation ──
function initSimulation(nodes: BrainNode[], edges: Edge[], width: number, height: number) {
  // Position nodes in a circle initially
  const cx = width / 2, cy = height / 2
  const r = Math.min(width, height) * 0.35
  nodes.forEach((n, i) => {
    const angle = (i / nodes.length) * Math.PI * 2
    n.x = cx + r * Math.cos(angle) + (Math.random() - 0.5) * 40
    n.y = cy + r * Math.sin(angle) + (Math.random() - 0.5) * 40
    n.vx = 0
    n.vy = 0
    n.radius = Math.max(6, Math.min(18, 6 + n.memory_count * 2 + n.conversation_count))
  })
  return { nodes, edges }
}

function tickSimulation(nodes: BrainNode[], edges: Edge[], width: number, height: number) {
  const alpha = 0.15
  const cx = width / 2, cy = height / 2

  // Centering force
  for (const n of nodes) {
    n.vx += (cx - n.x) * 0.001
    n.vy += (cy - n.y) * 0.001
  }

  // Edge attraction
  for (const e of edges) {
    const src = nodes.find(n => n.id === e.source)
    const tgt = nodes.find(n => n.id === e.target)
    if (!src || !tgt) continue
    const dx = tgt.x - src.x
    const dy = tgt.y - src.y
    const dist = Math.sqrt(dx * dx + dy * dy) || 1
    const targetDist = 100
    const f = (dist - targetDist) * 0.003
    src.vx += (dx / dist) * f
    src.vy += (dy / dist) * f
    tgt.vx -= (dx / dist) * f
    tgt.vy -= (dy / dist) * f
  }

  // Node repulsion
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i], b = nodes[j]
      const dx = b.x - a.x
      const dy = b.y - a.y
      const dist = Math.sqrt(dx * dx + dy * dy) || 1
      if (dist < 120) {
        const f = (120 - dist) * 0.02 / dist
        a.vx -= dx * f
        a.vy -= dy * f
        b.vx += dx * f
        b.vy += dy * f
      }
    }
  }

  // Apply velocity with damping
  for (const n of nodes) {
    n.vx *= 0.85
    n.vy *= 0.85
    n.x += n.vx * alpha
    n.y += n.vy * alpha
    // Boundary
    n.x = Math.max(n.radius + 10, Math.min(width - n.radius - 10, n.x))
    n.y = Math.max(n.radius + 10, Math.min(height - n.radius - 10, n.y))
  }
}

// ── Particles ──
interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  maxLife: number
  size: number
}

function spawnParticles(particles: Particle[], cx: number, cy: number, count: number) {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2
    const speed = 0.3 + Math.random() * 0.5
    particles.push({
      x: cx + (Math.random() - 0.5) * 20,
      y: cy + (Math.random() - 0.5) * 20,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 0,
      maxLife: 60 + Math.random() * 60,
      size: 1 + Math.random() * 1.5,
    })
  }
}

// ── Main Page ──
export default function BrainPage() {
  const [nodes, setNodes] = useState<BrainNode[]>([])
  const [edges, setEdges] = useState<Edge[]>([])
  const [selectedUser, setSelectedUser] = useState<UserDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [panelLoading, setPanelLoading] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [hoveredNode, setHoveredNode] = useState<string | null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const nodesRef = useRef<BrainNode[]>([])
  const edgesRef = useRef<Edge[]>([])
  const particlesRef = useRef<Particle[]>([])
  const animRef = useRef<number>(0)
  const frameRef = useRef(0)

  // Load graph data
  useEffect(() => {
    fetch('/api/brain')
      .then(r => r.json())
      .then(data => {
        if (data.nodes) {
          const canvas = canvasRef.current
          const w = canvas?.width || 1200
          const h = canvas?.height || 800
          const sim = initSimulation(data.nodes, data.edges, w, h)
          nodesRef.current = sim.nodes
          edgesRef.current = sim.edges
          setNodes(sim.nodes)
          setEdges(sim.edges)
        }
        setLoading(false)
      })
      .catch(() => setLoading(false))
  }, [])

  // Load user detail
  const loadUserDetail = useCallback(async (userId: string) => {
    setPanelLoading(true)
    try {
      const r = await fetch('/api/brain', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId }) })
      const data = await r.json()
      setSelectedUser(data)
    } catch {}
    setPanelLoading(false)
  }, [])

  // Canvas animation loop
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const resize = () => {
      canvas.width = window.innerWidth
      canvas.height = window.innerHeight
    }
    resize()
    window.addEventListener('resize', resize)

    const animate = () => {
      frameRef.current++
      const w = canvas.width, h = canvas.height
      const nodes = nodesRef.current
      const edges = edgesRef.current
      const particles = particlesRef.current

      // Run simulation
      if (nodes.length) tickSimulation(nodes, edges, w, h)

      // Spawn ambient particles every 10 frames
      if (frameRef.current % 10 === 0 && nodes.length) {
        const rn = nodes[Math.floor(Math.random() * nodes.length)]
        spawnParticles(particles, rn.x, rn.y, 1)
      }

      // Clear
      ctx.fillStyle = '#030712'
      ctx.fillRect(0, 0, w, h)

      // Grid overlay
      ctx.strokeStyle = 'rgba(99, 102, 241, 0.03)'
      ctx.lineWidth = 1
      for (let x = 0; x < w; x += 60) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke()
      }
      for (let y = 0; y < h; y += 60) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke()
      }

      // Edges
      for (const e of edges) {
        const src = nodes.find(n => n.id === e.source)
        const tgt = nodes.find(n => n.id === e.target)
        if (!src || !tgt) continue
        const gradient = ctx.createLinearGradient(src.x, src.y, tgt.x, tgt.y)
        gradient.addColorStop(0, 'rgba(99, 102, 241, 0.15)')
        gradient.addColorStop(0.5, 'rgba(139, 92, 246, 0.08)')
        gradient.addColorStop(1, 'rgba(99, 102, 241, 0.15)')
        ctx.strokeStyle = gradient
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(src.x, src.y)
        ctx.lineTo(tgt.x, tgt.y)
        ctx.stroke()
      }

      // Particles
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i]
        p.x += p.vx
        p.y += p.vy
        p.life++
        if (p.life > p.maxLife) { particles.splice(i, 1); continue }
        const alpha = 1 - p.life / p.maxLife
        ctx.fillStyle = `rgba(139, 92, 246, ${alpha * 0.4})`
        ctx.beginPath()
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2)
        ctx.fill()
      }

      // Nodes
      const time = frameRef.current * 0.02
      for (const n of nodes) {
        const color = ROLE_COLORS[n.role] || '#6b7280'
        const glow = ROLE_GLOW[n.role] || 'rgba(107,114,128,0.2)'
        const isHovered = hoveredNode === n.id
        const pulse = 1 + Math.sin(time + n.x * 0.01) * 0.1

        // Outer glow
        const glowRadius = n.radius * (isHovered ? 3 : 2) * pulse
        const gradient = ctx.createRadialGradient(n.x, n.y, n.radius * 0.5, n.x, n.y, glowRadius)
        gradient.addColorStop(0, glow)
        gradient.addColorStop(1, 'transparent')
        ctx.fillStyle = gradient
        ctx.beginPath()
        ctx.arc(n.x, n.y, glowRadius, 0, Math.PI * 2)
        ctx.fill()

        // Core
        ctx.fillStyle = color
        ctx.beginPath()
        ctx.arc(n.x, n.y, n.radius * (isHovered ? 1.3 : 1), 0, Math.PI * 2)
        ctx.fill()

        // Memory ring (if has memories)
        if (n.memory_count > 0) {
          ctx.strokeStyle = `rgba(236, 72, 153, ${0.3 + n.memory_count * 0.05})`
          ctx.lineWidth = 2
          ctx.beginPath()
          ctx.arc(n.x, n.y, n.radius + 4, 0, Math.PI * 2 * Math.min(1, n.memory_count / 10))
          ctx.stroke()
        }

        // Label
        if (isHovered || n.radius > 10) {
          ctx.fillStyle = isHovered ? '#fff' : 'rgba(255,255,255,0.6)'
          ctx.font = isHovered ? 'bold 12px system-ui' : '10px system-ui'
          ctx.textAlign = 'center'
          ctx.fillText(n.full_name, n.x, n.y + n.radius + 14)
        }
      }

      // Title
      ctx.fillStyle = 'rgba(139, 92, 246, 0.6)'
      ctx.font = 'bold 14px monospace'
      ctx.textAlign = 'left'
      ctx.fillText('NEURAL MESH // FIELD MANAGER PRO', 20, 30)
      ctx.fillStyle = 'rgba(99, 102, 241, 0.3)'
      ctx.font = '11px monospace'
      ctx.fillText(`${nodes.length} ACTIVE NODES // ${edges.length} CONNECTIONS`, 20, 48)

      animRef.current = requestAnimationFrame(animate)
    }

    animRef.current = requestAnimationFrame(animate)
    return () => {
      cancelAnimationFrame(animRef.current)
      window.removeEventListener('resize', resize)
    }
  }, [hoveredNode])

  // Canvas click/hover handlers
  const findNodeAt = useCallback((cx: number, cy: number): BrainNode | null => {
    const nodes = nodesRef.current
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i]
      const dx = cx - n.x, dy = cy - n.y
      if (dx * dx + dy * dy <= (n.radius + 5) ** 2) return n
    }
    return null
  }, [])

  const handleCanvasClick = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current?.getBoundingClientRect()
    if (!rect) return
    const node = findNodeAt(e.clientX - rect.left, e.clientY - rect.top)
    if (node) loadUserDetail(node.id)
  }, [findNodeAt, loadUserDetail])

  const handleCanvasMove = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current?.getBoundingClientRect()
    if (!rect) return
    const node = findNodeAt(e.clientX - rect.left, e.clientY - rect.top)
    setHoveredNode(node?.id || null)
    if (canvasRef.current) canvasRef.current.style.cursor = node ? 'pointer' : 'default'
  }, [findNodeAt])

  // Filtered nodes for search list
  const filteredNodes = useMemo(() => {
    if (!searchQuery.trim()) return []
    const q = searchQuery.toLowerCase()
    return nodes.filter(n => n.full_name.toLowerCase().includes(q)).slice(0, 10)
  }, [searchQuery, nodes])

  const memoryTypeIcon = (type: string) => {
    if (type === 'fact') return '●'
    if (type === 'preference') return '◆'
    if (type === 'pattern') return '◎'
    return '○'
  }

  const memoryTypeColor = (type: string) => {
    if (type === 'fact') return 'text-blue-400'
    if (type === 'preference') return 'text-amber-400'
    if (type === 'pattern') return 'text-pink-400'
    return 'text-purple-400'
  }

  const importanceBars = (n: number) => {
    return Array.from({ length: 5 }, (_, i) => (
      <span key={i} className={`inline-block w-1.5 h-3 rounded-sm mr-0.5 ${i < n ? 'bg-violet-500' : 'bg-gray-700'}`} />
    ))
  }

  return (
    <div className="fixed inset-0 bg-gray-950 overflow-hidden">
      {/* Canvas */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0"
        onClick={handleCanvasClick}
        onMouseMove={handleCanvasMove}
      />

      {/* Search bar */}
      <div className="absolute top-4 right-4 z-20">
        <div className="relative">
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search neural mesh..."
            className="w-64 bg-gray-900/80 backdrop-blur border border-violet-500/30 rounded-lg px-4 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-violet-500/60"
          />
          {filteredNodes.length > 0 && (
            <div className="absolute top-full mt-1 w-full bg-gray-900/95 backdrop-blur border border-violet-500/20 rounded-lg overflow-hidden">
              {filteredNodes.map(n => (
                <button
                  key={n.id}
                  className="w-full text-left px-4 py-2 text-sm text-gray-300 hover:bg-violet-500/10 hover:text-white flex items-center gap-2"
                  onClick={() => { loadUserDetail(n.id); setSearchQuery('') }}
                >
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: ROLE_COLORS[n.role] || '#6b7280' }} />
                  {n.full_name}
                  <span className="text-gray-600 text-xs ml-auto">{roleLabel(n.role)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Legend */}
      <div className="absolute bottom-4 left-4 z-20 flex gap-4 text-xs text-gray-500">
        {['employee', 'manager', 'ops_manager', 'owner'].map(r => (
          <div key={r} className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: ROLE_COLORS[r] }} />
            {roleLabel(r)}
          </div>
        ))}
        <div className="flex items-center gap-1.5 ml-4">
          <span className="w-4 h-0.5 rounded" style={{ backgroundColor: 'rgba(236, 72, 153, 0.6)' }} />
          Memory Ring
        </div>
      </div>

      {/* Loading */}
      {loading && (
        <div className="absolute inset-0 flex items-center justify-center z-30 bg-gray-950">
          <div className="text-center">
            <div className="w-16 h-16 border-2 border-violet-500/30 border-t-violet-500 rounded-full animate-spin mx-auto mb-4" />
            <p className="text-violet-400 font-mono text-sm animate-pulse">INITIALIZING NEURAL MESH...</p>
          </div>
        </div>
      )}

      {/* Detail Panel */}
      {(selectedUser || panelLoading) && (
        <div className="absolute top-0 right-0 w-96 h-full z-30 bg-gray-950/95 backdrop-blur-xl border-l border-violet-500/20 overflow-y-auto">
          <button
            className="absolute top-4 right-4 text-gray-500 hover:text-white text-lg"
            onClick={() => setSelectedUser(null)}
          >
            &times;
          </button>

          {panelLoading ? (
            <div className="flex items-center justify-center h-64">
              <div className="w-8 h-8 border-2 border-violet-500/30 border-t-violet-500 rounded-full animate-spin" />
            </div>
          ) : selectedUser ? (
            <div className="p-6 space-y-6">
              {/* User header */}
              <div>
                <div className="flex items-center gap-3 mb-2">
                  <div
                    className="w-10 h-10 rounded-full flex items-center justify-center text-white font-bold"
                    style={{ backgroundColor: ROLE_COLORS[selectedUser.user.role] || '#6b7280' }}
                  >
                    {selectedUser.user.full_name.charAt(0)}
                  </div>
                  <div>
                    <h2 className="text-white font-semibold text-lg leading-tight">{selectedUser.user.full_name}</h2>
                    <p className="text-gray-400 text-xs">{roleLabel(selectedUser.user.role)} &middot; {selectedUser.user.email}</p>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 mt-4">
                  <div className="bg-gray-900/60 border border-violet-500/10 rounded-lg p-3 text-center">
                    <p className="text-violet-400 font-mono text-lg font-bold">{selectedUser.memories.length}</p>
                    <p className="text-gray-500 text-[10px] uppercase tracking-wider">Memories</p>
                  </div>
                  <div className="bg-gray-900/60 border border-violet-500/10 rounded-lg p-3 text-center">
                    <p className="text-blue-400 font-mono text-lg font-bold">{selectedUser.conversations.length}</p>
                    <p className="text-gray-500 text-[10px] uppercase tracking-wider">Conversations</p>
                  </div>
                  <div className="bg-gray-900/60 border border-violet-500/10 rounded-lg p-3 text-center">
                    <p className="text-pink-400 font-mono text-lg font-bold">{selectedUser.patterns.length}</p>
                    <p className="text-gray-500 text-[10px] uppercase tracking-wider">Patterns</p>
                  </div>
                </div>
              </div>

              {/* Memories */}
              <div>
                <h3 className="text-violet-400 font-mono text-xs uppercase tracking-wider mb-3 flex items-center gap-2">
                  <span className="w-1.5 h-1.5 bg-violet-500 rounded-full animate-pulse" />
                  Memory Bank
                </h3>
                {selectedUser.memories.length === 0 ? (
                  <p className="text-gray-600 text-sm italic">No memories stored yet</p>
                ) : (
                  <div className="space-y-2">
                    {selectedUser.memories.map(m => (
                      <div key={m.id} className="bg-gray-900/40 border border-gray-800 rounded-lg p-3">
                        <div className="flex items-start gap-2">
                          <span className={`${memoryTypeColor(m.memory_type)} text-xs mt-0.5`}>{memoryTypeIcon(m.memory_type)}</span>
                          <div className="flex-1 min-w-0">
                            <p className="text-gray-200 text-sm">{m.content}</p>
                            <div className="flex items-center gap-3 mt-1.5">
                              <span className="text-gray-600 text-[10px]">{m.memory_type}</span>
                              <span className="flex">{importanceBars(m.importance)}</span>
                              <span className="text-gray-600 text-[10px] ml-auto">
                                {new Date(m.created_at).toLocaleDateString()}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Recent Activity */}
              {selectedUser.recentActivity.length > 0 && (
                <div>
                  <h3 className="text-blue-400 font-mono text-xs uppercase tracking-wider mb-3 flex items-center gap-2">
                    <span className="w-1.5 h-1.5 bg-blue-500 rounded-full animate-pulse" />
                    30-Day Activity
                  </h3>
                  <div className="space-y-1">
                    {selectedUser.recentActivity.map((a, i) => {
                      const max = selectedUser.recentActivity[0]?.count || 1
                      return (
                        <div key={i} className="flex items-center gap-2 text-sm">
                          <span className="text-gray-400 w-32 truncate text-xs">{a.event_name}</span>
                          <div className="flex-1 h-2 bg-gray-800 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-gradient-to-r from-blue-600 to-violet-600 rounded-full"
                              style={{ width: `${(a.count / max) * 100}%` }}
                            />
                          </div>
                          <span className="text-gray-500 text-xs w-8 text-right">{a.count}</span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Conversations */}
              {selectedUser.conversations.length > 0 && (
                <div>
                  <h3 className="text-pink-400 font-mono text-xs uppercase tracking-wider mb-3 flex items-center gap-2">
                    <span className="w-1.5 h-1.5 bg-pink-500 rounded-full animate-pulse" />
                    Conversation Log
                  </h3>
                  <div className="space-y-1.5">
                    {selectedUser.conversations.map(c => (
                      <div key={c.id} className="flex items-center gap-2 text-xs bg-gray-900/30 rounded px-3 py-2">
                        <span className={`w-2 h-2 rounded-full ${c.status === 'resolved' ? 'bg-green-500' : c.status === 'escalated' ? 'bg-red-500' : 'bg-yellow-500'}`} />
                        <span className="text-gray-400">{c.status}</span>
                        <span className="text-gray-600">{c.turn_count} turns</span>
                        <span className="text-gray-600 ml-auto">{new Date(c.created_at).toLocaleDateString()}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Behavioral Patterns */}
              {selectedUser.patterns.length > 0 && (
                <div>
                  <h3 className="text-amber-400 font-mono text-xs uppercase tracking-wider mb-3 flex items-center gap-2">
                    <span className="w-1.5 h-1.5 bg-amber-500 rounded-full animate-pulse" />
                    Behavioral Patterns
                  </h3>
                  <div className="space-y-2">
                    {selectedUser.patterns.map((p, i) => (
                      <div key={i} className="bg-gray-900/40 border border-gray-800 rounded-lg p-3">
                        <div className="flex items-center justify-between">
                          <span className="text-gray-300 text-sm">{p.pattern_key}</span>
                          <span className="text-gray-600 text-xs">{Math.round(p.confidence * 100)}% confidence</span>
                        </div>
                        <p className="text-gray-500 text-xs mt-1">{JSON.stringify(p.pattern_value)}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}
