/**
 * Backfill user_memories from all existing support conversations.
 * Processes each user's conversations in batches and extracts memories via Claude.
 *
 * Usage: node scripts/backfill-memories.mjs
 */

import pg from 'pg'
import Anthropic from '@anthropic-ai/sdk'

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
const MODEL = 'claude-haiku-4-5-20251001'

async function query(text, params) {
  const res = await pool.query(text, params)
  return res.rows
}

async function queryOne(text, params) {
  const rows = await query(text, params)
  return rows[0] || null
}

async function extractMemories(userId, orgId, conversations) {
  // Load existing memories to avoid duplicates
  const existing = await query('SELECT content FROM user_memories WHERE user_id = $1', [userId])
  const existingContext = existing.length
    ? `\nExisting memories (DO NOT duplicate these):\n${existing.map(m => `- ${m.content}`).join('\n')}`
    : ''

  // Build a combined transcript from all conversations
  let transcript = ''
  for (const conv of conversations) {
    const messages = await query(
      `SELECT role, body FROM support_conversation_messages WHERE conversation_id = $1 AND role IN ('user', 'assistant') ORDER BY created_at`,
      [conv.id]
    )
    if (messages.length < 2) continue
    transcript += `\n--- Conversation (${conv.status}, ${conv.created_at}) ---\n`
    for (const m of messages) {
      transcript += `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.body}\n`
    }
  }

  if (transcript.length < 100) return 0

  // Truncate if too long (keep under ~15k chars for Haiku)
  if (transcript.length > 15000) {
    transcript = transcript.slice(0, 15000) + '\n...[truncated]'
  }

  try {
    const response = await anthropic.messages.create({
      model: MODEL,
      max_tokens: 1024,
      system: `You extract key memories from support conversations. Output ONLY a JSON array of memory objects. Each memory should be a distinct fact, preference, or pattern about the user that would be useful in future conversations.

Memory types:
- "fact" — something specific about the user (their store, role, name, team, issues they've had)
- "preference" — how they like things done, communication style
- "pattern" — recurring behavior or issue
- "conversation_summary" — brief summary of what topics they frequently ask about

Rules:
- Each memory content should be one concise sentence
- Importance 1-5 (5 = critical identity fact, 3 = useful context, 1 = minor detail)
- Do NOT duplicate existing memories
- Skip trivial exchanges ("hi", "thanks", "bye")
- Maximum 10 memories per user (pick the most important ones)
- If nothing memorable, return []
${existingContext}`,
      messages: [{
        role: 'user',
        content: `Extract memories from these ${conversations.length} conversations by this user:\n\n${transcript}`
      }],
    })

    const text = response.content.filter(b => b.type === 'text').map(b => b.text).join('')
    const jsonMatch = text.match(/\[[\s\S]*\]/)
    if (!jsonMatch) return 0

    const memories = JSON.parse(jsonMatch[0])
    if (!memories.length) return 0

    let saved = 0
    for (const mem of memories.slice(0, 10)) {
      const type = ['fact', 'preference', 'pattern', 'conversation_summary'].includes(mem.memory_type)
        ? mem.memory_type : 'fact'
      const importance = Math.max(1, Math.min(5, mem.importance || 3))

      // Check for near-duplicate
      const dup = await queryOne(
        `SELECT id FROM user_memories WHERE user_id = $1 AND content ILIKE $2 LIMIT 1`,
        [userId, `%${mem.content.substring(0, 40)}%`]
      )

      if (!dup) {
        await query(
          `INSERT INTO user_memories (user_id, org_id, memory_type, content, importance, source_conversation_id)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [userId, orgId, type, mem.content, importance, conversations[0].id]
        )
        saved++
      }
    }
    return saved
  } catch (err) {
    console.error(`  Error extracting memories:`, err.message)
    return 0
  }
}

async function main() {
  // Get all users who have conversations with 2+ turns
  const users = await query(`
    SELECT sc.user_id, u.full_name, u.org_id,
      COUNT(DISTINCT sc.id)::int AS conv_count,
      SUM(sc.turn_count)::int AS total_turns
    FROM support_conversations sc
    JOIN users u ON u.id = sc.user_id
    WHERE sc.turn_count >= 2
    GROUP BY sc.user_id, u.full_name, u.org_id
    ORDER BY total_turns DESC
  `)

  console.log(`Found ${users.length} users with conversation history\n`)

  let totalMemories = 0

  for (const user of users) {
    console.log(`Processing ${user.full_name} (${user.conv_count} convs, ${user.total_turns} turns)...`)

    // Get their conversations
    const conversations = await query(
      `SELECT id, status, created_at::text FROM support_conversations
       WHERE user_id = $1 AND turn_count >= 2
       ORDER BY created_at`,
      [user.user_id]
    )

    const saved = await extractMemories(user.user_id, user.org_id, conversations)
    totalMemories += saved
    console.log(`  -> Saved ${saved} memories`)

    // Small delay to avoid rate limits
    await new Promise(r => setTimeout(r, 500))
  }

  console.log(`\nDone! Total memories created: ${totalMemories}`)
  await pool.end()
}

main().catch(err => { console.error(err); process.exit(1) })
