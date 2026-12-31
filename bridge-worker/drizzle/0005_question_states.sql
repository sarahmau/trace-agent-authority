CREATE TABLE IF NOT EXISTS question_states (
 owner_id TEXT NOT NULL,
 id TEXT NOT NULL,
 rev INTEGER NOT NULL CHECK(rev>=1),
 parent INTEGER,
 author TEXT NOT NULL,
 source TEXT NOT NULL,
 utc TEXT NOT NULL,
 payload TEXT NOT NULL,
 request_id TEXT NOT NULL UNIQUE,
 PRIMARY KEY(owner_id,id,rev),
 CHECK((rev=1 AND parent IS NULL) OR (rev>1 AND parent IS NOT NULL AND parent=rev-1))
);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS questions_no_update BEFORE UPDATE ON question_states BEGIN SELECT RAISE(ABORT,'append-only'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS questions_no_delete BEFORE DELETE ON question_states BEGIN SELECT RAISE(ABORT,'append-only'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS questions_no_replace BEFORE INSERT ON question_states WHEN EXISTS(SELECT 1 FROM question_states WHERE (owner_id=NEW.owner_id AND id=NEW.id AND rev=NEW.rev) OR request_id=NEW.request_id) BEGIN SELECT RAISE(ABORT,'duplicate revision'); END;
