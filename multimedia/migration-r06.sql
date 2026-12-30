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
