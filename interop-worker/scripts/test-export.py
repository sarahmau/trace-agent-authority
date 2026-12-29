"""Independent mutation checks against locally generated SQLite export."""
import importlib.util,json,pathlib,hashlib
spec=importlib.util.spec_from_file_location('verify',pathlib.Path(__file__).with_name('verify-export.py'))
v=importlib.util.module_from_spec(spec);spec.loader.exec_module(v)
raw=pathlib.Path('/tmp/trace-test-export.json').read_bytes()
anchor=hashlib.sha256(raw).hexdigest();assert v.verify(raw,anchor)['external_anchor_checked']
for mode in ('edit','delete','swap','manifest'):
 d=json.loads(raw)
 if mode=='edit': d['rows'][0]['row_json']+=' '
 if mode=='delete': d['rows'].pop()
 if mode=='swap': d['rows'][0],d['rows'][1]=d['rows'][1],d['rows'][0]
 if mode=='manifest': d['manifest_json']+=' '
 try: v.verify(json.dumps(d).encode());raise AssertionError('mutation accepted: '+mode)
 except ValueError: pass
# An administrator with write access can produce a completely recomputed export.
# Rehash with a changed payload and valid structure; only the external anchor rejects.
d=json.loads(raw);first=json.loads(d['rows'][0]['row_json']);payload=json.loads(first[5]);payload['test_mutation']=True;first[5]=json.dumps(payload);d['rows'][0]['row_json']=json.dumps(first,separators=(',',':'))
prev='0'*64
for row in d['rows']:
 row['previous_sha256']=prev;row['sha256']=v.digest('TRACE-ROW-v1\n'+prev+'\n'+row['row_json']);prev=row['sha256']
m=json.loads(d['manifest_json']);m['chain_head_sha256']=prev;d['manifest_json']=json.dumps(m,separators=(',',':'));d['manifest_sha256']=v.digest('TRACE-MANIFEST-v1\n'+d['manifest_json'])
rewritten=json.dumps(d).encode();assert v.verify(rewritten)['verified']
try:v.verify(rewritten,anchor);raise AssertionError('changed export accepted against original anchor')
except ValueError:pass
print('6 export verification/mutation cases passed, including complete rehash rejected by external anchor.')
