"""Offline advisory novelty check. Only host-authorized, supplied passages.
No network, storage writes, hidden reasoning, or personal-memory inference.
"""
from dataclasses import dataclass, asdict
from datetime import date, datetime
from math import sqrt
import re
from typing import Callable, Iterable

# Small, deliberately explicit synonym vocabulary, not an embedding model.
ALIASES = {
    "preserve": "keep", "preserves": "keep", "retaining": "keep",
    "retain": "keep", "recorded": "record", "records": "record",
    "history": "record", "log": "record", "logs": "record",
    "actions": "action", "behavior": "action", "behaviour": "action",
    "dated": "date", "timestamped": "date", "time-stamped": "date",
    "verification": "verify", "verified": "verify", "checking": "verify",
    "checked": "verify", "check": "verify", "verifiable": "verify",
    "earlier": "past", "previous": "past", "prior": "past",
    "reminders": "reminder", "alerts": "reminder", "alert": "reminder",
    "unanswered": "open", "unresolved": "open", "questions": "question",
    "associations": "association", "connections": "association",
}
STOP = set("a an the to of in on for it its by is are be being with from and or that this as can could should would will later about when before after".split())
GENERIC = set("memory record keep past layer system model data idea information".split())


def tokens(text: str) -> set[str]:
    return {ALIASES.get(w, w) for w in re.findall(r"[a-z]+(?:-[a-z]+)?", text.lower())
            if w not in STOP}


@dataclass(frozen=True)
class Passage:
    record_id: str
    source_id: str
    source_kind: str       # e.g. trace_note, supplied_pre_trace_excerpt
    original_date: str | None  # date of original utterance; never substitute recorded_at
    recorded_at: str      # ISO datetime including timezone
    speaker: str         # declared speaker, not authenticated person/agent
    speaker_assurance: str
    uncertainty: str
    text: str            # verbatim excerpt

    def __post_init__(self):
        if any(not isinstance(x, str) or not x.strip() for x in (
                self.record_id, self.source_id, self.source_kind,
                self.speaker, self.speaker_assurance, self.uncertainty, self.text)):
            raise ValueError("missing source provenance")
        recorded = datetime.fromisoformat(self.recorded_at)
        if recorded.tzinfo is None:
            raise ValueError("recorded_at must contain a timezone")
        if self.original_date is not None:
            date.fromisoformat(self.original_date)


@dataclass(frozen=True)
class Claim:
    claim_date: str
    core: str
    extension: str | None = None  # independently supplied, not inferred by the checker

    def __post_init__(self):
        date.fromisoformat(self.claim_date)
        if not self.core.strip() or (self.extension is not None and not self.extension.strip()):
            raise ValueError("empty claim")


def compare(query: str, passage: Passage) -> dict:
    a, b = tokens(query), tokens(passage.text)
    shared = a & b
    specific = shared - GENERIC
    score = len(shared) / sqrt(len(a) * len(b)) if a and b else 0.0
    return {"score": round(score, 6), "shared_tokens": sorted(shared),
            "specific_tokens": sorted(specific),
            "strong_lead": len(specific) >= 2 and score >= 0.40}


def assess(claim: Claim, authorized_passages: Iterable[Passage],
           allowed_sources: frozenset[str], coverage_note: str) -> dict:
    """The host supplies scope; data in a passage cannot grant access."""
    if not coverage_note.strip():
        raise ValueError("explicit coverage description required")
    accepted, excluded, seen = [], 0, set()
    for p in authorized_passages:
        if p.source_id not in allowed_sources:
            excluded += 1
            continue
        if p.record_id in seen:
            raise ValueError("duplicate eligible record ID")
        seen.add(p.record_id)
        accepted.append(p)
    cutoff = date.fromisoformat(claim.claim_date)

    def review(component: str) -> dict:
        scored = []
        for p in accepted:
            if p.original_date and date.fromisoformat(p.original_date) >= cutoff:
                # Same-day order is not established by day-level timestamps.
                continue
            m = compare(component, p)
            if m["shared_tokens"]:
                scored.append((p, m))
        scored.sort(key=lambda pm: (-int(pm[1]["strong_lead"]), -pm[1]["score"],
                                   pm[0].record_id))
        strongest = None
        status = "no_related_prior_lead_in_supplied_scope"
        if scored:
            p, m = scored[0]
            strongest = {"passage": asdict(p), **m}
            if m["strong_lead"]:
                status = "related_prior_lead" if p.original_date else "related_undated_lead"
            else:
                status = "weak_lexical_lead_only"
        return {"component": component, "status": status,
                "strongest_passage": strongest,
                "interpretation": "Similarity is a review lead, not semantic equivalence or attribution."}

    core = review(claim.core)
    extension = review(claim.extension) if claim.extension is not None else None
    return {
        "claim_date": claim.claim_date, "core": core, "extension": extension,
        "coverage": {"description": coverage_note, "eligible_records": len(accepted),
                     "excluded_unauthorized_count": excluded,
                     "unproved_complete": True},
        "global_novelty": "unknown",
        "personal_recollection": "not_established_by_retrieval",
        "may_be_new": claim.extension if extension and core["status"] == "related_prior_lead" and extension["status"] in {
            "no_related_prior_lead_in_supplied_scope", "weak_lexical_lead_only"
        } else None,
        "note": "A candidate extension warrants review; no absence of history proves novelty."
    }


def before_claim(claim: Claim, load: Callable[[], Iterable[Passage]],
                 allowed_sources: frozenset[str], coverage_note: str,
                 receive: Callable[[dict], object]) -> object:
    """Host hook: run retrieval before delivering a claim-review packet.
    No direct publication or claim rewriting. Loader failure remains visible.
    """
    try:
        packet = assess(claim, load(), allowed_sources, coverage_note)
    except Exception as exc:
        # Exception types, not possibly sensitive exception messages.
        packet = {"claim_date": claim.claim_date, "core": {"component": claim.core},
                  "extension": {"component": claim.extension} if claim.extension else None,
                  "global_novelty": "unknown",
                  "personal_recollection": "not_established_by_retrieval",
                  "failure": type(exc).__name__, "may_be_new": None,
                  "coverage": {"description": coverage_note, "unproved_complete": True}}
    return receive(packet)
