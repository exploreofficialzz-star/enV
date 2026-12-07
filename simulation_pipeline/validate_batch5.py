import json,sys
from pathlib import Path
p=Path(__file__).parent
d=json.loads((p/"SIMULATION-MANIFEST.json").read_text())
s=json.loads((p/"SIMULATION-SCHEMA.json").read_text())
errs=[]
for i,r in enumerate(d["records"]):
 for k in s["required"]:
  if k not in r: errs.append((i,k))
 if r["integrationStatus"] not in {"ready_for_descriptor_integration","descriptor_ready_dcc_inspection_required"}: errs.append((i,"integrationStatus"))
print(json.dumps({"records":len(d["records"]),"errors":len(errs),"sampleErrors":errs[:10]},indent=2));sys.exit(1 if errs else 0)
