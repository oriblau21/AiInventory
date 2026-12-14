export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS events (
  tenant_id    TEXT    NOT NULL,
  event_id     TEXT    NOT NULL,
  user         TEXT    NOT NULL,
  app_domain   TEXT    NOT NULL,
  ts           INTEGER NOT NULL,
  direction    TEXT    NOT NULL CHECK (direction IN ('input', 'output')),
  content_type TEXT    NOT NULL CHECK (content_type IN ('text', 'file')),
  received_at  INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, event_id)
) WITHOUT ROWID;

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
  violation_count     INTEGER NOT NULL DEFAULT 0,
  violation_last_seen INTEGER,
  PRIMARY KEY (tenant_id, app_domain)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS app_users (
  tenant_id   TEXT    NOT NULL,
  app_domain  TEXT    NOT NULL,
  user        TEXT    NOT NULL,
  event_count INTEGER NOT NULL DEFAULT 0,
  last_seen   INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, app_domain, user)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS app_daily (
  tenant_id   TEXT    NOT NULL,
  app_domain  TEXT    NOT NULL,
  day         TEXT    NOT NULL,
  event_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, app_domain, day)
) WITHOUT ROWID;
`;

export const ADDED_COLUMNS: ReadonlyArray<{ table: string; column: string; sql: string }> = [
  {
    table: 'app_stats',
    column: 'violation_count',
    sql: 'ALTER TABLE app_stats ADD COLUMN violation_count INTEGER NOT NULL DEFAULT 0',
  },
  {
    table: 'app_stats',
    column: 'violation_last_seen',
    sql: 'ALTER TABLE app_stats ADD COLUMN violation_last_seen INTEGER',
  },
];
