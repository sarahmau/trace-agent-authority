CREATE TABLE ingress_events (
 request_id TEXT NOT NULL,
 stage TEXT NOT NULL CHECK(stage IN ('started','finished')),
 utc TEXT NOT NULL,
 lane TEXT NOT NULL CHECK(lane IN ('muse','claude','gemini')),
 payload TEXT NOT NULL,
 PRIMARY KEY(request_id,stage)
);
--> statement-breakpoint
CREATE INDEX ingress_lane_time ON ingress_events(lane,stage,utc);
--> statement-breakpoint
CREATE TRIGGER ingress_no_update BEFORE UPDATE ON ingress_events BEGIN SELECT RAISE(ABORT,'append only'); END;
--> statement-breakpoint
CREATE TRIGGER ingress_no_delete BEFORE DELETE ON ingress_events BEGIN SELECT RAISE(ABORT,'append only'); END;
--> statement-breakpoint
CREATE TRIGGER ingress_no_replace BEFORE INSERT ON ingress_events WHEN EXISTS (SELECT 1 FROM ingress_events WHERE request_id=NEW.request_id AND stage=NEW.stage) BEGIN SELECT RAISE(ABORT,'append only'); END;
--> statement-breakpoint
CREATE TRIGGER ingress_bounded BEFORE INSERT ON ingress_events WHEN NEW.stage='started' AND (SELECT COUNT(*) FROM ingress_events WHERE lane=NEW.lane AND stage='started')>=2048 BEGIN SELECT RAISE(ABORT,'ingress pilot exhausted'); END;
