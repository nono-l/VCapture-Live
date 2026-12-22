import zipfile,io,sys,json,wave,pathlib,glob
base=pathlib.Path(sys.argv[1])
raw=sorted(base.glob('fixture-*/take.pcm'),key=lambda p:p.stat().st_mtime_ns)[-1].read_bytes()
for name,dur,offset,nclips in [('VCapture-Sample',12,0,2),('trim',9.1,1.08,2),('tail',2,9.05,1),('silent',8,None,1)]:
 with zipfile.ZipFile(base/(name+'.zip')) as z:
  assert z.testzip() is None
  p=json.loads(z.read('project.json'))
  assert p['audio']['duration']==dur and len(p['clips'])==nclips
  assert len(p['assets'])==nclips
  cursor=0
  for a,c in zip(p['assets'],p['clips']):
   assert a['duration']<=10 and a['id']==c['assetId'] and a['file'] in z.namelist()
   assert c['startTime']==cursor
   cursor=c['endTime']
  assert cursor==dur
  with wave.open(io.BytesIO(z.read(p['audio']['file']))) as w:
   assert w.getframerate()==48000 and w.getnframes()==round(dur*48000)
   data=w.readframes(w.getnframes())
   if offset is None: assert not any(data)
   else:
    start=round(offset*48000)*4
    assert data==raw[start:start+len(data)]
  print(name,'PASS')
