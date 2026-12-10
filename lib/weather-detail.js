import {detailedObservationSource, observationResponse, parseDetailedObservations} from './observations.js';

const forecastPlaces = {
  headquarters:'5111065000', 'yanggu-sports':'5180025000', 'inje-stadium':'5181025000',
  'dogye-housing':'5123025000', 'hongcheon-housing':'5172038000', 'wonju-hospital':'5113053000',
  semiconductor:'5113051500', 'gangneung-olympic':'5115057200', 'gangneung-hospital':'5115052000',
  seokhwa:'5173037000', 'samcheok-hydrogen':'5123031000', 'taebaek-antiaging':'5119058500',
  wildflower:'5177025300', 'forest-bio':'5111040000', 'daegwallyeong-wind':'5176038000',
  'pyeongchang-olympic':'5176038000', 'pyeongchang-greenbio':'5176033000',
};
const forecastEndpoint = 'https://www.weather.go.kr/w/wnuri-fct2021/main/digital-forecast.do';

function kstParts(timestamp) {
  const [date,time] = new Date(timestamp+9*3600000).toISOString().split('T');
  return {date,time:time.slice(0,5)};
}

function amountText(value,unit,withoutPrecipitation) {
  const text = String(value ?? '').trim();
  if (!text || text === '-') return withoutPrecipitation ? '0 '+unit : null;
  if (/^\d+(?:\.\d+)?$/.test(text)) return text+' '+unit;
  if (/^~\s*\d+(?:\.\d+)?$/.test(text)) return text.replace(/^~\s*/,'')+' '+unit+' 미만';
  if (/^\d+(?:\.\d+)?\s*~\s*\d+(?:\.\d+)?$/.test(text)) return text.replace(/\s+/g,'')+' '+unit;
  if (/^[\d.]+\s*(?:mm|cm)\s*(?:미만|이상|내외)?$/.test(text)) return text;
  return null;
}

export function parseHourlyForecast(page,now=Date.now()) {
  const data = page.match(/\bconst rawDailyItems\s*=\s*(\[[^\r\n]*\]);/)?.[1];
  if (!data) throw new Error('KMA forecast data not found');
  const rows = JSON.parse(data).flatMap((day) => (day.items || []).flatMap((item) => {
    if (!['V','S'].includes(item.type)) return [];
    const time = String(item.time).match(/^(\d{1,2})시$/);
    if (!time || !/^\d{4}-\d{2}-\d{2}$/.test(day.date)) return [];
    const hour = Number(time[1]);
    if (hour > 24) return [];
    const timestamp = Date.parse(day.date+'T00:00:00+09:00')+hour*3600000;
    if (!Number.isFinite(timestamp) || timestamp <= now || timestamp > now+12*3600000) return [];
    const pty = item.pty === null ? null : Number(item.pty);
    return [{
      timestamp, date:new Date(timestamp).toISOString(), label:String(item.weatherText || '').slice(0,36),
      rain:amountText(item.pcp,'mm',pty === 0),
      snow:item.type === 'V' ? null : amountText(item.sno,'cm',[0,1,4,5].includes(pty)),
    }];
  })).sort((a,b) => a.timestamp-b.timestamp);
  return [...new Map(rows.map((row) => [row.timestamp,row])).values()].map(({timestamp,...row}) => row);
}

export function rollingRain(current,earlier,stationId) {
  const recent = current.readings[stationId]?.rain12;
  const older = earlier.readings[stationId]?.rain12;
  if (Date.parse(current.observedAt)-Date.parse(earlier.observedAt) !== 12*3600000 ||
      !Number.isFinite(recent) || !Number.isFinite(older) || recent < 0 || older < 0) return null;
  return Math.round((recent+older)*10)/10;
}

function weatherDetailFetch(url,format) {
  return fetch(url,{signal:AbortSignal.timeout(8500)}).then((response) => {
    if (!response.ok) throw new Error('KMA request failed');
    return format === 'json' ? response.json() : response.text();
  });
}

const weatherDetailCache = new Map();

export async function weatherDetailResponse(url) {
  const station = url.searchParams.get('station');
  const site = url.searchParams.get('site');
  if (!/^\d{2,4}$/.test(station ?? '') || !Object.hasOwn(forecastPlaces,site)) {
    return Response.json({error:'현장 또는 관측소 정보를 확인하세요.'},{status:400});
  }
  const current = await (await observationResponse()).json();
  const key = station+':'+site;
  const cached = weatherDetailCache.get(key);
  if (cached?.expires > Date.now() && cached.stamp === current.observedAt) {
    return Response.json(await cached.data,{headers:{'Cache-Control':'private, max-age=60'}});
  }

  const forecast = new URL(forecastEndpoint);
  forecast.search = new URLSearchParams({code:forecastPlaces[site],unit:'m/s',hr1:'Y'});
  const reading = current.readings?.[station] ?? null;
  let historical = Promise.resolve(null);
  if (Number.isFinite(reading?.rain12)) {
    const earlier = new URL(detailedObservationSource);
    const {date,time} = kstParts(Date.parse(current.observedAt)-12*3600000);
    earlier.searchParams.set('tm',date.replaceAll('-','.')+' '+time);
    earlier.searchParams.set('stnId',station);
    historical = weatherDetailFetch(earlier,'json').then(parseDetailedObservations).then((previous) => rollingRain(current,previous,station));
  }
  const forecastData = weatherDetailFetch(forecast,'text').then((page) => {
    if (page.match(/\bconst dongCode\s*=\s*"(\d+)"/)?.[1] !== forecastPlaces[site]) throw new Error('Forecast area mismatch');
    return parseHourlyForecast(page);
  });
  const data = Promise.allSettled([historical,forecastData])
    .then(([history,hours]) => ({
      observedAt:current.observedAt ?? null,reading,
      rain24:history.status === 'fulfilled' ? history.value : null,
      hourly:hours.status === 'fulfilled' ? hours.value : null,
    }));
  for (const [id,value] of weatherDetailCache) {
    if (value.expires <= Date.now()) weatherDetailCache.delete(id);
  }
  weatherDetailCache.set(key,{expires:Date.now()+120000,stamp:current.observedAt,data});
  return Response.json(await data,{headers:{'Cache-Control':'private, max-age=60'}});
}
