export const LIVE_URL = 'https://proxy.transport.data.gouv.fr/resource/sncf-siri-lite-estimated-timetable';
export const ARMENTIERES = '87286146', LILLE = '87286005';
const STOPS = /87286146|87286005/;
const value = (xml, name) => xml.match(new RegExp('<'+name+'(?: [^>]*)?>([^<]*)</'+name+'>'))?.[1]?.trim() ?? null;
const values = (xml, name) => [...xml.matchAll(new RegExp('<'+name+'(?: [^>]*)?>([^<]*)</'+name+'>','g'))].map(m => m[1].trim()).filter(Boolean);
export function parseJourney(xml) {
  if (!xml.includes(ARMENTIERES) || !xml.includes(LILLE)) return null;
  const number = value(xml, 'TrainNumberRef') || value(xml, 'VehicleJourneyName');
  if (!number) return null;
  const header = xml.split(/<(?:RecordedCalls|EstimatedCalls)>/)[0];
  const calls = [...xml.matchAll(/<(?:EstimatedCall|RecordedCall)>([\s\S]*?)<\/(?:EstimatedCall|RecordedCall)>/g)].map(m => m[1]);
  return {number, date: value(xml,'DataFrameRef'), cancelled:value(header,'Cancellation')==='true',
    extra:value(header,'ExtraJourney')==='true',
    destination:value(header,'DestinationName'),
    situations:[...new Set([...values(xml,'SituationSimpleRef'),...values(xml,'SituationNumber')])],
    calls: calls.filter(c => STOPS.test(value(c,'StopPointRef') || '')).map(c => ({
      station:value(c,'StopPointRef').match(STOPS)[0],
      aimed:value(c,'AimedDepartureTime'), expected:value(c,'ExpectedDepartureTime') || value(c,'ActualDepartureTime'),
      aimedArrival:value(c,'AimedArrivalTime'), arrival:value(c,'ExpectedArrivalTime') || value(c,'ActualArrivalTime'),
      platform:value(c,'DeparturePlatformName') || value(c,'ArrivalPlatformName'),
      departureStatus:value(c,'DepartureStatus'), arrivalStatus:value(c,'ArrivalStatus'),
      cancelled:value(c,'Cancellation')==='true'||value(c,'DepartureStatus')==='cancelled'||value(c,'ArrivalStatus')==='cancelled',
      extra:value(c,'ExtraCall')==='true',
      inaccurate:value(c,'PredictionInaccurate')==='true',
    }))};
}
export async function readLive(response, now=Date.now()) {
  if (!response.ok || !response.body) throw Error('Flux SNCF indisponible');
  const reader=response.body.getReader(), decoder=new TextDecoder();
  const endTag='</EstimatedVehicleJourney>';
  let buffer='',stamp=null; const journeys=[];
  try {
    while(true) {
      const {done,value:chunk}=await reader.read(); if(done) break;
      buffer+=decoder.decode(chunk,{stream:true});
      if(!stamp) stamp=value(buffer,'ResponseTimestamp');
      let end;
      while((end=buffer.indexOf(endTag))>=0) {
        const start=buffer.indexOf('<EstimatedVehicleJourney>');
        if(start>=0) {const journey=parseJourney(buffer.slice(start,end));if(journey) journeys.push(journey);}
        buffer=buffer.slice(end+endTag.length);
      }
      if(buffer.length>2000000) throw Error('Format du flux SNCF inattendu');
    }
    if(!stamp||!Number.isFinite(Date.parse(stamp))||Math.abs(now-Date.parse(stamp))>600000) throw Error('Flux SNCF périmé');
    return {stamp,journeys};
  } catch(error) {await reader.cancel().catch(()=>{});throw error;} finally {reader.releaseLock();}
}
let cached;
export async function fetchLive(signal) {
  if(cached && Date.now()-cached.fetched<90000) return cached;
  const abort=new AbortController();
  const cancel=()=>abort.abort(signal?.reason);
  if(signal?.aborted) cancel(); else signal?.addEventListener('abort',cancel,{once:true});
  const timeout=setTimeout(()=>abort.abort(),35000);
  try {
    const response=await fetch(LIVE_URL,{signal:abort.signal,cache:'no-store',credentials:'omit'});
    const live=await readLive(response);
    cached={...live,fetched:Date.now()};return cached;
  } finally {clearTimeout(timeout);signal?.removeEventListener('abort',cancel);}
}
const minutesBetween=(later,earlier)=>Math.round((Date.parse(later)-Date.parse(earlier))/60000);
const parisHHMM=iso=>new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(iso));
const sameMinute=(aimed,departure)=>!!aimed&&aimed.slice(11,16)===String(Number(departure.slice(0,2))%24).padStart(2,'0')+departure.slice(2);
// Applique le flux SNCF aux trains prévus : retard départ/arrivée, suppression totale ou partielle,
// voie, train ajouté et références des messages de perturbation SNCF.
export function applyLive(trains, date, live) {
  const result=trains.map(train=>{
    const out={...train};
    if(!live) return out;
    const station=train.direction==='morning'?ARMENTIERES:LILLE;
    const journey=live.journeys.find(j=>j.number===train.number&&j.date===(train.serviceDate||date)&&j.calls.some(c=>c.station===station&&sameMinute(c.aimed,train.departure)));
    if(!journey) return out;
    const dep=journey.calls.find(c=>c.station===station), arr=journey.calls.find(c=>c.station!==station);
    out.live=true;
    out.cancelled=journey.cancelled||dep.cancelled;
    // Le train circule mais ne dessert plus la gare d’arrivée (terminus anticipé, arrêt supprimé).
    out.partial=!out.cancelled&&!!arr?.cancelled;
    if(out.partial)out.cancelled=true;
    out.platform=dep.platform;
    if(journey.situations?.length)out.situations=journey.situations;
    if(dep.departureStatus)out.status=dep.departureStatus;
    if(!out.cancelled&&dep.departureStatus==='departed')out.departed=true;
    out.realtime=!!dep.expected&&!dep.inaccurate&&Number.isFinite(Date.parse(dep.expected));
    if(out.realtime){out.expectedDeparture=dep.expected;out.delay=minutesBetween(dep.expected,dep.aimed);}
    if(arr?.arrival&&!arr.inaccurate&&Number.isFinite(Date.parse(arr.arrival))){
      out.expectedArrival=arr.arrival;
      if(arr.aimedArrival)out.arrivalDelay=minutesBetween(arr.arrival,arr.aimedArrival);
    }
    if(dep.inaccurate||arr?.inaccurate)out.uncertain=true;
    return out;
  });
  return live?[...result,...extraTrains(live,date,trains)]:result;
}
// Trains ajoutés par la SNCF (absents du fichier horaires) desservant Armentières puis Lille ou l’inverse.
export function extraTrains(live,date,known=[]){
  const out=[];
  for(const journey of live?.journeys||[]){
    if(!journey.extra||(journey.date&&journey.date!==date))continue;
    const [first,second]=journey.calls;if(!first||!second||first.station===second.station)continue;
    const departure=first.expected||first.aimed,arrival=second.arrival||second.aimedArrival;
    if(!Number.isFinite(Date.parse(departure))||!Number.isFinite(Date.parse(arrival)))continue;
    const direction=first.station===ARMENTIERES?'morning':'evening';
    const aimed=first.aimed||departure,scheduled=parisHHMM(aimed);
    if(known.some(t=>t.number===journey.number&&t.direction===direction))continue;
    out.push({number:journey.number,direction,departure:scheduled,arrival:parisHHMM(second.aimedArrival||arrival),serviceDate:date,
      added:true,live:true,realtime:!first.inaccurate,expectedDeparture:departure,expectedArrival:arrival,delay:minutesBetween(departure,aimed),
      platform:first.platform,cancelled:journey.cancelled||first.cancelled||second.cancelled,situations:journey.situations});
  }
  return out;
}
