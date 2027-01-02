"""Local opt-in response path. Host owns scope, review, and the receiver.
This does NOT intercept native ChatGPT or call remote TRACE with draft text.
"""
from dataclasses import dataclass, asdict
from datetime import datetime, timezone
from hashlib import sha256
import json
import re
from typing import Callable
from uuid import uuid4
from novelty import Claim, Passage, before_claim

NOVELTY_MARKER = re.compile(
    r"\b(?:new idea|novel idea|original idea|first time (?:i|we) (?:considered|thought)"
    r"|i just realized|i['’]ve never considered|i have never considered"
    r"|never before (?:proposed|considered)|unprecedented)\b", re.I
)
PREFIX = re.compile(
    r"^\s*(?:(?:a|my|our)\s+(?:new|novel|original)\s+idea|i just realized"
    r"|i['’]ve never considered(?: this before)?|i have never considered(?: this before)?)\s*[:—-]\s*", re.I
)
EXTENSION = re.compile(r"(?<=\s)(?:new extension|possible extension)\s*:\s*", re.I)

def digest(value):
    return sha256(json.dumps(value, sort_keys=True, ensure_ascii=False,
                             separators=(",", ":")).encode()).hexdigest()

def utc():
    return datetime.now(timezone.utc).isoformat()

@dataclass(frozen=True)
class ScopedRecord:
    owner: str
    passage: Passage

class LocalCatalog:
    """In-process synthetic catalog; owner labels are fixture labels, not auth."""
    def __init__(self, records, fail=False):
        self.records = tuple(records)
        self.fail = fail
        self.calls = 0
    def load(self, owner):
        self.calls += 1
        if self.fail:
            raise RuntimeError("synthetic read failure")
        return tuple(x.passage for x in self.records if x.owner == owner)

@dataclass(frozen=True)
class HostScope:
    owner: str                   # supplied by TRUSTED host only
    allowed_sources: frozenset[str]
    coverage: str
    novelty_enabled: bool = False

class ResponsePath:
    """Only the host calls this before delivery. Never expose the unrestricted
    receiver to a model; no network adapter is supplied in this prototype."""
    def __init__(self, scope: HostScope, catalog: LocalCatalog):
        self.scope, self.catalog = scope, catalog

    def dispatch(self, *, trusted_owner: str, draft: str, claim_date: str,
                 receive: Callable[[str], object],
                 review_receive: Callable[[dict], object]) -> dict:
        if trusted_owner != self.scope.owner:
            # Fail before loading or exposing the draft.
            raise PermissionError("host scope mismatch")
        if not isinstance(draft, str):
            raise TypeError("draft must be text")
        request_id = str(uuid4())
        events = []

        def event(stage, **detail):
            payload = {"stage":stage, "utc":utc(), "request_id":request_id,
                       "detail":detail,
                       "prev":events[-1]["digest"] if events else "0"*64}
            events.append({**payload,"digest":digest(payload)})

        event("draft_received",draft_sha256=sha256(draft.encode()).hexdigest(),
              byte_length=len(draft.encode()),owner_scope=self.scope.owner,
              owner_basis="host supplied; independent authentication outside prototype")
        markers = list(NOVELTY_MARKER.finditer(draft)) if self.scope.novelty_enabled else []
        if not markers:
            event("review_skipped",reason="no_detected_marker" if self.scope.novelty_enabled else "feature_disabled")
            event("delivery_attempted",text_sha256=sha256(draft.encode()).hexdigest())
            try:
                receive(draft)
            except Exception as exc:
                event("delivery_outcome_unknown",failure=type(exc).__name__)
                return {"request_id":request_id,"disposition":"delivery_outcome_unknown","draft":draft,
                        "delivered_text":None,"review":None,"events":events}
            event("delivery_returned")
            return {"request_id":request_id,"disposition":"passed_unchanged","draft":draft,
                    "delivered_text":draft,"review":None,"events":events}

        event("novelty_marker_detected",matches=[{"text":m.group(),"offset":m.start()} for m in markers])
        # Keep extraction simple and inspectable. Multiple or implicit claims
        # are not parsed reliably; never use this as a completeness guarantee.
        parts = EXTENSION.split(PREFIX.sub("",draft,count=1),maxsplit=1)
        core = parts[0].strip()
        extension = parts[1].strip() if len(parts)>1 else None

        def load():
            event("review_load_attempted",scope=self.scope.owner)
            return self.catalog.load(self.scope.owner)

        def consume(packet):
            event("review_returned",status="failed" if "failure" in packet else "reviewed",
                  packet_sha256=digest(packet),failure=packet.get("failure"))
            return packet

        try:
            if not core or len(draft)>2000:
                raise ValueError("draft cannot be safely parsed within bound")
            packet = before_claim(Claim(claim_date,core,extension),load,
                                  self.scope.allowed_sources,self.scope.coverage,consume)
        except Exception as exc:
            packet = {"global_novelty":"unknown","personal_recollection":"not_established_by_retrieval",
                      "failure":type(exc).__name__}
            event("review_returned",status="failed",packet_sha256=digest(packet),failure=packet["failure"])
        # Host hands the full draft and advisory packet to a PRIVATE review
        # receiver instead of publishing an unqualified novelty claim.
        result = {"request_id":request_id,"disposition":"held_for_reconsideration",
                  "draft":draft,"delivered_text":None,"review":packet,"events":events}
        event("delivery_held",reason="novelty_unverified")
        try:
            review_receive(result)
        except Exception as exc:
            event("private_review_receiver_failed",failure=type(exc).__name__)
            # Delivery stays held. Never retry an uncertain callback blindly.
            result["disposition"]="held_review_receiver_failed"
            return result
        event("private_review_receiver_returned")
        return result

def verify_events(events):
    previous="0"*64
    for e in events:
        unsigned={k:v for k,v in e.items() if k!="digest"}
        if e["prev"]!=previous or digest(unsigned)!=e["digest"]:
            return False
        previous=e["digest"]
    return True
