import { query, queryOne } from '@/lib/db'
import Anthropic from '@anthropic-ai/sdk'

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! })
const MODEL = process.env.AGENTS_MODEL ?? 'claude-haiku-4-5-20251001'

export interface UserMemory {
  id: string
  memory_type: string
  content: string
  importance: number
  last_referenced: string
}

/** Load top memories for a user, sorted by importance and recency */
export async function loadUserMemories(userId: string): Promise<UserMemory[]> {
  return query<UserMemory>(`
    SELECT id, memory_type, content, importance, last_referenced::text
    FROM user_memories
    WHERE user_id = $1
    ORDER BY importance DESC, last_referenced DESC
    LIMIT 25
  `, [userId])
}

/** Format memories for injection into the system prompt */
export function formatMemoriesForPrompt(memories: UserMemory[]): string {
  if (!memories.length) return ''

  const lines = memories.map(m => {
    const tag = m.memory_type === 'preference' ? '[Preference]'
      : m.memory_type === 'pattern' ? '[Pattern]'
      : m.memory_type === 'conversation_summary' ? '[Past Conversation]'
      : '[Fact]'
    return `${tag} ${m.content}`
  })

  return `\n\nUSER MEMORY — things you know about this person from past interactions. Reference these naturally in conversation when relevant. Do NOT list them back to the user unprompted.\n${lines.join('\n')}`
}

/** Touch the last_referenced timestamp for memories used in a conversation */
export async function touchMemories(memoryIds: string[]) {
  if (!memoryIds.length) return
  const idList = memoryIds.map(id => `'${id.replace(/'/g, "''")}'`).join(',')
  await query(`UPDATE user_memories SET last_referenced = NOW() WHERE id IN (${idList})`)
}

/** Extract and save new memories from a completed conversation */
export async function extractAndSaveMemories(
  userId: string,
  orgId: string | null,
  conversationId: string,
  messages: { role: string; body: string }[]
) {
  // Only process conversations with substance (3+ user messages)
  const userMsgs = messages.filter(m => m.role === 'user')
  if (userMsgs.length < 2) return

  // Load existing memories to avoid duplicates
  const existing = await loadUserMemories(userId)
  const existingContext = existing.length
    ? `\nExisting memories:\n${existing.map(m => `- [${m.memory_type}] ${m.content}`).join('\n')}`
    : ''

  const transcript = messages
    .filter(m => m.role === 'user' || m.role === 'assistant')
    .map(m => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.body}`)
    .join('\n')

  try {
    const response = await anthropic.messages.create({
      model: MODEL,
      max_tokens: 1024,
      system: `You extract key memories from support conversations. Output ONLY a JSON array of memory objects. Each memory should be a distinct fact, preference, or pattern about the user that would be useful in future conversations.

Memory types:
- "fact" — something specific about the user (their store, role, name, team, issues they've had)
- "preference" — how they like things done, communication style
- "pattern" — recurring behavior or issue
- "conversation_summary" — brief summary of what this conversation was about

Rules:
- Each memory content should be one concise sentence
- Importance 1-5 (5 = critical identity fact, 3 = useful context, 1 = minor detail)
- Do NOT duplicate existing memories — only add genuinely new information
- Skip trivial exchanges ("hi", "thanks", "bye")
- Maximum 5 memories per conversation
- If nothing memorable was discussed, return an empty array []
${existingContext}`,
      messages: [{
        role: 'user',
        content: `Extract memories from this conversation:\n\n${transcript}`
      }],
    })

    const text = response.content.filter(b => b.type === 'text').map(b => b.text).join('')
    // Parse JSON from response (handle markdown wrapping)
    const jsonMatch = text.match(/\[[\s\S]*\]/)
    if (!jsonMatch) return

    const memories: { memory_type: string; content: string; importance: number }[] = JSON.parse(jsonMatch[0])
    if (!memories.length) return

    for (const mem of memories.slice(0, 5)) {
      const type = ['fact', 'preference', 'pattern', 'conversation_summary'].includes(mem.memory_type)
        ? mem.memory_type : 'fact'
      const importance = Math.max(1, Math.min(5, mem.importance || 3))

      // Check for near-duplicate before inserting
      const dup = await queryOne<{ id: string }>(`
        SELECT id FROM user_memories
        WHERE user_id = $1 AND content ILIKE $2
        LIMIT 1
      `, [userId, `%${mem.content.substring(0, 40)}%`])

      if (dup) {
        // Update existing memory if new one has higher importance
        await query(`
          UPDATE user_memories SET
            importance = GREATEST(importance, $1),
            updated_at = NOW(),
            last_referenced = NOW()
          WHERE id = $2
        `, [importance, dup.id])
      } else {
        const orgVal = orgId ? `'${orgId.replace(/'/g, "''")}'` : 'NULL'
        const convVal = conversationId ? `'${conversationId.replace(/'/g, "''")}'` : 'NULL'
        await query(`
          INSERT INTO user_memories (user_id, org_id, memory_type, content, importance, source_conversation_id)
          VALUES ($1, ${orgVal}, $2, $3, $4, ${convVal})
        `, [userId, type, mem.content, importance])
      }
    }
  } catch (err) {
    console.error('Memory extraction error:', err)
  }
}
