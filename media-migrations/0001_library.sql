CREATE TABLE IF NOT EXISTS media_items (
 id TEXT PRIMARY KEY,
 title TEXT NOT NULL,
 caption TEXT NOT NULL DEFAULT '',
 category TEXT NOT NULL DEFAULT 'general',
 platforms TEXT NOT NULL DEFAULT '[]',
 workflow TEXT NOT NULL DEFAULT 'draft' CHECK(workflow IN ('draft','ready','archived')),
 filename TEXT NOT NULL,
 object_key TEXT NOT NULL,
 content_type TEXT NOT NULL,
 size INTEGER NOT NULL,
 revision INTEGER NOT NULL DEFAULT 1,
 public_snapshot TEXT,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS media_updated ON media_items(updated_at DESC);
