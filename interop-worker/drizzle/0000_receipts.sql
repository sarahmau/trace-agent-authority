CREATE TABLE receipt_events (receipt_id TEXT NOT NULL, stage TEXT NOT NULL CHECK(stage IN ('started','finished')), utc TEXT NOT NULL, tool TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(receipt_id,stage));
--> statement-breakpoint
CREATE TRIGGER receipt_no_update BEFORE UPDATE ON receipt_events BEGIN SELECT RAISE(ABORT,'append only'); END;
--> statement-breakpoint
CREATE TRIGGER receipt_no_delete BEFORE DELETE ON receipt_events BEGIN SELECT RAISE(ABORT,'append only'); END;
--> statement-breakpoint
CREATE TRIGGER receipt_no_replace BEFORE INSERT ON receipt_events WHEN EXISTS (SELECT 1 FROM receipt_events WHERE receipt_id=NEW.receipt_id AND stage=NEW.stage) BEGIN SELECT RAISE(ABORT,'append only'); END;
