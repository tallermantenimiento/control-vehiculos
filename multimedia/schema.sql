PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS vk_r01_files (
 id TEXT PRIMARY KEY, sector TEXT NOT NULL, order_id TEXT NOT NULL,
 name TEXT NOT NULL, mime TEXT NOT NULL, bytes INTEGER NOT NULL CHECK(bytes>0 AND bytes<=20971520),
 ready INTEGER NOT NULL DEFAULT 0 CHECK(ready IN (0,1)), expires_at TEXT NOT NULL, actor TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('terminal','central')),
 created_at TEXT NOT NULL, deleted_at TEXT, deleted_by TEXT
);
CREATE INDEX IF NOT EXISTS vk_r01_order ON vk_r01_files(sector,order_id,created_at);
CREATE TABLE IF NOT EXISTS vk_r01_chunks (
 media_id TEXT NOT NULL REFERENCES vk_r01_files(id), seq INTEGER NOT NULL, data BLOB NOT NULL CHECK(length(data)<=524288), sha256 TEXT NOT NULL,
 PRIMARY KEY(media_id,seq)
);
CREATE TRIGGER IF NOT EXISTS vk_r01_quota BEFORE INSERT ON vk_r01_files BEGIN
 SELECT CASE WHEN (SELECT coalesce(sum(bytes),0) FROM vk_r01_files WHERE deleted_at IS NULL)+NEW.bytes>134217728
 THEN RAISE(ABORT,'quota_total') END;
 SELECT CASE WHEN (SELECT count(*) FROM vk_r01_files WHERE sector=NEW.sector AND order_id=NEW.order_id AND deleted_at IS NULL)>=8
 THEN RAISE(ABORT,'quota_order') END;
END;

CREATE INDEX IF NOT EXISTS vk_r01_order_id ON vk_r01_files(order_id,sector);
CREATE TRIGGER IF NOT EXISTS vk_r01_order_sector BEFORE INSERT ON vk_r01_files BEGIN
 SELECT CASE WHEN EXISTS (SELECT 1 FROM vk_r01_files WHERE order_id=NEW.order_id AND sector<>NEW.sector)
 THEN RAISE(ABORT,'order_sector_mismatch') END;
END;

-- R03.1: códigos de alta de un solo uso y credenciales revocables por dispositivo.
-- Se almacenan exclusivamente hashes SHA-256 de secretos aleatorios de 256 bits.
CREATE TABLE IF NOT EXISTS vk_r01_devices (
 id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE,
 role TEXT NOT NULL CHECK(role IN ('central','terminal')), sector TEXT,
 actor TEXT NOT NULL, created_at TEXT NOT NULL, revoked_at TEXT
);
CREATE TABLE IF NOT EXISTS vk_r01_enrollments (
 code_hash TEXT PRIMARY KEY, role TEXT NOT NULL CHECK(role IN ('central','terminal')),
 sector TEXT, actor TEXT NOT NULL, expires_at TEXT NOT NULL,
 consumed_at TEXT, device_id TEXT
);

-- R02: limit new uploads per UID even if files are deleted. Retries reuse their reservation.
CREATE INDEX IF NOT EXISTS vk_r02_daily_idx ON vk_r01_files(sector,created_at);
CREATE TRIGGER IF NOT EXISTS vk_r02_daily BEFORE INSERT ON vk_r01_files BEGIN
 SELECT CASE WHEN (SELECT count(*) FROM vk_r01_files WHERE sector=NEW.sector AND created_at>=substr(NEW.created_at,1,10)||'T00:00:00.000Z')>=24
 THEN RAISE(ABORT,'quota_daily') END;
 SELECT CASE WHEN (SELECT coalesce(sum(bytes),0) FROM vk_r01_files WHERE sector=NEW.sector AND created_at>=substr(NEW.created_at,1,10)||'T00:00:00.000Z')+NEW.bytes>62914560
 THEN RAISE(ABORT,'quota_daily') END;
END;

-- Only anonymous-to-file per-user daily quota counters; no file metadata.
CREATE TABLE IF NOT EXISTS vk_r06_deleted_daily (
 sector TEXT NOT NULL, day TEXT NOT NULL, uploads INTEGER NOT NULL, bytes INTEGER NOT NULL,
 PRIMARY KEY(sector,day)
);
CREATE TRIGGER IF NOT EXISTS vk_r06_deleted_quota BEFORE INSERT ON vk_r01_files BEGIN
 DELETE FROM vk_r06_deleted_daily WHERE day<substr(NEW.created_at,1,10);
 SELECT CASE WHEN (SELECT count(*) FROM vk_r01_files WHERE sector=NEW.sector AND created_at>=substr(NEW.created_at,1,10)||'T00:00:00.000Z')+coalesce((SELECT uploads FROM vk_r06_deleted_daily WHERE sector=NEW.sector AND day=substr(NEW.created_at,1,10)),0)>=24 THEN RAISE(ABORT,'quota_daily') END;
 SELECT CASE WHEN (SELECT coalesce(sum(bytes),0) FROM vk_r01_files WHERE sector=NEW.sector AND created_at>=substr(NEW.created_at,1,10)||'T00:00:00.000Z')+coalesce((SELECT bytes FROM vk_r06_deleted_daily WHERE sector=NEW.sector AND day=substr(NEW.created_at,1,10)),0)+NEW.bytes>62914560 THEN RAISE(ABORT,'quota_daily') END;
END;
CREATE TRIGGER IF NOT EXISTS vk_r06_tally_delete AFTER DELETE ON vk_r01_files
WHEN substr(OLD.created_at,1,10)=strftime('%Y-%m-%d','now') BEGIN
 INSERT INTO vk_r06_deleted_daily(sector,day,uploads,bytes) VALUES(OLD.sector,substr(OLD.created_at,1,10),1,OLD.bytes)
 ON CONFLICT(sector,day) DO UPDATE SET uploads=uploads+1,bytes=bytes+OLD.bytes;
END;

CREATE TABLE IF NOT EXISTS vk_r07_incident_delete_guard (sector TEXT NOT NULL, order_id TEXT NOT NULL, expires_at TEXT NOT NULL, PRIMARY KEY(sector,order_id));
CREATE TRIGGER IF NOT EXISTS vk_r07_block_deleted_incident BEFORE INSERT ON vk_r01_files BEGIN
 DELETE FROM vk_r07_incident_delete_guard WHERE expires_at<=NEW.created_at;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM vk_r07_incident_delete_guard WHERE sector=NEW.sector AND order_id=NEW.order_id AND expires_at>NEW.created_at) THEN RAISE(ABORT,'incident_deleting') END;
END;
