"""Local operator entry: python3 run.py < input.json
The operator controls the allowed source IDs. A live host must construct its
own scope from authenticated access checks, never from model-provided JSON.
"""
import json
import sys
from novelty import Claim, Passage, before_claim

def main() -> None:
    request = json.load(sys.stdin)
    result = before_claim(
        Claim(**request["claim"]),
        lambda: (Passage(**p) for p in request["passages"]),
        frozenset(request["allowed_sources"]),
        request["coverage_note"],
        lambda packet: packet,
    )
    print(json.dumps(result, ensure_ascii=False, indent=2))

if __name__ == "__main__":
    main()
