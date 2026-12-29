CREATE TABLE IF NOT EXISTS notes (id TEXT NOT NULL,rev INTEGER NOT NULL CHECK(rev>=1),parent INTEGER,kind TEXT NOT NULL,author TEXT NOT NULL,body TEXT NOT NULL,provenance TEXT NOT NULL,utc TEXT NOT NULL,owner_id TEXT NOT NULL,request_id TEXT NOT NULL UNIQUE,PRIMARY KEY(owner_id,id,rev));
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS receipts (request_id TEXT NOT NULL,stage TEXT NOT NULL CHECK(stage IN ('started','finished')),owner_id TEXT NOT NULL,utc TEXT NOT NULL,operation TEXT NOT NULL,detail TEXT NOT NULL,PRIMARY KEY(request_id,stage));
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS notes_no_update BEFORE UPDATE ON notes BEGIN SELECT RAISE(ABORT,'append-only'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS notes_no_delete BEFORE DELETE ON notes BEGIN SELECT RAISE(ABORT,'append-only'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS receipts_no_update BEFORE UPDATE ON receipts BEGIN SELECT RAISE(ABORT,'append-only'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS receipts_no_delete BEFORE DELETE ON receipts BEGIN SELECT RAISE(ABORT,'append-only'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS notes_no_replace BEFORE INSERT ON notes WHEN EXISTS(SELECT 1 FROM notes WHERE (owner_id=NEW.owner_id AND id=NEW.id AND rev=NEW.rev) OR request_id=NEW.request_id) BEGIN SELECT RAISE(ABORT,'duplicate revision'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS receipts_no_replace BEFORE INSERT ON receipts WHEN EXISTS(SELECT 1 FROM receipts WHERE request_id=NEW.request_id AND stage=NEW.stage) BEGIN SELECT RAISE(ABORT,'duplicate receipt'); END;
