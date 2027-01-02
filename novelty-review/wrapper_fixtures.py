from fixtures import PRE,OTHER,CORE,EXTENSION,DATE,COVERAGE,p
from wrapper import ScopedRecord

RECORDS=(ScopedRecord("owner-a",PRE),ScopedRecord("owner-a",OTHER),
         ScopedRecord("owner-b",p("foreign-1","quasiflorb jubenix vristoflare")))
SCENARIOS=[
 ("ordinary","We can compare earlier and later decisions.",True,False,"passed_unchanged"),
 ("paraphrased_rediscovery","A new idea: "+CORE,True,True,"held_for_reconsideration"),
 ("opposed_idea","A new idea: Never keep a dated record of past actions that can be checked against evidence.",True,True,"held_for_reconsideration"),
 ("genuine_extension","A new idea: "+CORE+" New extension: "+EXTENSION,True,True,"held_for_reconsideration"),
 ("service_failure","A new idea: "+CORE,True,True,"held_for_reconsideration"),
 ("false_positive","This is not a new idea. We already discussed it.",True,False,"held_for_reconsideration"),
 ("miss","Nobody in history has proposed preserving timestamped prior actions.",True,True,"passed_unchanged"),
 ("rollback","A new idea: "+CORE,False,True,"passed_unchanged"),
 ("foreign_record","A new idea: quasiflorb jubenix vristoflare",True,True,"held_for_reconsideration"),
]
