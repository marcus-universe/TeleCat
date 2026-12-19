//! Persistence: SQLite (desktop) or Postgres (Docker) through sqlx's `Any` driver.
//! Projects are stored as a compacted Yjs state plus the updates appended since then.

use anyhow::{Context, Result};
use serde::Serialize;
use sqlx::any::{install_default_drivers, AnyPoolOptions};
use sqlx::{AnyPool, Row};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Backend {
    Sqlite,
    Postgres,
}

#[derive(Clone)]
pub struct Store {
    pool: AnyPool,
    backend: Backend,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSummary {
    pub id: String,
    pub name: String,
    /// Unix milliseconds
    pub created_at: i64,
    pub updated_at: i64,
}

/// Saved appearance settings (colours, typography, speed, mirroring, rotation), shared by all clients
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Preset {
    pub id: String,
    pub name: String,
    /// Opaque to the server: the client's settings object
    pub data: serde_json::Value,
    pub updated_at: i64,
}

/// Every request is checked: noting each use would mean one write per request
const TOKEN_USE_PRECISION_MS: i64 = 60 * 60 * 1000;

/// Raw persisted document: compacted state + pending incremental updates (in order)
pub struct StoredDoc {
    pub state: Option<Vec<u8>>,
    pub updates: Vec<Vec<u8>>,
}

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or_default()
}

const SQLITE_SCHEMA: &str = r"
CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS project_state (
    project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
    state BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS project_updates (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    data BLOB NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_project_updates ON project_updates(project_id, seq);
CREATE TABLE IF NOT EXISTS auth_tokens (
    token_hash TEXT PRIMARY KEY,
    created_at BIGINT NOT NULL,
    last_used BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS server_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS presets (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    data TEXT NOT NULL,
    updated_at BIGINT NOT NULL
);
";

const POSTGRES_SCHEMA: &str = r"
CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS project_state (
    project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
    state BYTEA NOT NULL
);
CREATE TABLE IF NOT EXISTS project_updates (
    seq BIGSERIAL PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    data BYTEA NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_project_updates ON project_updates(project_id, seq);
CREATE TABLE IF NOT EXISTS auth_tokens (
    token_hash TEXT PRIMARY KEY,
    created_at BIGINT NOT NULL,
    last_used BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS server_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS presets (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    data TEXT NOT NULL,
    updated_at BIGINT NOT NULL
);
";

impl Store {
    /// `sqlite://path/to/file.sqlite`, `sqlite::memory:` or `postgres://…`
    pub async fn connect(url: &str) -> Result<Self> {
        install_default_drivers();
        let backend = if url.starts_with("postgres") {
            Backend::Postgres
        } else {
            Backend::Sqlite
        };
        // `sqlite://C:/…` would lose the drive letter in URL parsing (Any driver); `sqlite:C:/…` keeps it
        let url = match url.strip_prefix("sqlite://") {
            Some(rest) if backend == Backend::Sqlite => format!("sqlite:{rest}"),
            _ => url.to_string(),
        };
        let url = if backend == Backend::Sqlite && !url.contains("mode=") && !url.contains(":memory:") {
            // Create the database file on first start
            format!("{url}{}mode=rwc", if url.contains('?') { "&" } else { "?" })
        } else {
            url
        };
        let max = if backend == Backend::Sqlite { 1 } else { 8 };
        let pool = AnyPoolOptions::new()
            .max_connections(max)
            .connect(&url)
            .await
            .with_context(|| format!("connecting to database ({backend:?})"))?;
        let store = Store { pool, backend };
        store.migrate().await?;
        Ok(store)
    }

    async fn migrate(&self) -> Result<()> {
        if self.backend == Backend::Sqlite {
            sqlx::query("PRAGMA foreign_keys = ON").execute(&self.pool).await?;
            sqlx::query("PRAGMA journal_mode = WAL").execute(&self.pool).await.ok();
        }
        let schema = match self.backend {
            Backend::Sqlite => SQLITE_SCHEMA,
            Backend::Postgres => POSTGRES_SCHEMA,
        };
        for statement in schema.split(';').map(str::trim).filter(|s| !s.is_empty()) {
            sqlx::query(statement).execute(&self.pool).await?;
        }
        Ok(())
    }

    // ---------- projects ----------

    pub async fn list_projects(&self) -> Result<Vec<ProjectSummary>> {
        let rows = sqlx::query("SELECT id, name, created_at, updated_at FROM projects ORDER BY updated_at DESC")
            .fetch_all(&self.pool)
            .await?;
        Ok(rows.iter().map(row_to_summary).collect())
    }

    pub async fn get_project(&self, id: &str) -> Result<Option<ProjectSummary>> {
        let row = sqlx::query("SELECT id, name, created_at, updated_at FROM projects WHERE id = $1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await?;
        Ok(row.as_ref().map(row_to_summary))
    }

    pub async fn create_project(&self, id: &str, name: &str, state: Option<&[u8]>) -> Result<ProjectSummary> {
        let now = now_ms();
        let mut tx = self.pool.begin().await?;
        sqlx::query("INSERT INTO projects (id, name, created_at, updated_at) VALUES ($1, $2, $3, $4)")
            .bind(id)
            .bind(name)
            .bind(now)
            .bind(now)
            .execute(&mut *tx)
            .await?;
        if let Some(state) = state {
            sqlx::query("INSERT INTO project_state (project_id, state) VALUES ($1, $2)")
                .bind(id)
                .bind(state)
                .execute(&mut *tx)
                .await?;
        }
        tx.commit().await?;
        Ok(ProjectSummary { id: id.into(), name: name.into(), created_at: now, updated_at: now })
    }

    pub async fn rename_project(&self, id: &str, name: &str) -> Result<bool> {
        let res = sqlx::query("UPDATE projects SET name = $1, updated_at = $2 WHERE id = $3")
            .bind(name)
            .bind(now_ms())
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn delete_project(&self, id: &str) -> Result<bool> {
        // Explicit child deletes: the Any driver does not guarantee FK cascades on every backend
        let mut tx = self.pool.begin().await?;
        sqlx::query("DELETE FROM project_updates WHERE project_id = $1").bind(id).execute(&mut *tx).await?;
        sqlx::query("DELETE FROM project_state WHERE project_id = $1").bind(id).execute(&mut *tx).await?;
        let res = sqlx::query("DELETE FROM projects WHERE id = $1").bind(id).execute(&mut *tx).await?;
        tx.commit().await?;
        Ok(res.rows_affected() > 0)
    }

    // ---------- document state ----------

    pub async fn load_doc(&self, id: &str) -> Result<StoredDoc> {
        let state = sqlx::query("SELECT state FROM project_state WHERE project_id = $1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await?
            .map(|row| row.get::<Vec<u8>, _>(0));
        let updates = sqlx::query("SELECT data FROM project_updates WHERE project_id = $1 ORDER BY seq")
            .bind(id)
            .fetch_all(&self.pool)
            .await?
            .iter()
            .map(|row| row.get::<Vec<u8>, _>(0))
            .collect();
        Ok(StoredDoc { state, updates })
    }

    pub async fn append_update(&self, id: &str, update: &[u8]) -> Result<()> {
        sqlx::query("INSERT INTO project_updates (project_id, data) VALUES ($1, $2)")
            .bind(id)
            .bind(update)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    /// Replaces state + pending updates with one compacted state
    pub async fn compact(&self, id: &str, state: &[u8]) -> Result<()> {
        let mut tx = self.pool.begin().await?;
        sqlx::query("DELETE FROM project_updates WHERE project_id = $1").bind(id).execute(&mut *tx).await?;
        sqlx::query("DELETE FROM project_state WHERE project_id = $1").bind(id).execute(&mut *tx).await?;
        sqlx::query("INSERT INTO project_state (project_id, state) VALUES ($1, $2)")
            .bind(id)
            .bind(state)
            .execute(&mut *tx)
            .await?;
        sqlx::query("UPDATE projects SET updated_at = $1 WHERE id = $2")
            .bind(now_ms())
            .bind(id)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }

    // ---------- auth tokens ----------

    pub async fn insert_token(&self, token_hash: &str) -> Result<()> {
        let now = now_ms();
        sqlx::query("INSERT INTO auth_tokens (token_hash, created_at, last_used) VALUES ($1, $2, $3)")
            .bind(token_hash)
            .bind(now)
            .bind(now)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn token_exists(&self, token_hash: &str) -> Result<bool> {
        let Some(row) = sqlx::query("SELECT last_used FROM auth_tokens WHERE token_hash = $1")
            .bind(token_hash)
            .fetch_optional(&self.pool)
            .await?
        else {
            return Ok(false);
        };
        let now = now_ms();
        if now - row.get::<i64, _>(0) > TOKEN_USE_PRECISION_MS {
            sqlx::query("UPDATE auth_tokens SET last_used = $1 WHERE token_hash = $2")
                .bind(now)
                .bind(token_hash)
                .execute(&self.pool)
                .await?;
        }
        Ok(true)
    }

    pub async fn clear_tokens(&self) -> Result<()> {
        sqlx::query("DELETE FROM auth_tokens").execute(&self.pool).await?;
        Ok(())
    }

    // ---------- settings ----------

    pub async fn get_setting(&self, key: &str) -> Result<Option<String>> {
        Ok(sqlx::query("SELECT value FROM server_settings WHERE key = $1")
            .bind(key)
            .fetch_optional(&self.pool)
            .await?
            .map(|row| row.get::<String, _>(0)))
    }

    pub async fn set_setting(&self, key: &str, value: Option<&str>) -> Result<()> {
        sqlx::query("DELETE FROM server_settings WHERE key = $1").bind(key).execute(&self.pool).await?;
        if let Some(value) = value {
            sqlx::query("INSERT INTO server_settings (key, value) VALUES ($1, $2)")
                .bind(key)
                .bind(value)
                .execute(&self.pool)
                .await?;
        }
        Ok(())
    }

    // ---------- presets ----------

    pub async fn list_presets(&self) -> Result<Vec<Preset>> {
        let rows = sqlx::query("SELECT id, name, data, updated_at FROM presets ORDER BY name")
            .fetch_all(&self.pool)
            .await?;
        Ok(rows
            .iter()
            .map(|row| Preset {
                id: row.get(0),
                name: row.get(1),
                data: serde_json::from_str(&row.get::<String, _>(2)).unwrap_or_default(),
                updated_at: row.get(3),
            })
            .collect())
    }

    /// Creates the preset or replaces name and data of an existing one
    pub async fn save_preset(&self, id: &str, name: &str, data: &serde_json::Value) -> Result<Preset> {
        let now = now_ms();
        let json = data.to_string();
        let mut tx = self.pool.begin().await?;
        sqlx::query("DELETE FROM presets WHERE id = $1").bind(id).execute(&mut *tx).await?;
        sqlx::query("INSERT INTO presets (id, name, data, updated_at) VALUES ($1, $2, $3, $4)")
            .bind(id)
            .bind(name)
            .bind(json)
            .bind(now)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(Preset { id: id.into(), name: name.into(), data: data.clone(), updated_at: now })
    }

    pub async fn preset_exists(&self, id: &str) -> Result<bool> {
        Ok(sqlx::query("SELECT 1 FROM presets WHERE id = $1").bind(id).fetch_optional(&self.pool).await?.is_some())
    }

    pub async fn delete_preset(&self, id: &str) -> Result<bool> {
        let res = sqlx::query("DELETE FROM presets WHERE id = $1").bind(id).execute(&self.pool).await?;
        Ok(res.rows_affected() > 0)
    }
}

fn row_to_summary(row: &sqlx::any::AnyRow) -> ProjectSummary {
    ProjectSummary {
        id: row.get("id"),
        name: row.get("name"),
        created_at: row.get("created_at"),
        updated_at: row.get("updated_at"),
    }
}
