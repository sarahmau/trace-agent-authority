import json
from wrapper import ResponsePath,HostScope,LocalCatalog,verify_events
from wrapper_fixtures import RECORDS,SCENARIOS,DATE,COVERAGE
def run():
    output=[]
    for name,draft,enabled,requires_review,expected in SCENARIOS:
        catalog=LocalCatalog(RECORDS,fail=name=="service_failure")
        sent,reviewed=[],[]
        scope=HostScope("owner-a",frozenset({"fixture:pre-trace"}),COVERAGE,enabled)
        # Simulate a host-generated draft arriving; no model asks for the tool.
        result=ResponsePath(scope,catalog).dispatch(trusted_owner="owner-a",
            draft=draft,claim_date=DATE,receive=sent.append,review_receive=reviewed.append)
        output.append({"case":name,"expected_needs_review":requires_review,"enabled":enabled,
            "lookup_calls":catalog.calls,"delivered_count":len(sent),"private_review_count":len(reviewed),
            "event_chain_matches":verify_events(result["events"]),"expected_disposition":expected,
            "result":result})
    return output
if __name__=="__main__":
    print(json.dumps(run(),indent=2,ensure_ascii=False))
