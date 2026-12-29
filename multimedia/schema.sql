PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS media (
 id TEXT PRIMARY KEY, sector TEXT NOT NULL, order_id TEXT NOT NULL,
 name TEXT NOT NULL, mime TEXT NOT NULL, bytes INTEGER NOT NULL CHECK(bytes>0 AND bytes<=20971520),
 ready INTEGER NOT NULL DEFAULT 0 CHECK(ready IN (0,1)), expires_at TEXT NOT NULL, actor TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('terminal','central')),
 created_at TEXT NOT NULL, deleted_at TEXT, deleted_by TEXT
);
CREATE INDEX IF NOT EXISTS media_order ON media(sector,order_id,created_at);
CREATE TABLE IF NOT EXISTS media_chunks (
 media_id TEXT NOT NULL REFERENCES media(id), seq INTEGER NOT NULL, data BLOB NOT NULL CHECK(length(data)<=524288), sha256 TEXT NOT NULL,
 PRIMARY KEY(media_id,seq)
);
CREATE TRIGGER IF NOT EXISTS media_quota BEFORE INSERT ON media BEGIN
 SELECT CASE WHEN (SELECT coalesce(sum(bytes),0) FROM media WHERE deleted_at IS NULL)+NEW.bytes>134217728
 THEN RAISE(ABORT,'quota_total') END;
 SELECT CASE WHEN (SELECT count(*) FROM media WHERE sector=NEW.sector AND order_id=NEW.order_id AND deleted_at IS NULL)>=8
 THEN RAISE(ABORT,'quota_order') END;
END;

CREATE INDEX IF NOT EXISTS media_order_id ON media(order_id,sector);
CREATE TRIGGER IF NOT EXISTS media_order_sector BEFORE INSERT ON media BEGIN
 SELECT CASE WHEN EXISTS (SELECT 1 FROM media WHERE order_id=NEW.order_id AND sector<>NEW.sector)
 THEN RAISE(ABORT,'order_sector_mismatch') END;
END;

-- R03.1: códigos de alta de un solo uso y credenciales revocables por dispositivo.
-- Se almacenan exclusivamente hashes SHA-256 de secretos aleatorios de 256 bits.
CREATE TABLE IF NOT EXISTS media_devices (
 id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE,
 role TEXT NOT NULL CHECK(role IN ('central','terminal')), sector TEXT,
 actor TEXT NOT NULL, created_at TEXT NOT NULL, revoked_at TEXT
);
CREATE TABLE IF NOT EXISTS media_enrollments (
 code_hash TEXT PRIMARY KEY, role TEXT NOT NULL CHECK(role IN ('central','terminal')),
 sector TEXT, actor TEXT NOT NULL, expires_at TEXT NOT NULL,
 consumed_at TEXT, device_id TEXT
);
