/**
 * SQLite schema. Raw events are the source of truth; the three rollup tables
 * are maintained on write so reads never scan events (see SOLUTION.md).
 * Idempotent: safe to run on every startup.
 */
export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS events (
  tenant_id    TEXT    NOT NULL,
  event_id     TEXT    NOT NULL,
  user         TEXT    NOT NULL,
  app_domain   TEXT    NOT NULL,
  ts           INTEGER NOT NULL,           -- epoch ms, UTC
  direction    TEXT    NOT NULL CHECK (direction IN ('input', 'output')),
  content_type TEXT    NOT NULL CHECK (content_type IN ('text', 'file')),
  received_at  INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, event_id)
) WITHOUT ROWID;

-- One row per app per tenant: everything the inventory table shows.
CREATE TABLE IF NOT EXISTS app_stats (
  tenant_id          TEXT    NOT NULL,
  app_domain         TEXT    NOT NULL,
  event_count        INTEGER NOT NULL DEFAULT 0,
  input_count        INTEGER NOT NULL DEFAULT 0,
  file_count         INTEGER NOT NULL DEFAULT 0,
  user_count         INTEGER NOT NULL DEFAULT 0,
  first_seen         INTEGER NOT NULL,
  last_seen          INTEGER NOT NULL,
  verdict            TEXT    NOT NULL DEFAULT 'unreviewed'
                     CHECK (verdict IN ('unreviewed', 'allowed', 'blocked')),
  verdict_updated_at INTEGER,
  PRIMARY KEY (tenant_id, app_domain)
) WITHOUT ROWID;

-- Per user per app: distinct user counts and "top users".
CREATE TABLE IF NOT EXISTS app_users (
  tenant_id   TEXT    NOT NULL,
  app_domain  TEXT    NOT NULL,
  user        TEXT    NOT NULL,
  event_count INTEGER NOT NULL DEFAULT 0,
  last_seen   INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, app_domain, user)
) WITHOUT ROWID;

-- Per day per app: the usage-over-time chart.
CREATE TABLE IF NOT EXISTS app_daily (
  tenant_id   TEXT    NOT NULL,
  app_domain  TEXT    NOT NULL,
  day         TEXT    NOT NULL,            -- YYYY-MM-DD, UTC
  event_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, app_domain, day)
) WITHOUT ROWID;
`;
