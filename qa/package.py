import json,shutil,zipfile,hashlib,struct,subprocess,collections,re
from pathlib import Path
from lxml import html,etree

root=Path.cwd()
out=root/'build'
out.mkdir(exist_ok=True)
if shutil.disk_usage(out).free < 1536*2**20: raise RuntimeError('Keep 1.5 GiB free')
name='PrivateNESS-0.23.0'
files=Path('qa/runtime-files.txt').read_text().splitlines()
def sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
assert shutil.disk_usage(out).free > 1536*2**20
def pack(fname,names,prefix=''):
 with zipfile.ZipFile(fname,'x',compression=zipfile.ZIP_DEFLATED,compresslevel=9) as z:
  for f in sorted(names):
   entry=zipfile.ZipInfo(prefix+f,(2026,12,22,0,0,0))
   entry.compress_type=zipfile.ZIP_DEFLATED
   entry.external_attr=(0o100755 if f.endswith('.sh') else 0o100644)<<16
   z.writestr(entry,Path(f).read_bytes())
 with zipfile.ZipFile(fname) as z:
  assert z.testzip() is None
  for f in names:assert z.read(prefix+f)==Path(f).read_bytes()
 print(fname.name,len(names),fname.stat().st_size,sha(fname))
manifest=json.loads(Path('manifest.json').read_text())
for key,v in manifest['icons'].items():
 assert struct.unpack('>II',Path(v).read_bytes()[16:24])==(int(key),int(key))
assert manifest['icons']==manifest['action']['default_icon']
assert manifest['background']['service_worker'] in files
assert manifest['options_ui']['page'] in files
assert all(j in files for cs in manifest['content_scripts'] for j in cs['js'])
assert all(j in files for rs in manifest.get('web_accessible_resources',[]) for j in rs['resources'])
assert len(set(files))==len(files)
rules=json.loads(Path('rules_analytics.json').read_text())
assert len({r['id'] for r in rules})==len(rules)
for f in files:
 if f.endswith('.html'):
  tree=html.fromstring(Path(f).read_bytes())
  dup=[k for k,v in collections.Counter(tree.xpath('//@id')).items() if v>1]
  assert not dup,(f,dup)
  for ref in tree.xpath('//@src|//@href'):
   if not ref.startswith(('https:','mailto:','#')):assert ref in files,(f,ref)
  assert not tree.xpath('//script[not(@src)]')
  assert not [k for e in tree.iter() for k in e.keys() if k.lower().startswith('on')]
 if f.endswith('.json'):json.loads(Path(f).read_bytes())
 if f.endswith('.js'):
  subprocess.run(['node','--check',f],check=True)
  for ref in re.findall("from ['\"]\\./(.*?)[\x22']",Path(f).read_text(encoding='utf8')):assert ref in files,ref
etree.XMLSchema(etree.parse('worm-benji.xsd',etree.XMLParser(no_network=True,resolve_entities=False)))
pack(out/(name+'.zip'),files)
