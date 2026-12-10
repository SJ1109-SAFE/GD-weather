export const observationSource = 'https://www.weather.go.kr/w/weather/land/aws-obs.do?sidoCode=5100000000';
export const detailedObservationSource = 'https://www.weather.go.kr/w/observation/land/aws-obs-data.do?db=MIN&sidoCode=5100000000&stnId=0&sort=awsStnId%2Fasc&config=full';

function textContent(html) {
  return html.replace(/<[^>]*>/g, '').replace(/&nbsp;|&#160;/g, ' ').trim();
}

function numeric(value) {
  return value != null && /^-?\d+(?:\.\d+)?$/.test(value) ? Number(value) : null;
}

export function parseDetailedObservations(payload) {
  const stamp = String(payload.dataTm).match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})$/);
  if (!stamp || payload.sidoCode !== '5100000000' || !Array.isArray(payload.items)) throw new Error('Unexpected KMA observations');
  const [,year,month,day,hour,minute] = stamp;
  const observedAt = new Date(`${year}-${month}-${day}T${hour}:${minute}:00+09:00`).toISOString();
  const readings = {};
  for (const station of payload.items) {
    const id = String(station.awsStnId);
    if (!/^\d{2,4}$/.test(id)) continue;
    readings[id] = {
      rain:numeric(station.awsPcpDay), rainHour:numeric(station.awsPcpHr1), rain12:numeric(station.awsPcpHr12),
      temperature:numeric(station.awsTmp), feelsLike:numeric(station.awsChillTmp), humidity:numeric(station.awsReh),
      wind:numeric(station.awsWs10), wet:station.awsPty === 'O' ? true : station.awsPty === 'X' ? false : null,
    };
  }
  if (!Object.keys(readings).length) throw new Error('No Gangwon station readings');
  return {observedAt,readings};
}

export function parseObservations(rawPage) {
  const page = rawPage.replace(/<!--[\s\S]*?-->/g, '');
  const stampText = page.match(/<small\b[^>]*\bid="aws-data-tm"[^>]*>([^<]+)<\/small>/)?.[1];
  const stamp = stampText?.match(/(\d{4})\.(\d{2})\.(\d{2})\s+(\d{2}):(\d{2})/);
  if (!stamp || !page.includes('10분풍속') || !page.includes('일강수')) {
    throw new Error('Unexpected KMA observation table');
  }
  const [,year,month,day,hour,minute] = stamp;
  const observedAt = new Date(`${year}-${month}-${day}T${hour}:${minute}:00+09:00`).toISOString();

  const readings = {};
  for (const [,row] of page.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)) {
    const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map((match) => textContent(match[1]));
    if (cells.length !== 10 || !/^\d{2,4}$/.test(cells[0]) || !cells[9].includes('강원특별자치도')) continue;
    readings[cells[0]] = {
      rain: numeric(cells[3]),
      temperature: numeric(cells[4]),
      feelsLike: numeric(cells[5]),
      wind: numeric(cells[7]),
      humidity: numeric(cells[8]),
    };
  }
  if (!Object.keys(readings).length) throw new Error('No Gangwon station readings');
  return {observedAt,readings};
}

let memoryCache;
let pending;
export async function observationResponse() {
  if (memoryCache?.expires > Date.now()) return json(memoryCache.data,memoryCache.status, memoryCache.status === 200 ? 60 : 0);
  if (!pending) {
    const request = (source) => fetch(source,{signal:AbortSignal.timeout(7000)}).then((response) => {
      if (!response.ok) throw new Error('KMA request failed');
      return response;
    });
    pending = request(detailedObservationSource)
      .then((response) => response.json()).then(parseDetailedObservations)
      .catch(() => request(observationSource).then((response) => response.text()).then(parseObservations))
      .then((data) => {
        memoryCache = {data,status:200,expires:Date.now()+120000};
        return {data,status:200,seconds:60};
      })
      .catch(() => {
        // Reuse the latest observation during a temporary upstream outage.
        const previous = memoryCache?.status === 200 ? memoryCache.data : null;
        const data = previous ?? {error:'관측 자료를 가져올 수 없습니다.'};
        const status = previous ? 200 : 503;
        memoryCache = {data,status,expires:Date.now()+30000};
        return {data,status,seconds:previous ? 30 : 0};
      })
      .finally(() => { pending = null; });
  }
  const {data,status,seconds} = await pending;
  return json(data,status,seconds);
}

function json(data,status,seconds) {
  return Response.json(data,{status,headers:{'Cache-Control':seconds ? `private, max-age=${seconds}` : 'no-store'}});
}
