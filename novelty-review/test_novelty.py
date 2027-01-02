import unittest
from datetime import datetime
from novelty import Claim, Passage, assess, before_claim
from fixtures import PRE, OTHER, UNAUTHORIZED, FUTURE, UNDATED, CORE, EXTENSION, DATE, ALLOWED, COVERAGE, p

class NoveltyTests(unittest.TestCase):
    def assess(self, core=CORE, extension=None, records=(PRE,)):
        return assess(Claim(DATE, core, extension), records, ALLOWED, COVERAGE)

    def test_paraphrase(self):
        r = self.assess(records=(OTHER, PRE))
        self.assertEqual(r["core"]["status"], "related_prior_lead")
        self.assertEqual(r["core"]["strongest_passage"]["passage"]["record_id"], "old-1")
        self.assertEqual(r["global_novelty"], "unknown")

    def test_shared_keyword_different_meaning(self):
        r = self.assess("Memory should retain evidence of source provenance.", records=(OTHER,))
        self.assertEqual(r["core"]["status"], "weak_lexical_lead_only")
        self.assertEqual(r["global_novelty"], "unknown")

    def test_old_idea_new_extension(self):
        r = self.assess(extension=EXTENSION, records=(PRE, OTHER))
        self.assertEqual(r["core"]["status"], "related_prior_lead")
        self.assertEqual(r["may_be_new"], EXTENSION)
        self.assertEqual(r["global_novelty"], "unknown")

    def test_known_extension_not_suggested(self):
        earlier = p("known-extension", EXTENSION)
        r = self.assess(extension=EXTENSION, records=(PRE, earlier))
        self.assertEqual(r["extension"]["status"], "related_prior_lead")
        self.assertIsNone(r["may_be_new"])

    def test_missing_history(self):
        r = self.assess(records=())
        self.assertEqual(r["core"]["status"], "no_related_prior_lead_in_supplied_scope")
        self.assertIsNone(r["core"]["strongest_passage"])
        self.assertEqual(r["global_novelty"], "unknown")

    def test_provenance_preserved_as_is(self):
        r = self.assess()["core"]["strongest_passage"]["passage"]
        self.assertEqual(r["original_date"], "2026-08-10")
        self.assertEqual(r["recorded_at"], "2027-01-02T01:00:00+00:00")
        self.assertEqual(r["speaker"], PRE.speaker)
        self.assertEqual(r["speaker_assurance"], PRE.speaker_assurance)
        self.assertEqual(r["uncertainty"], PRE.uncertainty)
        self.assertEqual(r["source_id"], PRE.source_id)
        self.assertEqual(r["text"], PRE.text)

    def test_unknown_original_date(self):
        r = self.assess(records=(UNDATED,))
        self.assertEqual(r["core"]["status"], "related_undated_lead")

    def test_future_and_same_day_not_prior(self):
        same_day = p("same-day", EXTENSION, original=DATE)
        r = self.assess(EXTENSION, records=(FUTURE, same_day))
        self.assertEqual(r["core"]["status"], "no_related_prior_lead_in_supplied_scope")

    def test_scope_is_enforced(self):
        r = self.assess(records=(UNAUTHORIZED,))
        self.assertIsNone(r["core"]["strongest_passage"])
        self.assertEqual(r["coverage"]["excluded_unauthorized_count"], 1)
        self.assertNotIn(UNAUTHORIZED.record_id, str(r))

    def test_no_claim_of_personal_recollection(self):
        self.assertEqual(self.assess()["personal_recollection"], "not_established_by_retrieval")

    def test_before_claim_order_and_exactly_once(self):
        order = []
        def load():
            order.append("retrieve")
            return (PRE,)
        def receive(report):
            order.append("receive")
            return report
        r = before_claim(Claim(DATE, CORE), load, ALLOWED, COVERAGE, receive)
        self.assertEqual(order, ["retrieve", "receive"])
        self.assertEqual(r["core"]["status"], "related_prior_lead")

    def test_loader_failure_visible(self):
        def fail():
            raise RuntimeError("private token or path")
        r = before_claim(Claim(DATE, CORE), fail, ALLOWED, COVERAGE, lambda r:r)
        self.assertEqual(r["failure"], "RuntimeError")
        self.assertEqual(r["global_novelty"], "unknown")
        self.assertNotIn("private token or path", str(r))

    def test_duplicate_fails_without_assertion(self):
        r = before_claim(Claim(DATE, CORE), lambda: (PRE, PRE), ALLOWED, COVERAGE, lambda r:r)
        self.assertEqual(r["failure"], "ValueError")
        self.assertEqual(r["global_novelty"], "unknown")

    def test_invalid_timestamp(self):
        with self.assertRaises(ValueError):
            p("invalid", CORE, recorded="2027-01-02T01:00:00")

    def test_negation_not_proved_by_similarity(self):
        r = self.assess(records=(p("negation", "Do not keep a dated record of past actions that can be checked against evidence."),))
        self.assertEqual(r["core"]["status"], "related_prior_lead")
        self.assertEqual(r["global_novelty"], "unknown")
        # Reveals limitation: overlapping words can retrieve a contrary proposition.


class EntryPointTests(unittest.TestCase):
    def test_real_cli(self):
        import json, subprocess, sys
        with open("example_input.json") as f:
            result = subprocess.run([sys.executable,"run.py"], stdin=f,
                                    text=True,capture_output=True,check=True)
        report = json.loads(result.stdout)
        self.assertEqual(report["core"]["status"], "related_prior_lead")
        self.assertEqual(report["may_be_new"], EXTENSION)
        self.assertEqual(report["coverage"]["excluded_unauthorized_count"],1)

    def test_no_novel_extension_claim_when_core_history_missing(self):
        r = assess(Claim(DATE, CORE, EXTENSION), (), ALLOWED, COVERAGE)
        self.assertIsNone(r["may_be_new"])
        self.assertEqual(r["global_novelty"], "unknown")

if __name__ == "__main__":
    unittest.main(verbosity=2)
