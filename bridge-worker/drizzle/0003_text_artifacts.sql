CREATE TABLE IF NOT EXISTS text_artifacts (owner_id TEXT NOT NULL, filename TEXT NOT NULL, content TEXT NOT NULL, byte_length INTEGER NOT NULL, sha256 TEXT NOT NULL, utc TEXT NOT NULL, request_id TEXT NOT NULL UNIQUE, PRIMARY KEY(owner_id,filename));
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS text_artifacts_no_update BEFORE UPDATE ON text_artifacts BEGIN SELECT RAISE(ABORT,'append-only'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS text_artifacts_no_delete BEFORE DELETE ON text_artifacts BEGIN SELECT RAISE(ABORT,'append-only'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS text_artifacts_no_replace BEFORE INSERT ON text_artifacts WHEN EXISTS(SELECT 1 FROM text_artifacts WHERE (owner_id=NEW.owner_id AND filename=NEW.filename) OR request_id=NEW.request_id) BEGIN SELECT RAISE(ABORT,'duplicate artifact'); END;
