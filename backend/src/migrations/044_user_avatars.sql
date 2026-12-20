-- Add avatar storage column to users table
-- Avatar is stored as a file path relative to storage directory, not as a resource
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS avatar_path TEXT;

CREATE INDEX IF NOT EXISTS idx_users_avatar_path ON users (avatar_path) WHERE avatar_path IS NOT NULL;
