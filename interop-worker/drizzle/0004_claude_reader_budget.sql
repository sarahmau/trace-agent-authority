DROP TRIGGER claude_bounded_pilot;
--> statement-breakpoint
CREATE TRIGGER claude_bounded_pilot BEFORE INSERT ON claude_receipt_events WHEN NEW.stage='started' AND (SELECT COUNT(*) FROM claude_receipt_events WHERE stage='started')>=80 BEGIN SELECT RAISE(ABORT,'claude pilot exhausted'); END;
