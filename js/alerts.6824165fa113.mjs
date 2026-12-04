// Messages de perturbation SNCF (SIRI Lite Situation Exchange, transport.data.gouv.fr) :
// travaux, trains supprimés, modifications d’horaires, incidents en gare.
import {ARMENTIERES,LILLE} from './realtime.6824165fa113.mjs';
export const ALERTS_URL='https://proxy.transport.data.gouv.fr/resource/sncf-siri-lite-situation-exchange';
export const SNCF_TRAFFIC_URL='https://www.ter.sncf.com/hauts-de-france/se-deplacer/info-trafic';
const ALERTS_MAX_AGE=15*60*1000;
const value=(xml,name)=>xml.match(new RegExp('<'+name+'(?: [^>]*)?>([\\s\\S]*?)</'+name+'>'))?.[1]?.trim()??null;
const values=(xml,name)=>[...xml.matchAll(new RegExp('<'+name+'(?: [^>]*)?>([^<]*)</'+name+'>','g'))].map(m=>m[1].trim()).filter(Boolean);
const entities={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '};
export const cleanText=s=>String(s??'').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1')
 .replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi,(m,d,h,n)=>d?String.fromCodePoint(+d):h?String.fromCodePoint(parseInt(h,16)):entities[n.toLowerCase()]??m)
 .replace(/<br\s*\/?>/gi,'\n').replace(/<[^>]*>/g,' ').replace(/[ \t]+/g,' ').replace(/\s*\n\s*/g,'\n').trim();
export function parseSituation(xml){
 const id=value(xml,'SituationNumber');if(!id)return null;
 const periods=[...xml.matchAll(/<ValidityPeriod>([\s\S]*?)<\/ValidityPeriod>/g)].map(m=>({start:value(m[1],'StartTime'),end:value(m[1],'EndTime')}));
 const affects=value(xml,'Affects')||'';
 return {id,summary:cleanText(value(xml,'Summary')),description:cleanText(value(xml,'Description')),
  severity:value(xml,'Severity'),reason:cleanText(value(xml,'ReasonName')||value(xml,'MiscellaneousReason')||value(xml,'EquipmentReason')||value(xml,'PersonnelReason')||value(xml,'EnvironmentReason')||''),
  updated:value(xml,'VersionedAtTime')||value(xml,'CreationTime'),periods,
  stops:[...new Set(values(affects,'StopPointRef').concat(values(affects,'StopPlaceRef')).map(s=>s.match(/\d{8}/)?.[0]).filter(Boolean))],
  journeys:[...new Set(values(affects,'DatedVehicleJourneyRef').concat(values(affects,'VehicleJourneyRef'),values(affects,'TrainNumberRef')).map(s=>s.match(/\d{4,6}/)?.[0]).filter(Boolean))],
  text:xml};
}
// Garde les messages qui concernent nos trains ou la gare d’Armentières ; Lille-Flandres seulement
// pour un message de gare (sans train précis), pour éviter les perturbations TGV sans rapport.
export function relevant(situation,{numbers=new Set(),refs=new Set()}={}){
 if(refs.has(situation.id))return true;
 if(situation.journeys.some(n=>numbers.has(n)))return true;
 if(situation.stops.includes(ARMENTIERES)||/Armenti[eè]res/i.test(situation.summary+' '+situation.description))return true;
 return situation.stops.includes(LILLE)&&!situation.journeys.length;
}
export function activeOn(situation,day,now=Date.now()){
 const start=Date.parse(day+'T00:00:00+01:00')-3600000,end=start+26*3600000;
 if(!situation.periods.length)return true;
 return situation.periods.some(p=>{const s=Date.parse(p.start),e=p.end?Date.parse(p.end):Infinity;return (!Number.isFinite(s)||s<end)&&e>start&&e>now});
}
export async function readAlerts(response,now=Date.now()){
 if(!response.ok||!response.body)throw Error('Messages SNCF indisponibles');
 const reader=response.body.getReader(),decoder=new TextDecoder(),endTag='</PtSituationElement>';
 let buffer='',stamp=null;const situations=[];
 try{
  while(true){
   const {done,value:chunk}=await reader.read();if(done)break;
   buffer+=decoder.decode(chunk,{stream:true});
   if(!stamp)stamp=value(buffer,'ResponseTimestamp');
   let end;
   while((end=buffer.indexOf(endTag))>=0){
    const start=buffer.indexOf('<PtSituationElement');
    if(start>=0&&start<end){const s=parseSituation(buffer.slice(start,end));if(s&&(s.stops.length||s.journeys.length||/Armenti[eè]res|Lille/i.test(s.summary+s.description))){delete s.text;situations.push(s)}}
    buffer=buffer.slice(end+endTag.length);
   }
   if(buffer.length>2000000)throw Error('Format des messages SNCF inattendu');
  }
  if(!stamp||!Number.isFinite(Date.parse(stamp))||Math.abs(now-Date.parse(stamp))>ALERTS_MAX_AGE)throw Error('Messages SNCF périmés');
  return {stamp,situations};
 }catch(error){await reader.cancel().catch(()=>{});throw error}finally{reader.releaseLock()}
}
let cached,pending;
export async function fetchAlerts({fetcher=fetch}={}){
 if(cached&&Date.now()-cached.fetched<110000)return cached;
 if(pending)return pending;
 const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),30000);
 pending=fetcher(ALERTS_URL,{signal:abort.signal,cache:'no-store',credentials:'omit'}).then(readAlerts).then(r=>cached={...r,fetched:Date.now()}).finally(()=>{clearTimeout(timer);pending=null});
 return pending;
}
export function alertsFor(alerts,trains,day,now=Date.now()){
 if(!alerts)return [];
 const numbers=new Set(trains.map(t=>String(t.number))),refs=new Set(trains.flatMap(t=>t.situations||[]));
 const severity={verySevere:0,severe:1,normal:2,slight:3,noImpact:4};
 return alerts.situations.filter(s=>relevant(s,{numbers,refs})&&activeOn(s,day,now))
  .map(s=>({...s,trains:trains.filter(t=>(t.situations||[]).includes(s.id)||s.journeys.includes(String(t.number))).map(t=>t.number)}))
  .sort((a,b)=>(severity[a.severity]??2)-(severity[b.severity]??2)||String(b.updated).localeCompare(String(a.updated)));
}
