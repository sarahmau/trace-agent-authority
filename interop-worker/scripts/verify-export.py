#!/usr/bin/env python3
"""Verify a TRACE export without contacting TRACE. Python standard library only."""
import argparse, hashlib, json, pathlib, collections

def digest(text): return hashlib.sha256(text.encode('utf-8')).hexdigest()
def verify(raw, expected=None):
    file_hash=hashlib.sha256(raw).hexdigest()
    if expected is not None and file_hash!=expected.lower(): raise ValueError("externally retained file hash mismatch")
    doc=json.loads(raw)
    m=doc['manifest_json']
    if digest('TRACE-MANIFEST-v1\n'+m)!=doc['manifest_sha256']: raise ValueError("manifest digest mismatch")
    manifest=json.loads(m)
    if manifest['format']!='TRACE-stored-row-export-v1': raise ValueError("unknown format")
    tables=['receipt_events','claude_receipt_events','gemini_receipt_events','ingress_events']
    if manifest['table_order']!=tables: raise ValueError("unknown table order")
    counts={t:0 for t in tables}; stages={t:collections.defaultdict(set) for t in tables}
    prev='0'*64; previous_key=None
    for row in doc['rows']:
        s=row['row_json']
        if row['previous_sha256']!=prev or row['sha256']!=digest('TRACE-ROW-v1\n'+prev+'\n'+s): raise ValueError("broken row chain")
        table,ident,stage,utc,label,payload=json.loads(s)
        if table not in tables or stage not in ('started','finished') or utc>manifest['cutoff_utc']: raise ValueError("row outside declared export scope")
        key=(tables.index(table),utc,ident,stage)
        if previous_key is not None and key<=previous_key: raise ValueError("duplicate or wrong order")
        previous_key=key
        if stage in stages[table][ident]: raise ValueError("duplicate receipt stage")
        stages[table][ident].add(stage); counts[table]+=1
        json.loads(payload) # exact stored representation remains in row_json
        prev=row['sha256']
    pairs={}
    for t in tables:
        v=stages[t].values()
        pairs[t]={'complete':sum(x=={'started','finished'} for x in v),'unmatched_start':sum(x=={'started'} for x in v),'orphan_finish':sum(x=={'finished'} for x in v)}
    if counts!=manifest['counts'] or pairs!=manifest['pairs'] or prev!=manifest['chain_head_sha256'] or sum(counts.values())!=manifest['total_rows']: raise ValueError("manifest reconciliation mismatch")
    return {'verified':True,'file_sha256':file_hash,'cutoff':manifest['cutoff_utc'],'counts':counts,'pairs':pairs,'external_anchor_checked':expected is not None,'limitations':'A matching chain alone cannot detect replacement of the entire export and manifest. Retain the original file or its SHA-256 independently. Missing events upstream or omitted before capture cannot be inferred.'}
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('file');p.add_argument('--expected-sha256');a=p.parse_args()
    try: print(json.dumps(verify(pathlib.Path(a.file).read_bytes(),a.expected_sha256),indent=2))
    except Exception as e: raise SystemExit('VERIFICATION FAILED: '+str(e))
