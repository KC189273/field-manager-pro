-- Analytics events: lightweight client-side event tracking
CREATE TABLE IF NOT EXISTS analytics_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID,
  user_id UUID NOT NULL,
  user_role TEXT,
  event_type TEXT NOT NULL,        -- 'page_view', 'feature_use', 'action'
  event_name TEXT NOT NULL,        -- '/dashboard', 'clock_in', 'submit_coaching', etc.
  metadata JSONB DEFAULT '{}',     -- extra context (device, duration, etc.)
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_analytics_events_created ON analytics_events (created_at DESC);
CREATE INDEX idx_analytics_events_org ON analytics_events (org_id, created_at DESC);
CREATE INDEX idx_analytics_events_user ON analytics_events (user_id, created_at DESC);
CREATE INDEX idx_analytics_events_type ON analytics_events (event_type, event_name, created_at DESC);

-- User memories: AI assistant memory per user
CREATE TABLE IF NOT EXISTS user_memories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  org_id UUID,
  memory_type TEXT NOT NULL DEFAULT 'fact',   -- 'fact', 'preference', 'pattern', 'conversation_summary'
  content TEXT NOT NULL,
  importance INT NOT NULL DEFAULT 3,          -- 1-5, higher = more important
  source_conversation_id UUID,                -- optional link to support_conversations
  last_referenced TIMESTAMPTZ DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_user_memories_user ON user_memories (user_id, importance DESC, last_referenced DESC);
CREATE INDEX idx_user_memories_type ON user_memories (user_id, memory_type);

-- Behavioral patterns: passive tracking aggregated from analytics
CREATE TABLE IF NOT EXISTS user_behavior_patterns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  org_id UUID,
  pattern_type TEXT NOT NULL,       -- 'active_hours', 'feature_preference', 'weekly_routine', 'coaching_style'
  pattern_key TEXT NOT NULL,        -- e.g., 'primary_active_hour', 'most_used_feature'
  pattern_value JSONB NOT NULL,     -- e.g., {"hour": 7, "day": "monday"} or {"feature": "timecards", "count": 45}
  confidence FLOAT DEFAULT 0.5,    -- 0-1, how confident we are in this pattern
  last_computed TIMESTAMPTZ DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(user_id, pattern_type, pattern_key)
);

CREATE INDEX idx_user_behavior_user ON user_behavior_patterns (user_id);
