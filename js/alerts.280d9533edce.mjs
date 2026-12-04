// Messages de perturbation SNCF (SIRI Lite Situation Exchange, transport.data.gouv.fr) :
// travaux, trains supprimés, modifications d’horaires, incidents en gare.
import {ARMENTIERES,LILLE} from './realtime.280d9533edce.mjs';
export const ALERTS_URL='https://proxy.transport.data.gouv.fr/resource/sncf-siri-lite-situation-exchange';
export const SNCF_TRAFFIC_URL='https://www.ter.sncf.com/hauts-de-france/se-deplacer/info-trafic';
const ALERTS_MAX_AGE=15*60*1000;
const value=(xml,name)=>xml.match(new RegExp('<'+name+'(?: [^>]*)?>([\\s\\S]*?)</'+name+'>'))?.[1]?.trim()??null;
const values=(xml,name)=>[...xml.matchAll(new RegExp('<'+name+'(?: [^>]*)?>([^<]*)</'+name+'>','g'))].map(m=>m[1].trim()).filter(Boolean);
const entities={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '};
export const cleanText=s=>String(s??'').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1')
 .replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi,(m,d,h,n)=>d?String.fromCodePoint(+d):h?String.fromCodePoint(parseInt(h,16)):entities[n.toLowerCase()]??m)
 .replace(/<br\s*\/?>/gi,'\n').replace(/<[^>]*>/g,' ').replace(/[ \t]+/g,' ').replace(/\s*\n\s*/g,'\n').trim();
// Les messages SNCF peuvent être fournis en plusieurs langues (xml:lang="FR", "EN"…) :
// on garde la version française, sinon une version sans langue précisée, jamais une autre langue.
export function localized(xml,name){
 const all=[...xml.matchAll(new RegExp('<'+name+'((?:\\s[^>]*)?)>([\\s\\S]*?)</'+name+'>','g'))]
  .map(m=>({lang:(m[1].match(/xml:lang\s*=\s*["']([^"']+)["']/i)?.[1]||'').toLowerCase(),text:m[2].trim()})).filter(x=>x.text);
 return (all.find(x=>x.lang.startsWith('fr'))||all.find(x=>!x.lang))?.text??null;
}
// Causes normalisées SIRI (codes anglais) traduites en français.
const REASONS={accident:'Accident',collision:'Collision',derailment:'Déraillement',fire:'Incendie',vandalism:'Acte de malveillance',sabotage:'Acte de malveillance',
 trespass:'Personnes sur les voies',personUnderTrain:'Accident de personne',personHitByTrain:'Accident de personne',personIllOnVehicle:'Malaise d’un voyageur',illVehicleOccupants:'Malaise d’un voyageur',
 animalOnTheLine:'Animal sur la voie',obstruction:'Obstacle sur la voie',routeBlockage:'Voie obstruée',securityAlert:'Alerte de sécurité',bombAlert:'Alerte de sécurité',suspectPackage:'Colis suspect',unattendedBag:'Bagage abandonné',
 policeActivity:'Intervention des forces de l’ordre',policeOrder:'Intervention des forces de l’ordre',emergencyServicesCall:'Intervention des secours',emergencyServices:'Intervention des secours',
 congestion:'Affluence',overcrowded:'Affluence exceptionnelle',specialEvent:'Événement exceptionnel',previousDisturbances:'Suite à une perturbation précédente',
 signalProblem:'Problème de signalisation',signalFailure:'Panne de signalisation',technicalProblem:'Problème technique',breakDown:'Panne',engineFailure:'Panne de matériel',vehicleFailure:'Panne de matériel',
 powerProblem:'Problème d’alimentation électrique',overheadLineFailure:'Panne de caténaire',overheadPowerLineFailure:'Panne de caténaire',levelCrossingFailure:'Incident de passage à niveau',levelCrossingIncident:'Incident de passage à niveau',
 trackCircuit:'Problème d’équipement de voie',pointsProblem:'Problème d’aiguillage',pointsFailure:'Panne d’aiguillage',trafficManagementSystemFailure:'Panne du système de gestion du trafic',
 constructionWork:'Travaux',repairWork:'Travaux de réparation',maintenanceWork:'Travaux de maintenance',emergencyEngineeringWork:'Travaux d’urgence',lateFinishToEngineeringWork:'Fin tardive de travaux',roadworks:'Travaux',
 staffSickness:'Absence de personnel',staffAbsence:'Absence de personnel',staffShortage:'Manque de personnel',staffInWrongPlace:'Personnel indisponible',industrialAction:'Mouvement social',strike:'Grève',workToRule:'Mouvement social',unofficialIndustrialAction:'Mouvement social',
 fog:'Brouillard',snowfall:'Neige',heavySnowFall:'Fortes chutes de neige',ice:'Verglas',frozen:'Gel',flooding:'Inondation',highWinds:'Vents violents',stormDamage:'Dégâts dus aux intempéries',storm:'Tempête',
 fallenTreeOnTheLine:'Chute d’arbre sur la voie',landslide:'Glissement de terrain',leavesOnTheLine:'Feuilles sur la voie',lightningStrike:'Foudre',heatwave:'Fortes chaleurs',hot:'Fortes chaleurs',
 undefinedProblem:'Cause non précisée',unknown:'Cause non précisée',miscellaneous:'Perturbation',undefinedAlarm:'Cause non précisée'};
export function reasonText(code){
 const raw=cleanText(code);if(!raw)return '';
 if(REASONS[raw])return REASONS[raw];
 // Code anglais inconnu (camelCase, sans espace ni accent) : libellé générique plutôt qu’un mot anglais.
 return /^[a-z]+(?:[A-Z][a-z0-9]*)+$|^[a-z]+$/.test(raw)?'Perturbation':raw;
}
export function parseSituation(xml){
 const id=value(xml,'SituationNumber');if(!id)return null;
 const periods=[...xml.matchAll(/<ValidityPeriod>([\s\S]*?)<\/ValidityPeriod>/g)].map(m=>({start:value(m[1],'StartTime'),end:value(m[1],'EndTime')}));
 const affects=value(xml,'Affects')||'';
 return {id,summary:cleanText(localized(xml,'Summary')),description:cleanText(localized(xml,'Description')),
  severity:value(xml,'Severity'),reason:cleanText(localized(xml,'ReasonName'))||reasonText(value(xml,'MiscellaneousReason')||value(xml,'EquipmentReason')||value(xml,'PersonnelReason')||value(xml,'EnvironmentReason')||value(xml,'UndefinedReason')||''),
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
