import base64
import hashlib
import json
import pathlib
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from runtime import Runtime
from verify import verify


def call(tool, argument):
    return {"tool": tool, "argument": argument}


class Tests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = pathlib.Path(self.tmp.name)
        self.public = self.root / "public"
        self.public.mkdir()
        self.state = self.root / "state"
        # Actual executable source from this experiment, not fabricated results.
        (self.public/"broker.py").write_bytes(pathlib.Path("runtime.py").read_bytes())
        (self.public/"README.md").write_bytes(pathlib.Path("verify.py").read_bytes())

    def rt(self, actor="dot"):
        r = Runtime(self.state, self.public, actor)
        self.addCleanup(r.ledger.close)
        self.addCleanup(r.ingress.close)
        return r

    def test_37_individual_calls_in_five_batches(self):
        r = self.rt()
        for count in (7, 8, 6, 9, 7):
            result = r.batch([call("hash_public_file", "broker.py")] * count)
            self.assertEqual(count, result["processed"])
        audit = verify(self.state)
        self.assertTrue(audit["valid"])
        self.assertEqual((37, 111, 5), (audit["admitted"], audit["events"], audit["batches"]))
        self.assertEqual({"returned": 37}, audit["outcomes"])

    def test_real_create_readback_error_and_denial(self):
        r = self.rt()
        result = r.batch([call("read_public_file","broker.py"),
                          call("save_manifest","broker.py"),
                          call("save_manifest","broker.py"),
                          call("read_public_file","check.py"),
                          call("read_public_file","../secret.txt"),
                          {"tool":"read_public_file","argument":"private-value","actor":"aster"}])
        self.assertEqual(["returned","returned","error","error","denied","denied"],
                         [x["status"] for x in result["results"]])
        original = (self.public/"broker.py").read_bytes()
        self.assertEqual(original, base64.b64decode(result["results"][0]["result"]["base64"]))
        self.assertEqual(hashlib.sha256(original).hexdigest() + "\n",
                         (self.state/"broker.py.sha256").read_text())
        bodies = " ".join(x[0] for x in r.ledger.execute("SELECT body FROM events"))
        self.assertNotIn("private-value", bodies)
        self.assertNotIn("../secret.txt", bodies)
        self.assertTrue(verify(self.state)["valid"])

    def test_fresh_session_and_actor_scope(self):
        a = self.rt()
        rid = a.batch([call("hash_public_file","broker.py")])["results"][0]["receipt_id"]
        b = self.rt()
        hit = b.batch([call("find_history","hash_public_file")])["results"][0]["result"]["matches"]
        self.assertEqual([rid], [x["id"] for x in hit])
        self.assertNotEqual(a.session,b.session)
        got = b.batch([call("get_receipt",rid)])["results"][0]
        self.assertEqual("returned",got["result"]["status"])
        c = self.rt("test-other")
        self.assertEqual([],c.batch([call("find_history","")])["results"][0]["result"]["matches"])
        self.assertEqual("denied",c.batch([call("get_receipt",rid)])["results"][0]["status"])

    def test_recording_failure_before_dispatch(self):
        r = self.rt()
        # A real SQLite write failure, not a mock tool response.
        r.ledger.execute("CREATE TRIGGER break_start BEFORE INSERT ON events "
                         "WHEN NEW.stage='start' BEGIN SELECT RAISE(ABORT,'disk test'); END")
        result = r.batch([call("save_manifest","broker.py"),call("hash_public_file","broker.py")])
        self.assertEqual(1,result["processed"])
        self.assertEqual("not_dispatched",result["results"][0]["execution"])
        self.assertFalse((self.state/"broker.py.sha256").exists())
        audit = verify(self.state)
        self.assertTrue(audit["valid"])
        self.assertEqual(2,len(audit["missing_start"]))
        self.assertEqual(2,len(audit["missing_terminal"]))
        self.assertEqual("start",audit["recording_faults"][0]["stage"])
        # Restart, recover intake-only history by ID found through normal search.
        r.ledger.execute("DROP TRIGGER break_start")
        b = self.rt()
        results = b.batch([call("find_history","")])["results"][0]["result"]["matches"]
        self.assertEqual(2,len(results))
        self.assertTrue(all(x["status"]=="unknown" for x in results))

    def test_recording_failure_after_side_effect(self):
        r = self.rt()
        r.ledger.execute("CREATE TRIGGER break_finish BEFORE INSERT ON events "
                         "WHEN NEW.stage='finish' BEGIN SELECT RAISE(ABORT,'disk test'); END")
        result = r.batch([call("save_manifest","broker.py"),call("hash_public_file","broker.py")])
        self.assertEqual("unknown",result["results"][0]["execution"])
        self.assertTrue((self.state/"broker.py.sha256").exists())
        audit = verify(self.state)
        self.assertEqual(2,len(audit["missing_terminal"]))
        self.assertEqual(1,len(audit["missing_start"]))
        self.assertEqual("finish",audit["recording_faults"][0]["stage"])
        r.ledger.execute("DROP TRIGGER break_finish")
        b = self.rt()
        hit = b.batch([call("find_history","save_manifest")])["results"][0]["result"]["matches"]
        self.assertEqual("unknown",hit[0]["status"])

    def test_recording_failure_at_dispatch(self):
        r = self.rt()
        r.ledger.execute("CREATE TRIGGER break_dispatch BEFORE INSERT ON events "
                         "WHEN NEW.stage='dispatch' BEGIN SELECT RAISE(ABORT,'dispatch test'); END")
        result = r.batch([call("save_manifest","broker.py")])
        self.assertEqual("not_dispatched",result["results"][0]["execution"])
        self.assertFalse((self.state/"broker.py.sha256").exists())
        audit = verify(self.state)
        self.assertEqual(1,len(audit["missing_terminal"]))
        self.assertEqual(0,len(audit["missing_start"]))
        self.assertEqual("dispatch",audit["recording_faults"][0]["stage"])

    def test_process_death_after_real_write(self):
        # Terminate the entire child process after the real side effect.
        code = """
import os, sys
from runtime import Runtime
class Interrupted(Runtime):
    def execute(self, tool, arg):
        super().execute(tool, arg)
        os._exit(71)
Interrupted(sys.argv[1],sys.argv[2],"dot").batch(
    [{"tool":"save_manifest","argument":"broker.py"}])
"""
        result = subprocess.run([sys.executable,"-c",code,str(self.state),str(self.public)])
        self.assertEqual(71,result.returncode)
        audit = verify(self.state)
        self.assertTrue(audit["valid"])
        self.assertEqual({"unknown":1},audit["outcomes"])
        self.assertEqual(2,audit["events"])
        self.assertTrue((self.state/"broker.py.sha256").exists())
        r = self.rt()
        h = r.batch([call("find_history","save_manifest")])["results"][0]["result"]["matches"]
        self.assertEqual("unknown",h[0]["status"])

    def test_intake_failure_blocks_entire_batch(self):
        r = self.rt()
        r.ingress.execute("CREATE TRIGGER break_attempt BEFORE INSERT ON attempts "
                          "BEGIN SELECT RAISE(ABORT,'intake test'); END")
        with self.assertRaises(sqlite3.Error):
            r.batch([call("save_manifest","broker.py")])
        self.assertFalse((self.state/"broker.py.sha256").exists())
        self.assertEqual(0,verify(self.state)["events"])

    def test_mutation_detected(self):
        r = self.rt()
        r.batch([call("hash_public_file","broker.py")])
        h = verify(self.state)["head"]
        with self.assertRaises(sqlite3.Error):
            r.ledger.execute("UPDATE events SET body='{}' WHERE seq=1")
        r.ledger.rollback()
        with self.assertRaises(sqlite3.Error):
            r.ledger.execute("INSERT OR REPLACE INTO events SELECT * FROM events WHERE seq=1")
        r.ledger.rollback()
        # Simulate a privileged DB editor, not an agent capability.
        r.ledger.execute("DROP TRIGGER events_UPDATE")
        r.ledger.execute("UPDATE events SET hash='tampered' WHERE seq=3")
        r.ledger.commit()
        self.assertFalse(verify(self.state,h)["valid"])

    def test_large_source_not_truncated(self):
        # Repeat actual source bytes to exercise size handling; not an AI trial.
        data = (self.public/"broker.py").read_bytes()
        data = data * (130000//len(data)+1)
        (self.public/"check.py").write_bytes(data)
        r = self.rt()
        ret = r.batch([call("read_public_file","check.py")])["results"][0]
        self.assertEqual(data,base64.b64decode(ret["result"]["base64"]))
        self.assertTrue(verify(self.state)["valid"])

    def test_envelope_rejected(self):
        r = self.rt()
        with self.assertRaises(ValueError):
            r.batch([])
        self.assertEqual(0,verify(self.state)["admitted"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
