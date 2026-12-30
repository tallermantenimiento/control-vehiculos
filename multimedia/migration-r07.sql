CREATE TABLE IF NOT EXISTS vk_r07_incident_delete_guard (sector TEXT NOT NULL, order_id TEXT NOT NULL, expires_at TEXT NOT NULL, PRIMARY KEY(sector,order_id));
CREATE TRIGGER IF NOT EXISTS vk_r07_block_deleted_incident BEFORE INSERT ON vk_r01_files BEGIN
 DELETE FROM vk_r07_incident_delete_guard WHERE expires_at<=NEW.created_at;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM vk_r07_incident_delete_guard WHERE sector=NEW.sector AND order_id=NEW.order_id AND expires_at>NEW.created_at) THEN RAISE(ABORT,'incident_deleting') END;
END;
