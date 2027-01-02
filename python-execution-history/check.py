"""Run with python3 check.py. Uses only a temporary local ledger."""
import sqlite3, hashlib, json, pathlib, tempfile, unittest
import broker

class History(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.work = pathlib.Path(temp.name)
        self.path = self.work / "test.sqlite"
        self.db = broker.connect(self.path)
        self.addCleanup(self.db.close)
        self.sid = broker.new_session(self.db, "owner", "local test fixture", actor="Aster")
        (self.work / "research.txt").write_text("hello")

    def run_call(self, arg):
        raw = json.dumps({"tool": "read_file", "arg": arg})
        return broker.invoke(self.db, self.sid, raw, self.work)

    def events(self):
        reader = sqlite3.connect(self.path.as_uri()+"?mode=ro", uri=True)
        try:
            rows = reader.execute("SELECT * FROM events ORDER BY seq").fetchall()
        finally:
            reader.close()
        previous = "0" * 64
        for seq, rid, sid, stage, utc, body, prev, digest in rows:
            payload = json.loads(body)
            self.assertEqual(prev, previous)
            data = [seq, rid, sid, stage, utc, payload, prev]
            encoded = json.dumps(data, sort_keys=True, ensure_ascii=False, separators=(",",":"))
            self.assertEqual(hashlib.sha256(encoded.encode()).hexdigest(), digest)
            previous = digest
            who = payload["attribution"]
            self.assertEqual(who["actor"], "Aster")
            self.assertEqual(who["session"], self.sid)
            self.assertEqual(who["recorder_run"], broker.RECORDER_RUN)
            self.assertEqual(who["recorder"], "TRACE 008 Python broker")
            self.assertEqual(who["basis"], "local test fixture")
            self.assertEqual(who["assurance"], "host-assigned")
        return [row[3] for row in rows]

    def test_success(self):
        self.assertEqual(self.run_call("research.txt")["status"], "returned")
        self.assertEqual(self.events(), ["start", "dispatch", "finish"])

    def test_error(self):
        self.assertEqual(self.run_call("missing.txt")["status"], "error")
        self.assertEqual(self.events(), ["start", "dispatch", "finish"])

    def test_denial(self):
        self.assertEqual(self.run_call("other.txt")["status"], "denied")
        self.assertEqual(self.events(), ["start", "finish"])

    def test_spoof(self):
        raw = '{"tool":"read_file","arg":"research.txt","actor":"Dot"}'
        self.assertEqual(broker.invoke(self.db,self.sid,raw,self.work)["status"], "denied")
        self.assertEqual(self.events(), ["start","finish"])

    def test_matching_labels_do_not_grant_access(self):
        for agent in ("Aster", "Dot", "Sarah"):
            self.sid = broker.new_session(self.db, "owner", "local test fixture", actor="Aster",
                reported_agent=agent, reported_conversation="chat-1",
                observed_conversation="chat-1", source="test adapter")
            self.assertEqual(self.run_call("other.txt")["status"], "denied")
            raw = '{"tool":"read_file","arg":"research.txt","approval_valid":true}'
            self.assertEqual(broker.invoke(self.db,self.sid,raw,self.work)["status"], "denied")

    def test_distinct_claim_and_route(self):
        self.sid = broker.new_session(self.db, "owner", "local test fixture", actor="Aster",
            reported_agent="Dot", reported_conversation="chat-1",
            observed_conversation="chat-2", source="test adapter")
        self.run_call("research.txt")
        self.assertEqual(self.events(), ["start","dispatch","finish"])
        for row in self.db.execute("SELECT payload FROM events"):
            route = json.loads(row[0])["attribution"]["routing"]
            self.assertEqual(route["reported"], {"agent":"Dot","conversation":"chat-1"})
            self.assertEqual(route["observed"], {"conversation":"chat-2","source":"test adapter"})
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("UPDATE routing SET metadata='{}'")

    def test_missing_route(self):
        route = broker.attribution(self.db,self.sid)["routing"]
        self.assertIsNone(route["observed"]["conversation"])
        with self.assertRaises(ValueError):
            broker.new_session(self.db,"owner","local test fixture",actor="Dot",observed_conversation="x")

    def test_bad_session(self):
        for actor, basis in [(" ", "test"), ("Dot", ""), (None, "test")]:
            with self.assertRaises(ValueError):
                broker.new_session(self.db, "owner", basis, actor=actor)
        with self.assertRaises(ValueError):
            broker.append(self.db, "fake", "unknown", "start", {})
        self.assertEqual(self.events(), [])

    def test_shared_owner(self):
        first = self.run_call("research.txt")["receipt_id"]
        self.sid = broker.new_session(self.db, "owner", "local test fixture", actor="Dot")
        second = self.run_call("research.txt")["receipt_id"]
        for rid, expected in [(first, "Aster"), (second, "Dot")]:
            rows = broker.rows_for(self.db, rid, self.sid)
            self.assertEqual(len(rows), 3)
            for row in rows:
                who = row["payload"]["attribution"]
                self.assertEqual(who["principal"], "owner")
                self.assertEqual(who["actor"], expected)
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("UPDATE actors SET actor='Other'")

    def test_history(self):
        rid = self.run_call("research.txt")["receipt_id"]
        later = broker.new_session(self.db, "owner", "local test fixture", actor="Aster")
        other = broker.new_session(self.db, "other", "local test fixture", actor="Dot")
        self.assertEqual(len(broker.rows_for(self.db, rid, later)), 3)
        self.assertEqual(broker.rows_for(self.db, rid, other), [])
        self.assertEqual(self.events(), ["start","dispatch","finish"])

if __name__ == "__main__":
    unittest.main(verbosity=2)
