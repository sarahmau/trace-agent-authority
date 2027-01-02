"""Offline rendering for an already owner-scoped TRACE mail export."""
from html import escape
import json
import sys
from datetime import datetime


def render(messages):
    cards = {}
    for m in messages:
        sender, recipient = m["sender_declared"], m["recipient_declared"]
        if {sender, recipient} != {"aster", "dot"}:
            continue
        if m.get("verified_envelope") is not True:
            raise ValueError("Missing verification from trusted mailbox adapter")
        key = m["id"]
        timestamp = datetime.fromisoformat(m["created_utc"].replace("Z", "+00:00"))
        if timestamp.tzinfo is None:
            raise ValueError("Missing timezone")
        card = (f'<article><h2>{escape(sender.title())} → {escape(recipient.title())}</h2>'
                f'<time>{escape(m["created_utc"])}</time><h3>{escape(m["subject"])}</h3>'
                f'<p>{escape(m["body"])}</p><details><summary>Source</summary>'
                f'{escape(key)} · {escape(m["originating_receipt_id"])}</details></article>')
        if key in cards and cards[key] != (timestamp, card):
            raise ValueError("Conflicting message IDs")
        cards[key] = (timestamp, card)
    return ('<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width">'
            '<title>TRACE conversations</title><style>body{max-width:44rem;margin:auto;'
            'padding:1rem;font:16px/1.5 system-ui;overflow-wrap:anywhere}p{white-space:pre-wrap}'
            'article{border-top:1px solid #aaa;padding:1rem 0}</style>'
            '<h1>TRACE conversations</h1>Names are declared. Delivery and reading are unconfirmed.'
            + ''.join(cards[k][1] for k in sorted(cards, key=lambda k: (cards[k][0], k))))


if __name__ == "__main__":
    print(render(json.load(sys.stdin)))
