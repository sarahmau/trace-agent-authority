CREATE TABLE claude_receipt_events (receipt_id TEXT NOT NULL, stage TEXT NOT NULL CHECK(stage IN ('started','finished')), utc TEXT NOT NULL, tool TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(receipt_id,stage));
--> statement-breakpoint
CREATE TRIGGER claude_no_update BEFORE UPDATE ON claude_receipt_events BEGIN SELECT RAISE(ABORT,'append only'); END;
--> statement-breakpoint
CREATE TRIGGER claude_no_delete BEFORE DELETE ON claude_receipt_events BEGIN SELECT RAISE(ABORT,'append only'); END;
--> statement-breakpoint
CREATE TRIGGER claude_no_replace BEFORE INSERT ON claude_receipt_events WHEN EXISTS (SELECT 1 FROM claude_receipt_events WHERE receipt_id=NEW.receipt_id AND stage=NEW.stage) BEGIN SELECT RAISE(ABORT,'append only'); END;
--> statement-breakpoint
CREATE TRIGGER claude_bounded_pilot BEFORE INSERT ON claude_receipt_events WHEN NEW.stage='started' AND (SELECT COUNT(*) FROM claude_receipt_events WHERE stage='started')>=20 BEGIN SELECT RAISE(ABORT,'claude pilot exhausted'); END;
