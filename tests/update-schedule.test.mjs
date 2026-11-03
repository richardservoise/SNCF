import {test} from 'node:test';import assert from 'node:assert/strict';import {execFileSync} from 'node:child_process';
test('Extraction GTFS : toute la journée, calendrier et exceptions',()=>{
 const script=`import io,csv,zipfile,json,importlib.util
spec=importlib.util.spec_from_file_location('extractor','scripts/update_schedule.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
b=io.BytesIO()
with zipfile.ZipFile(b,'w') as z:
 z.writestr('trips.txt','trip_id,service_id,trip_headsign\\na,s,100\\nb,s,200\\nc,s,300\\n')
 z.writestr('stop_times.txt','trip_id,stop_id,stop_sequence,departure_time,arrival_time\\na,StopPoint:OCETrain TER-87286146,1,05:12:00,05:12:00\\na,StopPoint:OCETrain TER-87286005,2,05:30:00,05:30:00\\nb,StopPoint:OCETrain TER-87286146,1,10:10:00,10:10:00\\nb,StopPoint:OCETrain TER-87286005,2,10:30:00,10:30:00\\nc,StopPoint:OCETrain TER-87286005,1,22:20:00,22:20:00\\nc,StopPoint:OCETrain TER-87286146,2,22:35:00,22:35:00\\n')
 z.writestr('calendar.txt','service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\\ns,1,1,1,1,1,1,1,20261102,20261104\\n')
 z.writestr('calendar_dates.txt','service_id,date,exception_type\\ns,20261103,2\\ns,20261105,1\\n')
d=m.extract(b.getvalue());assert len(d['trains'])==3
assert {t['departure'] for t in d['trains']}=={'05:12','10:10','22:20'}
assert all(t['dates']==['20261102','20261104','20261105'] for t in d['trains'])
print('OK')`;
 assert.equal(execFileSync('python3',['-c',script],{cwd:new URL('..',import.meta.url),encoding:'utf8'}).trim(),'OK');
});
