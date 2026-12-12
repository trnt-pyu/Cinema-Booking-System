#!/usr/bin/env python3
"""Reachable history and dependency audit; emits metadata only, never matched text."""
import argparse
import json
import os
import re
import subprocess
from pathlib import Path

PATTERNS = {
    "pem-private-key": rb"-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----",
    "ed25519-private-der": rb"MC4CAQAwBQYDK2VwBCIEI[A-Za-z0-9+/]{35,}",
    "github-token": rb"(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})",
    "aws-access-key": rb"(?:AKIA|ASIA)[A-Z0-9]{16}",
    "compact-jwt": rb"eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{15,}",
    "ticket-qr": rb"\bctk_v1_[A-Za-z0-9_-]{43}\b",
    "manual-ticket-code": rb"\bctm_v1_[0-9a-f]{32}\b",
}
LIMIT = 8 * 1024 * 1024

# Individually reviewed immutable historical test blobs. Each contains exactly
# one deterministic synthetic manual code in a mocked browser session.
# Do not allowlist paths, prefixes, patterns, or unreviewed new blobs.
# A future exception requires a separate security review of the exact object,
# all credential patterns, provenance and matching regression tests.
REVIEWED_TEST_FIXTURE = {
    "blob": "4270ef4fa20852e0e82a198c6498cffae524a4bd",
    "pattern": "manual-ticket-code",
    "path": "frontend/src/features/tickets/TicketDetailPage.test.jsx",
    "sourceCommit": "a542696e69cb7d9f04b54cc3e3ca3e58a30fa299",
    "reason": "deterministic synthetic manual code in mocked Guest cancellation UI test",
}
REVIEWED_B11_TEST_FIXTURE = {
    "blob": "39fcc12a898fe2316c7e17c0df1c9ab3baccc2e4",
    "pattern": "manual-ticket-code",
    "path": "frontend/src/features/tickets/ticket.ui.test.jsx",
    "sourceCommit": "be8ea57651685d649e970b3c6fe581b1a5a07c70",
    "reason": "deterministic synthetic manual code in mocked Ticket lookup UI test",
}
REVIEWED_TEST_FIXTURES = (REVIEWED_TEST_FIXTURE, REVIEWED_B11_TEST_FIXTURE)


def classify_blob(oid, content):
    types = [name for name, pattern in PATTERNS.items() if re.search(pattern, content)]
    if not types:
        return None, None
    # Match the immutable Git object, the sole pattern and the exact single
    # synthetic value. Git cat-file supplies the bytes of that object.
    # All other patterns and object IDs remain blocking, including copies.
    for fixture in REVIEWED_TEST_FIXTURES:
        if oid == fixture["blob"] and types == [fixture["pattern"]]:
            hits = re.findall(PATTERNS[fixture["pattern"]], content)
            synthetic = b"ctm_v1_" + b"0123456789abcdef" * 2
            if hits == [synthetic]:
                return None, {**fixture, "count": 1}
    return {"blob": oid, "patterns": types}, None

def git(*args, data=None):
    return subprocess.run(["git", *args], input=data, stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL, check=True, timeout=180).stdout

def scan_history():
    ids = sorted({line.split(b" ", 1)[0] for line in git("rev-list", "--objects", "--all", "HEAD").splitlines()})
    metadata = git("cat-file", "--batch-check", data=b"\n".join(ids)+b"\n").splitlines()
    if len(metadata) != len(ids):
        raise RuntimeError("Incomplete object metadata")
    checked, omitted, matches, reviewed_fixtures = 0, [], [], []
    for line in metadata:
        oid, kind, size = line.split()
        if kind != b"blob":
            continue
        if int(size) > LIMIT:
            omitted.append(oid.decode())
            continue
        content = git("cat-file", "blob", oid.decode())
        if len(content) != int(size):
            raise RuntimeError("Incomplete blob read")
        checked += 1
        finding, reviewed = classify_blob(oid.decode(), content)
        if finding:
            matches.append(finding)
        if reviewed:
            reviewed_fixtures.append(reviewed)
    paths = set(git("log", "--all", "HEAD", "--format=", "--name-only", "-z").split(b"\0"))
    env_paths = []
    for path in paths:
        name = path.strip().rsplit(b"/", 1)[-1]
        if (name == b".env" or name.startswith(b".env.")) and name != b".env.example":
            # Don't reproduce path contents; hash them for subsequent authorized triage.
            import hashlib
            env_paths.append(hashlib.sha256(path.strip()).hexdigest())
    return {"scope":"reachable local refs plus HEAD; pattern scan, not exhaustive secret detection",
            "refs":len(git("for-each-ref", "--format=%(refname)").splitlines()),
            "blobsScanned":checked,"oversizeBlobIds":sorted(omitted),
            "patternMatches":matches,"reviewedFixtureMatches":reviewed_fixtures,
            "nonExampleEnvPathHashes":sorted(set(env_paths))}

def audit_dependencies():
    paths = [Path(os.fsdecode(p)) for p in git("ls-files", "-z").split(b"\0")
             if p and p.rsplit(b"/",1)[-1] == b"package-lock.json"]
    if not paths:
        raise RuntimeError("No tracked npm lockfiles")
    results = []
    for lock in sorted(paths):
        try:
            completed = subprocess.run(["npm","audit","--json","--audit-level=high","--include=dev"],
                                       cwd=lock.parent,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
                                       timeout=180, check=False)
            raw = json.loads(completed.stdout)
            counts = raw.get("metadata",{}).get("vulnerabilities",{})
            levels = ["info","low","moderate","high","critical","total"]
            if not all(isinstance(counts.get(k),int) and counts[k]>=0 for k in levels):
                raise ValueError("Missing vulnerability metadata")
            if completed.returncode not in (0,1) or (completed.returncode != 0 and not (counts["high"] or counts["critical"])):
                raise ValueError("Unexpected npm audit exit")
            findings = []
            for name, v in sorted(raw.get("vulnerabilities",{}).items()):
                # npm-controlled metadata only, never raw audit JSON or request headers.
                if re.fullmatch(r"[@a-zA-Z0-9_./-]{1,200}",name) and v.get("severity") in levels[:-1]:
                    findings.append({"package":name,"severity":v["severity"],"direct":v.get("isDirect") is True})
            results.append({"lockfile":str(lock),"result":"findings" if counts["total"] else "clean",
                            "counts":{k:counts[k] for k in levels},"findings":findings})
        except (ValueError, OSError, subprocess.SubprocessError, TypeError, AttributeError):
            results.append({"lockfile":str(lock),"result":"audit-unavailable"})
    return results

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("mode",choices=["history","dependencies"])
    parser.add_argument("output")
    args=parser.parse_args()
    result={"commit":git("rev-parse","HEAD").decode().strip(),"mode":args.mode}
    try:
        if args.mode=="history":
            scan=scan_history()
            result["history"]=scan
            blocked=bool(scan["patternMatches"] or scan["nonExampleEnvPathHashes"] or scan["oversizeBlobIds"])
        else:
            entries=audit_dependencies()
            result["dependencies"]=entries
            blocked=any(x["result"]=="audit-unavailable" or x.get("counts",{}).get("high",0) or x.get("counts",{}).get("critical",0) for x in entries)
        result["result"]="REVIEW_REQUIRED" if blocked else "PASS"
    except Exception:
        result["result"]="AUDIT_UNAVAILABLE"
    target=Path(args.output)
    target.parent.mkdir(parents=True,exist_ok=True)
    target.write_text(json.dumps(result,indent=2)+"\n",encoding="utf-8")
    print("D12 audit:",args.mode,result["result"])
    return 0 if result["result"]=="PASS" else 1

if __name__=="__main__":
    raise SystemExit(main())
