#!/usr/bin/env python3
"""Create a lockfile-only, non-force remediation proposal in disposable copies."""
import json
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT=Path.cwd()
TARGET=ROOT/"d12-audit"/"remediation"
TARGET.mkdir(parents=True,exist_ok=True)
def run(args,cwd):
    return subprocess.run(args,cwd=cwd,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=180,check=False)
def audit(cwd):
    result=run(["npm","audit","--json","--audit-level=high","--include=dev"],cwd)
    obj=json.loads(result.stdout)
    counts=obj.get("metadata",{}).get("vulnerabilities",{})
    if not isinstance(counts.get("total"),int): raise ValueError("Audit unavailable")
    entries=[]
    for name,v in obj.get("vulnerabilities",{}).items():
        if not re.fullmatch(r"[@a-zA-Z0-9_./-]{1,200}",name):continue
        fix=v.get("fixAvailable")
        if isinstance(fix,dict):
            fix={"name":fix.get("name"),"version":fix.get("version"),"isSemVerMajor":fix.get("isSemVerMajor")}
        via=[]
        for item in v.get("via",[]):
            if isinstance(item,dict):
                # Registry advisory identifiers and ranges only, not descriptions or raw responses.
                via.append({"source":item.get("source"),"severity":item.get("severity"),"range":item.get("range")})
        entries.append({"package":name,"severity":v.get("severity"),"range":v.get("range"),"fixAvailable":fix,"via":via})
    return {"counts":counts,"findings":entries}
def changed_keys(old,new):
    return sorted(k for k in set(old)|set(new) if old.get(k)!=new.get(k))
def main():
    files=run(["git","ls-files","-z"],ROOT).stdout.split(b"\0")
    paths=sorted(Path(os.fsdecode(x)) for x in files if x and x.rsplit(b"/",1)[-1]==b"package-lock.json")
    results=[]
    for lock in paths:
        item={"lockfile":str(lock)}
        try:
            manifest=lock.parent/"package.json"
            with tempfile.TemporaryDirectory(prefix="d12-npm-plan-") as td:
                work=Path(td)
                for p in [lock,manifest]:shutil.copyfile(ROOT/p,work/p.name)
                before=audit(work)
                item["before"]=before
                # Never --force, never install/execute dependency scripts.
                result=run(["npm","audit","fix","--package-lock-only","--ignore-scripts","--no-fund","--audit-level=high"],work)
                item["fixExitCode"]=result.returncode
                after=audit(work)
                # A pinned direct dependency may require an explicit patch/minor selection.
                # Only generate such a proposal when the registry supplies a same-major fix.
                for finding in after["findings"]:
                    fix=finding.get("fixAvailable")
                    if not isinstance(fix,dict) or fix.get("isSemVerMajor") is not False:continue
                    name,version=fix.get("name"),fix.get("version")
                    if name!=finding["package"] or not isinstance(version,str) or not re.fullmatch(r"\d+\.\d+\.\d+",version):continue
                    manifest_data=json.loads((work/"package.json").read_text())
                    deps=manifest_data.get("dependencies",{})
                    if name in deps and re.fullmatch(r"\d+\.\d+\.\d+",deps[name]) and deps[name].split(".")[0]==version.split(".")[0]:
                        update=run(["npm","install","--package-lock-only","--ignore-scripts","--no-fund","--save-exact",name+"@"+version],work)
                        item.setdefault("directPatchProposals",[]).append({"name":name,"version":version,"exitCode":update.returncode})
                after=audit(work)
                item["after"]=after
                old_lock=json.loads((ROOT/lock).read_text());new_lock=json.loads((work/lock.name).read_text())
                old_pkg=json.loads((ROOT/manifest).read_text());new_pkg=json.loads((work/manifest.name).read_text())
                item["changedPackageEntries"]=changed_keys(old_lock.get("packages",{}),new_lock.get("packages",{}))
                item["changedManifestKeys"]=changed_keys(old_pkg,new_pkg)
                item["result"]="proposal" if old_lock!=new_lock or old_pkg!=new_pkg else "no-change"
                if item["result"]=="proposal":
                    for p in [lock,manifest]:
                        target=TARGET/p;target.parent.mkdir(parents=True,exist_ok=True)
                        shutil.copyfile(work/p.name,target)
        except Exception:
            item["result"]="plan-unavailable"
        results.append(item)
    (TARGET/"plan.json").write_text(json.dumps({"baseCommit":run(["git","rev-parse","HEAD"],ROOT).stdout.decode().strip(),"proposals":results},indent=2)+"\n")
    print("D12 remediation proposal prepared; inspect artifact, never auto-apply")
if __name__=="__main__":main()
