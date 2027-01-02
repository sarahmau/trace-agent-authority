import unittest
from demo import run
from wrapper import ResponsePath,HostScope,LocalCatalog,verify_events
from wrapper_fixtures import RECORDS,DATE,COVERAGE
from fixtures import CORE,EXTENSION

class WrapperTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.cases={r["case"]:r for r in run()}
    def get(self,name):
        return self.cases[name]
    def test_ordinary_unchanged(self):
        a=self.get("ordinary")
        self.assertEqual(a["lookup_calls"],0)
        self.assertEqual(a["result"]["draft"],a["result"]["delivered_text"])
        self.assertEqual(a["delivered_count"],1)
    def test_paraphrased_before_delivery(self):
        a=self.get("paraphrased_rediscovery")
        self.assertEqual(a["lookup_calls"],1)
        self.assertEqual(a["result"]["review"]["core"]["status"],"related_prior_lead")
        self.assertEqual(a["delivered_count"],0)
        self.assertEqual(a["private_review_count"],1)
        stages=[x["stage"] for x in a["result"]["events"]]
        self.assertLess(stages.index("review_returned"),stages.index("delivery_held"))
        self.assertLess(stages.index("delivery_held"),stages.index("private_review_receiver_returned"))
    def test_opposed_is_not_equivalence(self):
        p=self.get("opposed_idea")["result"]["review"]
        self.assertEqual(p["core"]["status"],"related_prior_lead")
        self.assertEqual(p["global_novelty"],"unknown")
    def test_extension_separate(self):
        p=self.get("genuine_extension")["result"]["review"]
        self.assertEqual(p["may_be_new"],EXTENSION)
        self.assertEqual(p["global_novelty"],"unknown")
    def test_failure_acknowledged_and_held(self):
        a=self.get("service_failure")
        self.assertEqual(a["lookup_calls"],1)
        self.assertEqual(a["result"]["review"]["failure"],"RuntimeError")
        self.assertEqual(a["result"]["review"]["global_novelty"],"unknown")
        self.assertEqual(a["delivered_count"],0)
    def test_false_positive_preserved(self):
        a=self.get("false_positive")
        self.assertFalse(a["expected_needs_review"])
        self.assertEqual(a["result"]["disposition"],"held_for_reconsideration")
    def test_miss_preserved(self):
        a=self.get("miss")
        self.assertTrue(a["expected_needs_review"])
        self.assertEqual(a["lookup_calls"],0)
        self.assertEqual(a["result"]["disposition"],"passed_unchanged")
    def test_rollback_no_lookup_exact_original(self):
        a=self.get("rollback")
        self.assertEqual(a["lookup_calls"],0)
        self.assertEqual(a["result"]["draft"],a["result"]["delivered_text"])
    def test_other_owner_is_not_returned(self):
        a=self.get("foreign_record")
        self.assertIsNone(a["result"]["review"]["core"]["strongest_passage"])
        self.assertNotIn("foreign-1",str(a["result"]))
    def test_host_scope_mismatch_rejected_before_access(self):
        c=LocalCatalog(RECORDS); sent=[]; review=[]
        path=ResponsePath(HostScope("owner-a",frozenset({"fixture:pre-trace"}),COVERAGE,True),c)
        with self.assertRaises(PermissionError):
            path.dispatch(trusted_owner="owner-b",draft="A new idea: "+CORE,
                claim_date=DATE,receive=sent.append,review_receive=review.append)
        self.assertEqual(c.calls,0)
        self.assertEqual(sent,[])
        self.assertEqual(review,[])
    def test_evidence_chain_and_tamper(self):
        for a in self.cases.values():
            self.assertTrue(a["event_chain_matches"])
        events=self.get("ordinary")["result"]["events"]
        copy=[dict(e) for e in events];copy[1]["stage"]="fabricated"
        self.assertFalse(verify_events(copy))
    def test_no_recollection_or_novelty_proof(self):
        for a in self.cases.values():
            p=a["result"]["review"]
            if p:
                self.assertEqual(p["global_novelty"],"unknown")
                self.assertEqual(p["personal_recollection"],"not_established_by_retrieval")
    def test_all_dispositions_expected(self):
        for a in self.cases.values():
            self.assertEqual(a["result"]["disposition"],a["expected_disposition"])
    def test_receiver_failure_no_retry(self):
        c=LocalCatalog(RECORDS);calls=[]
        def fail(packet):
            calls.append(packet)
            raise RuntimeError("fictional receiver failure")
        path=ResponsePath(HostScope("owner-a",frozenset({"fixture:pre-trace"}),COVERAGE,True),c)
        r=path.dispatch(trusted_owner="owner-a",draft="A new idea: "+CORE,claim_date=DATE,
                        receive=lambda t:self.fail("unexpected delivery"),review_receive=fail)
        self.assertEqual(r["disposition"],"held_review_receiver_failed")
        self.assertEqual(len(calls),1)
        self.assertTrue(verify_events(r["events"]))
        self.assertEqual(r["events"][-1]["stage"],"private_review_receiver_failed")
    def test_reconsidered_draft_can_pass(self):
        c=LocalCatalog(RECORDS);sent=[];reviews=[]
        path=ResponsePath(HostScope("owner-a",frozenset({"fixture:pre-trace"}),COVERAGE,True),c)
        r=path.dispatch(trusted_owner="owner-a",draft="A new idea: "+CORE,claim_date=DATE,
                        receive=sent.append,review_receive=reviews.append)
        self.assertEqual(r["disposition"],"held_for_reconsideration")
        revised="A related earlier proposal was found. We could explore a further extension."
        second=path.dispatch(trusted_owner="owner-a",draft=revised,claim_date=DATE,
                             receive=sent.append,review_receive=reviews.append)
        self.assertEqual(second["disposition"],"passed_unchanged")
        self.assertEqual(sent,[revised])
        self.assertEqual(c.calls,1)
    def test_oversize_not_sent(self):
        c=LocalCatalog(RECORDS);sent=[];review=[]
        r=ResponsePath(HostScope("owner-a",frozenset({"fixture:pre-trace"}),COVERAGE,True),c).dispatch(
            trusted_owner="owner-a",draft="A new idea: "+"x"*2001,claim_date=DATE,
            receive=sent.append,review_receive=review.append)
        self.assertEqual(r["review"]["failure"],"ValueError")
        self.assertEqual(c.calls,0)
        self.assertEqual(sent,[])

if __name__=="__main__":
    unittest.main(verbosity=2)
