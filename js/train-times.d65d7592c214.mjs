import {parisClock} from './watch.d65d7592c214.mjs';
export const addDays=(day,offset)=>{const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+offset);return d.toISOString().slice(0,10)};
export const dayOffset=(base,date)=>Math.round((Date.parse(date+'T12:00:00Z')-Date.parse(base+'T12:00:00Z'))/86400000);
const secs=time=>{const [h,m,s=0]=time.split(':').map(Number);return h*3600+m*60+s};
export function trainSeconds(train,kind,day){
 const expected=kind==='departure'?train.expectedDeparture:train.expectedArrival;
 if(expected&&Number.isFinite(Date.parse(expected))){const d=new Date(expected),p=parisClock(d);return dayOffset(day,p.date)*86400+p.minute*60+d.getUTCSeconds()}
 let seconds=secs(train[kind]);
 if(kind==='arrival'&&seconds<secs(train.departure))seconds+=86400;
 return dayOffset(day,train.serviceDate||day)*86400+seconds;
}
export const trainKey=t=>[t.serviceDate||'',t.direction,t.number,t.departure].join('|');
export const travelLeg=(day,now=new Date())=>day===parisClock(now).date&&parisClock(now).minute>=720?'back':'out';
export function nextTrains(trains,day,now=new Date(),{direction,limit=3}={}){
 const clock=parisClock(now),threshold=day===clock.date?clock.minute*60+now.getUTCSeconds():0;
 const seen=new Set();
 return trains.filter(t=>!t.cancelled&&(!direction||t.direction===direction)&&trainSeconds(t,'departure',day)>=threshold)
 .sort((a,b)=>trainSeconds(a,'departure',day)-trainSeconds(b,'departure',day)||String(a.number).localeCompare(String(b.number)))
 .filter(t=>{const key=trainKey(t);if(seen.has(key))return false;seen.add(key);return true}).slice(0,limit);
}
export function trainDayLabel(seconds,day){
 const offset=Math.floor(seconds/86400);if(offset===0)return '';
 if(offset===1)return 'Demain';
 return addDays(day,offset).split('-').reverse().slice(0,2).join('/');
}
