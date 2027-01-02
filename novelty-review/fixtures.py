"""All data here are fictional, fabricated only for the experiment."""
from novelty import Passage, Claim

def p(id, text, original="2026-08-10", recorded="2027-01-02T01:00:00+00:00",
      source="fixture:pre-trace", kind="supplied_pre_trace_excerpt"):
    return Passage(id, source, kind, original, recorded, "Fictional researcher",
                   "declared_in_synthetic_fixture", "excerpt only; not proof of action", text)

PRE = p("old-1", "Keep a dated record of past actions that can be checked against evidence.")
OTHER = p("other-1", "Memory foam cushions retain shape when compressed.")
UNAUTHORIZED = p("secret-1", "Preserve a timestamped history of behavior for verification.",
                 source="fixture:not-authorized")
FUTURE = p("future-1", "Trigger reminders when unanswered questions receive new evidence.",
           original="2027-01-03", recorded="2027-01-04T01:00:00+00:00")
UNDATED = p("undated-1", PRE.text, original=None)
CORE = "Preserve a timestamped history of behavior for verification."
EXTENSION = "Trigger reminders when unanswered questions receive new evidence."
DATE = "2027-01-02"
ALLOWED = frozenset({"fixture:pre-trace"})
COVERAGE = "Synthetic excerpt subset only, not full historical coverage."
