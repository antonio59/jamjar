import Database from 'better-sqlite3';
import { v4 as uuidv4 } from 'uuid';
import bcrypt from 'bcryptjs';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import { publishRequestChange } from './requestEvents.js';
import { trackKey } from './trackIdentity.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '../data/jamjar.db');

// Ensure data directory exists
const dataDir = path.dirname(DB_PATH);
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');

// Create tables
db.exec(`
  CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    applied_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

export const VALID_PROFILES = ['yoto', 'dap', 'sebastiano'];
export const ADULT_PROFILES = new Set(['sebastiano']);
export function isAdultProfile(profile) {
  return ADULT_PROFILES.has(profile);
}

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    pin TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('parent', 'child')),
    profile TEXT CHECK(profile IN ('yoto', 'dap', 'sebastiano')),
    display_name TEXT,
    avatar_emoji TEXT DEFAULT '👤',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  
  CREATE TABLE IF NOT EXISTS requests (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    profile TEXT NOT NULL CHECK(profile IN ('yoto', 'dap', 'sebastiano')),
    title TEXT NOT NULL,
    url TEXT,
    type TEXT NOT NULL CHECK(type IN ('music', 'audiobook', 'video')),
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected', 'downloading', 'completed', 'failed')),
    search_query TEXT NOT NULL,
    thumbnail TEXT,
    duration TEXT,
    approved_by TEXT,
    approved_at DATETIME,
    rejected_reason TEXT,
    downloaded_at DATETIME,
    file_path TEXT,
    file_size_bytes INTEGER,
    files TEXT,
    synced_at DATETIME,
    error_message TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id),
    FOREIGN KEY (approved_by) REFERENCES users(id)
  );
  
  CREATE TABLE IF NOT EXISTS blocked_keywords (
    id TEXT PRIMARY KEY,
    keyword TEXT NOT NULL UNIQUE,
    added_by TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (added_by) REFERENCES users(id)
  );
  
  CREATE TABLE IF NOT EXISTS sessions (
    session_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    expires_at DATETIME NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE INDEX IF NOT EXISTS idx_requests_status ON requests(status);
  CREATE INDEX IF NOT EXISTS idx_requests_profile ON requests(profile);
  CREATE INDEX IF NOT EXISTS idx_requests_created ON requests(created_at);
  CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
  CREATE INDEX IF NOT EXISTS idx_requests_title ON requests(title);
`);

// Migrations — run once, idempotent via schema_migrations version tracking
const migrations = [
  {
    version: 1,
    up() {
      try {
        db.exec('ALTER TABLE requests ADD COLUMN artist TEXT');
        db.exec('CREATE INDEX IF NOT EXISTS idx_requests_artist ON requests(artist)');
        // Backfill artist from "Artist - Title" format
        db.exec(`
          UPDATE requests
          SET artist = TRIM(SUBSTR(title, 1, INSTR(title, ' - ') - 1))
          WHERE artist IS NULL AND INSTR(title, ' - ') > 0
        `);
      } catch {} // Column may already exist on retry
    },
  },
  {
    version: 2,
    up() {
      // Files live on this server; the column never held an Internxt URL
      try {
        db.exec('ALTER TABLE requests RENAME COLUMN internxt_url TO file_path');
      } catch {} // Fresh databases are already created with file_path
    },
  },
  {
    version: 3,
    up() {
      try {
        db.exec(
          'ALTER TABLE users ADD COLUMN credentials_changed_at INTEGER NOT NULL DEFAULT 0'
        );
      } catch {} // Column may already exist on retry
    },
  },
  {
    version: 4,
    up() {
      try {
        db.exec('ALTER TABLE requests ADD COLUMN file_size_bytes INTEGER');
      } catch {} // Column may already exist on retry
    },
  },
  {
    version: 5,
    up() {
      // Canonical dedupe key — "(Clean)" and "(Official Video)" uploads of the
      // same recording share a track_key, which is what duplicate tracking and
      // same-device file reuse key off.
      try {
        db.exec('ALTER TABLE requests ADD COLUMN track_key TEXT');
      } catch {} // Column may already exist on retry
      db.exec('CREATE INDEX IF NOT EXISTS idx_requests_track_key ON requests(track_key)');
      const rows = db.prepare('SELECT id, title FROM requests WHERE track_key IS NULL').all();
      const update = db.prepare('UPDATE requests SET track_key = ? WHERE id = ?');
      for (const r of rows) update.run(trackKey(r.title), r.id);
    },
  },
  {
    version: 6,
    up() {
      // 'video' requests download through the same pipeline as music but land
      // as Rockbox-playable .mpg files. SQLite can't edit a CHECK constraint,
      // so the requests table is rebuilt in place.
      const row = db
        .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'requests'")
        .get();
      if (!row || row.sql.includes("'video'")) return;
      const allCols = [
        'id', 'user_id', 'profile', 'title', 'url', 'type', 'status',
        'search_query', 'thumbnail', 'duration', 'approved_by', 'approved_at',
        'rejected_reason', 'downloaded_at', 'file_path', 'file_size_bytes',
        'error_message', 'created_at', 'updated_at', 'artist', 'track_key',
      ];
      const existing = new Set(
        db.prepare('PRAGMA table_info(requests)').all().map((c) => c.name)
      );
      const copyCols = allCols.filter((c) => existing.has(c)).join(', ');
      db.transaction(() => {
        db.exec(`
          CREATE TABLE requests_new (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            profile TEXT NOT NULL CHECK(profile IN ('yoto', 'dap')),
            title TEXT NOT NULL,
            url TEXT,
            type TEXT NOT NULL CHECK(type IN ('music', 'audiobook', 'video')),
            status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected', 'downloading', 'completed', 'failed')),
            search_query TEXT NOT NULL,
            thumbnail TEXT,
            duration TEXT,
            approved_by TEXT,
            approved_at DATETIME,
            rejected_reason TEXT,
            downloaded_at DATETIME,
            file_path TEXT,
            file_size_bytes INTEGER,
            error_message TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            artist TEXT,
            track_key TEXT,
            FOREIGN KEY (user_id) REFERENCES users(id),
            FOREIGN KEY (approved_by) REFERENCES users(id)
          );
          INSERT INTO requests_new (${copyCols})
            SELECT ${copyCols} FROM requests;
          DROP TABLE requests;
          ALTER TABLE requests_new RENAME TO requests;
          CREATE INDEX idx_requests_status ON requests(status);
          CREATE INDEX idx_requests_profile ON requests(profile);
          CREATE INDEX idx_requests_created ON requests(created_at);
          CREATE INDEX idx_requests_title ON requests(title);
          CREATE INDEX idx_requests_artist ON requests(artist);
          CREATE INDEX idx_requests_track_key ON requests(track_key);
        `);
      })();
    },
  },
  {
    version: 7,
    up() {
      // JSON array of every stored file for a request — audiobooks commonly
      // arrive as multi-part uploads where file_path alone can't list them.
      try {
        db.exec('ALTER TABLE requests ADD COLUMN files TEXT');
      } catch {} // Column may already exist on retry
    },
  },
  {
    version: 8,
    up() {
      // Izzy's device changed from an iPod to a HiBy R1 — profile key
      // 'ipod' becomes 'dap'. SQLite can't edit a CHECK constraint, so both
      // constrained tables are rebuilt in place, translating the profile
      // value and stored download paths as they copy.
      const constraintHasIpod = (table) => {
        const row = db
          .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?")
          .get(table);
        return !!row && row.sql.includes("'ipod'");
      };
      // Columns are read from the existing table so this survives any past
      // schema drift; profile and path columns get translated on the fly.
      const copyFrom = (table) => {
        const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
        const select = cols
          .map((c) => {
            if (c === 'profile') return "CASE WHEN profile = 'ipod' THEN 'dap' ELSE profile END AS profile";
            if (c === 'file_path' || c === 'files') return `REPLACE(${c}, '/api/downloads/ipod/', '/api/downloads/dap/') AS ${c}`;
            return c;
          })
          .join(', ');
        return { cols: cols.join(', '), select };
      };

      // Dropping a table that's the target of foreign keys requires FK
      // enforcement off for the duration — the pragma only applies outside
      // a transaction, so it brackets the whole rebuild.
      const rebuildNeeded =
        constraintHasIpod('users') || constraintHasIpod('requests');
      if (rebuildNeeded) db.pragma('foreign_keys = OFF');
      try {
        db.transaction(() => {
        if (constraintHasIpod('users')) {
          const { cols, select } = copyFrom('users');
          db.exec(`
            CREATE TABLE users_new (
              id TEXT PRIMARY KEY,
              username TEXT UNIQUE NOT NULL,
              pin TEXT NOT NULL,
              role TEXT NOT NULL CHECK(role IN ('parent', 'child')),
              profile TEXT CHECK(profile IN ('yoto', 'dap')),
              display_name TEXT,
              avatar_emoji TEXT DEFAULT '👤',
              created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
              credentials_changed_at INTEGER NOT NULL DEFAULT 0
            );
            INSERT INTO users_new (${cols}) SELECT ${select} FROM users;
            DROP TABLE users;
            ALTER TABLE users_new RENAME TO users;
          `);
        }
        if (constraintHasIpod('requests')) {
          const { cols, select } = copyFrom('requests');
          db.exec(`
            CREATE TABLE requests_new (
              id TEXT PRIMARY KEY,
              user_id TEXT NOT NULL,
              profile TEXT NOT NULL CHECK(profile IN ('yoto', 'dap')),
              title TEXT NOT NULL,
              url TEXT,
              type TEXT NOT NULL CHECK(type IN ('music', 'audiobook', 'video')),
              status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected', 'downloading', 'completed', 'failed')),
              search_query TEXT NOT NULL,
              thumbnail TEXT,
              duration TEXT,
              approved_by TEXT,
              approved_at DATETIME,
              rejected_reason TEXT,
              downloaded_at DATETIME,
              file_path TEXT,
              file_size_bytes INTEGER,
              error_message TEXT,
              created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
              updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
              artist TEXT,
              track_key TEXT,
              files TEXT,
              FOREIGN KEY (user_id) REFERENCES users(id),
              FOREIGN KEY (approved_by) REFERENCES users(id)
            );
            INSERT INTO requests_new (${cols}) SELECT ${select} FROM requests;
            DROP TABLE requests;
            ALTER TABLE requests_new RENAME TO requests;
            CREATE INDEX idx_requests_status ON requests(status);
            CREATE INDEX idx_requests_profile ON requests(profile);
            CREATE INDEX idx_requests_created ON requests(created_at);
            CREATE INDEX idx_requests_title ON requests(title);
            CREATE INDEX idx_requests_artist ON requests(artist);
            CREATE INDEX idx_requests_track_key ON requests(track_key);
          `);
        }
        })();
      } finally {
        if (rebuildNeeded) db.pragma('foreign_keys = ON');
      }
    },
  },
  {
    version: 9,
    up() {
      // Track when a kid/parent marked a completed item as synced onto their
      // device, and store family-level settings (e.g. notification webhook).
      try {
        db.exec('ALTER TABLE requests ADD COLUMN synced_at DATETIME');
      } catch {} // Column may already exist on fresh databases
      db.exec(`
        CREATE TABLE IF NOT EXISTS app_settings (
          key TEXT PRIMARY KEY,
          value TEXT,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
      `);
    },
  },
  {
    version: 10,
    up() {
      // Add 'sebastiano' (Denon USB music system) to the profile CHECK
      // constraints on users and requests. SQLite requires rebuilding the
      // tables in place to widen a CHECK constraint.
      const needsSebastiano = (table) => {
        const row = db
          .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?")
          .get(table);
        return !!row && !row.sql.includes("'sebastiano'");
      };

      const rebuildUsers = needsSebastiano('users');
      const rebuildRequests = needsSebastiano('requests');
      if (!rebuildUsers && !rebuildRequests) return;

      const existingCols = (table) =>
        db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name).join(', ');

      db.pragma('foreign_keys = OFF');
      try {
        db.transaction(() => {
          if (rebuildUsers) {
            const cols = existingCols('users');
            db.exec(`
              CREATE TABLE users_new (
                id TEXT PRIMARY KEY,
                username TEXT UNIQUE NOT NULL,
                pin TEXT NOT NULL,
                role TEXT NOT NULL CHECK(role IN ('parent', 'child')),
                profile TEXT CHECK(profile IN ('yoto', 'dap', 'sebastiano')),
                display_name TEXT,
                avatar_emoji TEXT DEFAULT '👤',
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                credentials_changed_at INTEGER NOT NULL DEFAULT 0
              );
              INSERT INTO users_new (${cols}) SELECT ${cols} FROM users;
              DROP TABLE users;
              ALTER TABLE users_new RENAME TO users;
            `);
          }
          if (rebuildRequests) {
            const cols = existingCols('requests');
            db.exec(`
              CREATE TABLE requests_new (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                profile TEXT NOT NULL CHECK(profile IN ('yoto', 'dap', 'sebastiano')),
                title TEXT NOT NULL,
                url TEXT,
                type TEXT NOT NULL CHECK(type IN ('music', 'audiobook', 'video')),
                status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected', 'downloading', 'completed', 'failed')),
                search_query TEXT NOT NULL,
                thumbnail TEXT,
                duration TEXT,
                approved_by TEXT,
                approved_at DATETIME,
                rejected_reason TEXT,
                downloaded_at DATETIME,
                file_path TEXT,
                file_size_bytes INTEGER,
                error_message TEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                artist TEXT,
                track_key TEXT,
                files TEXT,
                synced_at DATETIME,
                FOREIGN KEY (user_id) REFERENCES users(id),
                FOREIGN KEY (approved_by) REFERENCES users(id)
              );
              INSERT INTO requests_new (${cols}) SELECT ${cols} FROM requests;
              DROP TABLE requests;
              ALTER TABLE requests_new RENAME TO requests;
              CREATE INDEX idx_requests_status ON requests(status);
              CREATE INDEX idx_requests_profile ON requests(profile);
              CREATE INDEX idx_requests_created ON requests(created_at);
              CREATE INDEX idx_requests_title ON requests(title);
              CREATE INDEX idx_requests_artist ON requests(artist);
              CREATE INDEX idx_requests_track_key ON requests(track_key);
            `);
          }
        })();
      } finally {
        db.pragma('foreign_keys = ON');
      }
    },
  },
];

const applied = new Set(
  db.prepare('SELECT version FROM schema_migrations').all().map((r) => r.version)
);
for (const m of migrations) {
  if (!applied.has(m.version)) {
    m.up();
    db.prepare('INSERT INTO schema_migrations (version) VALUES (?)').run(m.version);
  }
}

// Helper functions
export function createUser(username, pin, role, profile = null, displayName = null, avatarEmoji = '👤') {
  const id = uuidv4();
  const hashedPin = bcrypt.hashSync(pin, 12);
  const stmt = db.prepare(
    'INSERT INTO users (id, username, pin, role, profile, display_name, avatar_emoji) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  stmt.run(id, username, hashedPin, role, profile, displayName, avatarEmoji);
  return { id, username, role, profile, display_name: displayName, avatar_emoji: avatarEmoji };
}

export function getUserByUsername(username) {
  const stmt = db.prepare('SELECT * FROM users WHERE username = ?');
  return stmt.get(username);
}

export function getUserById(id) {
  const stmt = db.prepare('SELECT id, username, role, profile, display_name, avatar_emoji, created_at, credentials_changed_at FROM users WHERE id = ?');
  return stmt.get(id);
}

export function listUsers() {
  return db
    .prepare(
      `SELECT id, username, role, profile, display_name, avatar_emoji, created_at
       FROM users ORDER BY role DESC, username`
    )
    .all();
}

// Bumping credentials_changed_at also invalidates access tokens issued before
// the rotation, which outlive the sessions they were minted from.
export function updateUserPin(id, pin) {
  const stmt = db.prepare(
    'UPDATE users SET pin = ?, credentials_changed_at = ? WHERE id = ?'
  );
  const info = stmt.run(bcrypt.hashSync(pin, 12), Date.now(), id);
  if (info.changes === 0) return null;
  deleteSessionsForUser(id);
  return getUserById(id);
}

export function updateUser(id, { displayName, avatarEmoji }) {
  const current = getUserById(id);
  if (!current) return null;
  db.prepare('UPDATE users SET display_name = ?, avatar_emoji = ? WHERE id = ?').run(
    displayName ?? current.display_name,
    avatarEmoji ?? current.avatar_emoji,
    id
  );
  return getUserById(id);
}

export function deleteUser(id) {
  deleteSessionsForUser(id);
  return db.prepare('DELETE FROM users WHERE id = ?').run(id).changes > 0;
}

export function countRequestsByUser(id) {
  return db.prepare('SELECT COUNT(*) AS n FROM requests WHERE user_id = ?').get(id).n;
}

export function deleteSessionsForUser(id) {
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
}

export async function verifyPin(username, pin) {
  const user = getUserByUsername(username);
  // Always run bcrypt compare (even on missing user) to prevent timing attacks
  const hashToCheck = user ? user.pin : '$2a$12$invalidhashfortimingprotection000000000000000000000000';
  const valid = await bcrypt.compare(pin, hashToCheck);
  if (!user || !valid) return null;
  return user;
}

// Request functions
export function createRequest(userId, profile, title, url, type, searchQuery, thumbnail, duration, artist = null) {
  const id = uuidv4();
  const stmt = db.prepare(
    `INSERT INTO requests (id, user_id, profile, title, url, type, status, search_query, thumbnail, duration, artist, track_key)
     VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?)`
  );
  stmt.run(id, userId, profile, title, url, type, searchQuery, thumbnail, duration, artist, trackKey(title));
  const request = getRequestById(id);
  publishRequestChange({ type: 'created', request });
  return request;
}

// The files column is stored as JSON text; callers always want the array.
function parseRequestRow(row) {
  if (!row) return row;
  if (typeof row.files === 'string') {
    try {
      row = { ...row, files: JSON.parse(row.files) };
    } catch {
      row = { ...row, files: [] };
    }
  }
  return row;
}

export function getRequestById(id) {
  const stmt = db.prepare(`
    SELECT r.*, u.display_name AS requester_name, u.avatar_emoji AS requester_avatar
    FROM requests r
    LEFT JOIN users u ON r.user_id = u.id
    WHERE r.id = ?
  `);
  return parseRequestRow(stmt.get(id));
}

// Completed rows count as duplicates on the canonical track_key when the row
// has one, else on the raw title (pre-migration or keyless rows).
const DUPLICATE_COUNT_SQL = `
  (SELECT COUNT(*) FROM requests r2
   WHERE r2.status = 'completed'
     AND ((r.track_key IS NOT NULL AND r2.track_key = r.track_key)
          OR (r.track_key IS NULL AND LOWER(r2.title) = LOWER(r.title))))
`;

// Returns all requests with a download_count field showing how many times
// a track with the same identity has been successfully completed
export function getAllRequests() {
  return db.prepare(`
    SELECT r.*, u.display_name AS requester_name, u.avatar_emoji AS requester_avatar,
           ${DUPLICATE_COUNT_SQL} AS download_count
    FROM requests r
    LEFT JOIN users u ON r.user_id = u.id
    ORDER BY r.created_at DESC
  `).all().map(parseRequestRow);
}

export function getPendingRequests() {
  const stmt = db.prepare(`
    SELECT r.*, u.display_name AS requester_name, u.avatar_emoji AS requester_avatar
    FROM requests r
    LEFT JOIN users u ON r.user_id = u.id
    WHERE r.status = 'pending'
    ORDER BY r.created_at DESC
  `);
  return stmt.all().map(parseRequestRow);
}

export function getPendingCount() {
  return db.prepare("SELECT COUNT(*) AS count FROM requests WHERE status = 'pending'").get().count;
}

export function getRequestsByProfile(profile) {
  return db.prepare(`
    SELECT r.*, u.display_name AS requester_name, u.avatar_emoji AS requester_avatar,
           ${DUPLICATE_COUNT_SQL} AS download_count
    FROM requests r
    LEFT JOIN users u ON r.user_id = u.id
    WHERE r.profile = ?
    ORDER BY r.created_at DESC
  `).all(profile).map(parseRequestRow);
}

// Completed tracks on the other kid's device profile that aren't already
// completed or in-flight on the caller's profile — powers "Sister's picks".
// Adult profiles (e.g. Sebastiano) are never surfaced into kids' discovery.
export function getFamilyLibrary(targetProfile) {
  if (!['yoto', 'dap'].includes(targetProfile)) return [];
  const otherKidProfile = targetProfile === 'yoto' ? 'dap' : 'yoto';

  const rows = db.prepare(`
    SELECT r.*, u.display_name AS requester_name, u.avatar_emoji AS requester_avatar
    FROM requests r
    LEFT JOIN users u ON r.user_id = u.id
    WHERE r.status = 'completed'
      AND r.profile = ?
    ORDER BY COALESCE(r.downloaded_at, r.created_at) DESC
  `).all(otherKidProfile).map(parseRequestRow);

  // Exclude tracks already present or in-flight on targetProfile
  const existingKeys = new Set(
    db.prepare(`
      SELECT track_key, type FROM requests
      WHERE profile = ? AND status IN ('pending', 'approved', 'downloading', 'completed')
    `).all(targetProfile).map((r) => `${r.type}:${r.track_key || ''}`),
  );

  const seen = new Set();
  const out = [];
  for (const r of rows) {
    const k = `${r.type}:${r.track_key || r.title.toLowerCase()}`;
    if (existingKeys.has(k) || seen.has(k)) continue;
    seen.add(k);
    out.push(r);
  }
  return out;
}

export function renameRequest(requestId, title, artist = null) {
  db.prepare(
    `UPDATE requests SET title = ?, artist = ?, track_key = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`
  ).run(title, artist, trackKey(title), requestId);
  const request = getRequestById(requestId);
  if (request) publishRequestChange({ type: 'updated', request });
  return request;
}

export function setRequestSynced(requestId, synced) {
  db.prepare(
    `UPDATE requests SET synced_at = CASE WHEN ? THEN CURRENT_TIMESTAMP ELSE NULL END, updated_at = CURRENT_TIMESTAMP WHERE id = ?`
  ).run(synced ? 1 : 0, requestId);
  const request = getRequestById(requestId);
  if (request) publishRequestChange({ type: 'updated', request });
  return request;
}

// Per-device duplicate picture for a track key: completed copies on each
// profile plus same-profile requests still in flight (pending → downloading),
// so a second identical request is visible before the first one even lands.
// When a request type is given, only same-type rows count — the MP3 of a song
// doesn't make its music video a duplicate.
export function getDuplicateInfo(key, profile, excludeId = null, type = null) {
  const empty = { count: 0, sameProfile: 0, otherProfile: 0, inFlight: 0 };
  if (!key) return empty;
  const rows = db.prepare(
    `SELECT id, profile, status, type FROM requests WHERE track_key = ?`
  ).all(key);
  const info = { ...empty };
  for (const r of rows) {
    if (r.id === excludeId) continue;
    if (type && r.type !== type) continue;
    if (r.status === 'completed') {
      if (r.profile === profile) info.sameProfile += 1;
      else info.otherProfile += 1;
    } else if (
      r.profile === profile &&
      ['pending', 'approved', 'downloading'].includes(r.status)
    ) {
      info.inFlight += 1;
    }
  }
  info.count = info.sameProfile + info.otherProfile;
  return info;
}

// Newest completed sibling of the same type on this device — the downloader
// points repeat requests at this file instead of downloading a second copy.
// Type matters: a video request mustn't be satisfied by the same track's MP3.
export function findCompletedTrackFile(key, profile, type = null) {
  if (!key) return null;
  return db.prepare(
    `SELECT file_path, file_size_bytes FROM requests
     WHERE track_key = ? AND profile = ? AND status = 'completed' AND file_path IS NOT NULL
       AND (? IS NULL OR type = ?)
     ORDER BY downloaded_at DESC LIMIT 1`
  ).get(key, profile, type, type) ?? null;
}

// Returns list of distinct artists from completed requests
export function getArtists(profile = null) {
  if (profile) {
    return db.prepare(
      "SELECT DISTINCT artist FROM requests WHERE artist IS NOT NULL AND profile = ? ORDER BY artist"
    ).all(profile).map((r) => r.artist);
  }
  return db.prepare(
    "SELECT DISTINCT artist FROM requests WHERE artist IS NOT NULL ORDER BY artist"
  ).all().map((r) => r.artist);
}

// Resets a completed/failed request back to approved so it can be re-downloaded
export function resetRequestForRetry(requestId) {
  db.prepare(
    `UPDATE requests SET status = 'approved', error_message = NULL, file_path = NULL,
     file_size_bytes = NULL, files = NULL, downloaded_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?`
  ).run(requestId);
  const request = getRequestById(requestId);
  publishRequestChange({ type: 'updated', request });
  return request;
}

export function approveRequest(requestId, approvedBy) {
  const stmt = db.prepare(
    `UPDATE requests SET status = 'approved', approved_by = ?, approved_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?`
  );
  stmt.run(approvedBy, requestId);
  const request = getRequestById(requestId);
  publishRequestChange({ type: 'updated', request });
  return request;
}

export function rejectRequest(requestId, reason) {
  const stmt = db.prepare(
    `UPDATE requests SET status = 'rejected', rejected_reason = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`
  );
  stmt.run(reason, requestId);
  const request = getRequestById(requestId);
  publishRequestChange({ type: 'updated', request });
  return request;
}

export function updateRequestStatus(requestId, status, errorMessage = null, filePath = null, fileSizeBytes = null) {
  const stmt = db.prepare(
    `UPDATE requests SET status = ?, error_message = ?, file_path = ?,
     file_size_bytes = CASE WHEN ? = 'completed' THEN ? ELSE NULL END,
     downloaded_at = CASE WHEN ? = 'completed' THEN CURRENT_TIMESTAMP ELSE downloaded_at END,
     updated_at = CURRENT_TIMESTAMP WHERE id = ?`
  );
  stmt.run(status, errorMessage, filePath, status, fileSizeBytes, status, requestId);
  const request = getRequestById(requestId);
  publishRequestChange({ type: 'updated', request });
  return request;
}

// Marks an audiobook request done with the files a parent uploaded through
// /requests/:id/upload. files is [{ name, size }] and file_path points at the
// first part so preview/download keep working for single-file requests too.
export function markUploadedWithFiles(requestId, files) {
  const first = files[0];
  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
  db.prepare(
    `UPDATE requests SET status = 'completed', error_message = NULL,
     file_path = ?, file_size_bytes = ?, files = ?,
     downloaded_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`
  ).run(
    first ? `/api/downloads/${first.profile}/${first.name}` : null,
    totalBytes,
    JSON.stringify(files),
    requestId
  );
  const request = getRequestById(requestId);
  publishRequestChange({ type: 'updated', request });
  return request;
}

export function deleteRequest(requestId) {
  const request = getRequestById(requestId);
  const stmt = db.prepare('DELETE FROM requests WHERE id = ?');
  stmt.run(requestId);
  publishRequestChange({ type: 'deleted', request });
}

// Generic / placeholder titles that pollute analytics — excluded from
// "Most Requested" / "Top Artists" but kept in raw data.
const GENERIC_TITLE_PATTERNS = [
  /^video from url$/i,
  /^youtube video$/i,
  /^untitled/i,
  /^song$/i,
  /^\s*$/,
];

function isGenericTitle(title) {
  if (!title) return true;
  return GENERIC_TITLE_PATTERNS.some((re) => re.test(title.trim()));
}

// Analytics functions
export function getAnalytics() {
  const totalRequests = db.prepare('SELECT COUNT(*) as count FROM requests').get().count;
  const pendingCount = db.prepare("SELECT COUNT(*) as count FROM requests WHERE status = 'pending'").get().count;
  const approvedCount = db.prepare("SELECT COUNT(*) as count FROM requests WHERE status = 'approved'").get().count;
  const completedCount = db.prepare("SELECT COUNT(*) as count FROM requests WHERE status = 'completed'").get().count;
  const rejectedCount = db.prepare("SELECT COUNT(*) as count FROM requests WHERE status = 'rejected'").get().count;
  const failedCount = db.prepare("SELECT COUNT(*) as count FROM requests WHERE status = 'failed'").get().count;

  const yotoCount = db.prepare("SELECT COUNT(*) as count FROM requests WHERE profile = 'yoto'").get().count;
  const dapCount = db.prepare("SELECT COUNT(*) as count FROM requests WHERE profile = 'dap'").get().count;
  const sebastianoCount = db.prepare("SELECT COUNT(*) as count FROM requests WHERE profile = 'sebastiano'").get().count;

  const musicCount = db.prepare("SELECT COUNT(*) as count FROM requests WHERE type = 'music'").get().count;
  const audiobookCount = db.prepare("SELECT COUNT(*) as count FROM requests WHERE type = 'audiobook'").get().count;
  const videoCount = db.prepare("SELECT COUNT(*) as count FROM requests WHERE type = 'video'").get().count;

  // Outcome-driven counts the dashboard surfaces
  const needsUpload = db.prepare(
    "SELECT COUNT(*) as count FROM requests WHERE type = 'audiobook' AND status = 'approved'"
  ).get().count;
  const completedThisWeek = db.prepare(
    "SELECT COUNT(*) as count FROM requests WHERE status = 'completed' AND downloaded_at >= datetime('now', '-7 days')"
  ).get().count;
  const completedLastWeek = db.prepare(
    `SELECT COUNT(*) as count FROM requests WHERE status = 'completed'
       AND downloaded_at >= datetime('now', '-14 days')
       AND downloaded_at <  datetime('now', '-7 days')`
  ).get().count;

  // Average download time (music only) in seconds
  const avgRow = db.prepare(
    `SELECT AVG((julianday(downloaded_at) - julianday(approved_at)) * 86400) as avg_seconds
     FROM requests
     WHERE type = 'music' AND status = 'completed'
       AND approved_at IS NOT NULL AND downloaded_at IS NOT NULL`
  ).get();
  const avgCompletionSeconds = avgRow?.avg_seconds ? Math.round(avgRow.avg_seconds) : null;

  // Requests over the last 14 days, bucketed by day (zero-filled below)
  const byDayRows = db.prepare(
    `SELECT DATE(created_at) as date, COUNT(*) as count
     FROM requests
     WHERE created_at >= date('now', '-14 days')
     GROUP BY DATE(created_at)
     ORDER BY date ASC`
  ).all();
  const byDayMap = Object.fromEntries(byDayRows.map((r) => [r.date, r.count]));
  const requestsByDay = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const iso = d.toISOString().slice(0, 10);
    requestsByDay.push({ date: iso, count: byDayMap[iso] || 0 });
  }

  // Top artists (completed downloads only — meaningful library signal)
  const topArtists = db.prepare(
    `SELECT artist, COUNT(*) as count FROM requests
     WHERE status = 'completed' AND artist IS NOT NULL AND TRIM(artist) <> ''
     GROUP BY artist ORDER BY count DESC LIMIT 5`
  ).all();

  // Most requested — keep raw top, then filter out generic titles client-friendly
  const rawTop = db.prepare(
    'SELECT title, COUNT(*) as times_requested FROM requests GROUP BY title ORDER BY times_requested DESC LIMIT 20'
  ).all();
  const topRequested = rawTop.filter((r) => !isGenericTitle(r.title)).slice(0, 10);

  const recentRequests = db.prepare(
    'SELECT * FROM requests ORDER BY created_at DESC LIMIT 20'
  ).all();

  const rejectionReasons = db.prepare(
    "SELECT rejected_reason, COUNT(*) as count FROM requests WHERE status = 'rejected' AND rejected_reason IS NOT NULL GROUP BY rejected_reason ORDER BY count DESC"
  ).all();

  return {
    total: totalRequests,
    pending: pendingCount,
    approved: approvedCount,
    completed: completedCount,
    rejected: rejectedCount,
    failed: failedCount,
    needsUpload,
    completedThisWeek,
    completedLastWeek,
    avgCompletionSeconds,
    byProfile: { yoto: yotoCount, dap: dapCount, sebastiano: sebastianoCount },
    byType: { music: musicCount, audiobook: audiobookCount, video: videoCount },
    requestsByDay,
    topArtists,
    topRequested,
    recent: recentRequests,
    rejectionReasons,
  };
}

// Blocked keywords
export function getBlockedKeywords() {
  const stmt = db.prepare('SELECT * FROM blocked_keywords ORDER BY created_at DESC');
  return stmt.all();
}

export function addBlockedKeyword(keyword, addedBy) {
  const id = uuidv4();
  const stmt = db.prepare('INSERT INTO blocked_keywords (id, keyword, added_by) VALUES (?, ?, ?)');
  stmt.run(id, keyword.toLowerCase(), addedBy);
}

export function removeBlockedKeyword(id) {
  const stmt = db.prepare('DELETE FROM blocked_keywords WHERE id = ?');
  stmt.run(id);
}

// Session management (persistent, survives server restarts)
const SESSION_TTL_DAYS = 7;

export function createSession(sessionId, userId) {
  const stmt = db.prepare(
    `INSERT OR REPLACE INTO sessions (session_id, user_id, expires_at)
     VALUES (?, ?, datetime('now', '+${SESSION_TTL_DAYS} days'))`
  );
  stmt.run(sessionId, userId);
}

export function getSession(sessionId) {
  // Delete expired session if found, then return only valid ones
  db.prepare("DELETE FROM sessions WHERE session_id = ? AND expires_at <= datetime('now')").run(sessionId);
  const stmt = db.prepare(
    `SELECT s.session_id, u.id, u.username, u.role, u.profile, u.display_name, u.avatar_emoji
     FROM sessions s JOIN users u ON s.user_id = u.id
     WHERE s.session_id = ? AND s.expires_at > datetime('now')`
  );
  return stmt.get(sessionId);
}

export function deleteSession(sessionId) {
  db.prepare('DELETE FROM sessions WHERE session_id = ?').run(sessionId);
}

// Purge expired sessions (call periodically)
export function purgeExpiredSessions() {
  db.prepare("DELETE FROM sessions WHERE expires_at <= datetime('now')").run();
}

// App settings (key-value store for family config such as webhook URL)
export function getSetting(key) {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key);
  return row ? row.value : null;
}

export function setSetting(key, value) {
  if (value === null || value === undefined || value === '') {
    db.prepare('DELETE FROM app_settings WHERE key = ?').run(key);
    return;
  }
  db.prepare(
    `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`
  ).run(key, String(value));
}

export function getAllSettings() {
  const rows = db.prepare('SELECT key, value FROM app_settings').all();
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

export default db;
