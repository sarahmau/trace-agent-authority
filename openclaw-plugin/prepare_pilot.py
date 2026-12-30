"""Create a new disposable public-data pilot, not an OpenClaw config editor."""
import argparse
import json
from pathlib import Path
import shutil
import sys

def main():
    p = argparse.ArgumentParser()
    p.add_argument("directory", help="new test directory; must not already exist")
    p.add_argument("--agent", default="main")
    args = p.parse_args()
    root = Path(args.directory).expanduser().resolve()
    repo = Path(__file__).resolve().parent.parent
    broker = repo / "controlled-dispatcher/runtime.py"
    sources = {"README.md": repo / "README.md",
               "broker.py": broker,
               "check.py": repo / "controlled-dispatcher/test_runtime.py"}
    if not all(f.is_file() for f in sources.values()):
        raise SystemExit("Run from a complete TRACE repository checkout")
    root.mkdir(mode=0o700, parents=False, exist_ok=False)
    for folder in ("public", "state", "workspace"):
        (root / folder).mkdir(mode=0o700)
    for name, source in sources.items():
        shutil.copyfile(source, root / "public" / name)
    patch = {
        "plugins": {"entries": {"trace-pilot": {"config": {
            "pythonPath": str(Path(sys.executable).resolve()),
            "dispatcherPath": str(broker),
            "publicDir": str(root / "public"),
            "stateDir": str(root / "state"),
            "agentId": args.agent}}}},
        "tools": {
            "profile": "full",
            "allow": ["trace_read_public_file", "trace_hash_public_file",
                      "trace_save_manifest", "trace_find_history", "trace_get_receipt"],
            "toolSearch": False,
            "elevated": {"enabled": False}
        },
        "agents": {"defaults": {"workspace": str(root / "workspace")}}
    }
    patch_path = root / "pilot-patch.json"
    patch_path.write_text(json.dumps(patch, indent=2) + "\n")
    patch_path.chmod(0o600)
    print("Created public fixtures, separate private state and empty workspace.")
    print("Review this patch before applying ONLY to a disposable OpenClaw profile:")
    print(patch_path)

if __name__ == "__main__":
    main()
