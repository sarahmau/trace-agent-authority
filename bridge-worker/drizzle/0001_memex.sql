CREATE TABLE IF NOT EXISTS graph_records (
 owner_id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('link','trail','classification','review')),
 id TEXT NOT NULL, rev INTEGER NOT NULL CHECK(rev>=1), parent INTEGER,
 author TEXT NOT NULL, utc TEXT NOT NULL, payload TEXT NOT NULL, request_id TEXT NOT NULL UNIQUE,
 PRIMARY KEY(owner_id,kind,id,rev)
);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS graph_no_update BEFORE UPDATE ON graph_records BEGIN SELECT RAISE(ABORT,'append-only'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS graph_no_delete BEFORE DELETE ON graph_records BEGIN SELECT RAISE(ABORT,'append-only'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS graph_no_replace BEFORE INSERT ON graph_records WHEN EXISTS(SELECT 1 FROM graph_records WHERE (owner_id=NEW.owner_id AND kind=NEW.kind AND id=NEW.id AND rev=NEW.rev) OR request_id=NEW.request_id) BEGIN SELECT RAISE(ABORT,'duplicate revision'); END;
