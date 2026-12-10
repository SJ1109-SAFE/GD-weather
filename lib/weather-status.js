const warningSource = 'https://www.weather.go.kr/w/wnuri-fct2021/weather/warning.do';
const cityWeatherSource = 'https://www.weather.go.kr/w/weather/land/city-obs.do';
const districtCodes = {
  춘천:'51110', 원주:'51130', 강릉:'51150', 동해:'51170', 태백:'51190', 속초:'51210',
  삼척:'51230', 홍천:'51720', 횡성:'51730', 영월:'51750', 정선:'51770', 철원:'51780',
  화천:'51790', 양구:'51800', 인제:'51810', 고성:'51820', 양양:'51830', 평창:'51760',
};
const mountainDistricts = {
  강원북부산지:['양구','인제','고성','속초','양양'],
  강원중부산지:['홍천','강릉','평창'],
  강원남부산지:['정선','동해','삼척'],
};
const cityObservationDistricts = {
  90:'51210', 95:'51780', 100:'51760', 101:'51110', 105:'51150', 106:'51170',
  114:'51130', 121:'51750', 211:'51810', 212:'51720', 216:'51190', 217:'51770',
};

function plainWeatherText(html) {
  return html.replace(/<[^>]*>/g,'').replace(/&nbsp;|&#160;/g,' ').replace(/\s+/g,' ').trim();
}

function areaItems(area) {
  return area.match(/[^,()]+\([^)]*\)|[^,()]+/g)?.map((part) => part.trim()).filter(Boolean) || [];
}

function warningAreas(area) {
  const matches = new Map();
  let uncertain = false;
  const add = (names,partial) => {
    for (const name of names) {
      const code = districtCodes[name];
      if (code) matches.set(code, matches.get(code) === false ? false : partial);
    }
  };
  for (const part of areaItems(area)) {
    const province = part.match(/^(강원도|강원특별자치도|강원)\s*(?:\(([^)]*)\))?$/);
    const inProvince = Boolean(province?.[2]);
    if (province && !inProvince) {
      add(Object.keys(districtCodes),false);
      continue;
    }
    const terms = inProvince ? province[2].split(',') : [part];
    for (const term of terms) {
      const value = term.replace(/\s+/g,'');
      if (/바다|해상|연안/.test(value)) continue;
      if (mountainDistricts[value]) {
        add(mountainDistricts[value],true);
        continue;
      }
      if (value === '강원산지') {
        add(Object.values(mountainDistricts).flat(),true);
        continue;
      }
      const match = value.match(/^(?:강원도|강원특별자치도)?([가-힣]+?)(시|군)?(평지|산지)?$/);
      if (match && districtCodes[match[1]] && (match[1] !== '고성' || inProvince || /강원/.test(value) || match[3])) {
        add([match[1]],Boolean(match[3]));
      } else if (inProvince || value.startsWith('강원') || value === '고성' || value === '고성군') {
        uncertain = true;
      }
    }
  }
  return {districts:[...matches].map(([code,partial]) => ({code,partial})),uncertain};
}

export function parseWarnings(rawPage, now = Date.now()) {
  const page = rawPage.replace(/<!--[\s\S]*?-->/g,'');
  const table = page.match(/<table\b[^>]*\bid="current-warnings"[^>]*>([\s\S]*?)<\/table>/)?.[1];
  if (!table || !table.includes('해당지역') || !table.includes('발효시각')) throw new Error('Warning table unavailable');
  const records = [];
  let count = 0;
  for (const [,row] of table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)) {
    const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map((match) => plainWeatherText(match[1]));
    if (cells.length < 6 || !/^(주의보|경보)$/.test(cells[1])) continue;
    count++;
    if (/풍랑|해일/.test(cells[0])) continue;
    const {districts,uncertain} = warningAreas(cells[2]);
    if (!districts.length && !uncertain) continue;
    const dateTime = cells[4].match(/^(\d{4})[-.](\d{1,2})[-.](\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    const effectiveAt = dateTime ? Date.parse(
      dateTime.slice(1,4).map((part) => part.padStart(2,'0')).join('-') + 'T' +
      dateTime.slice(4).map((part) => (part ?? '00').padStart(2,'0')).join(':') + '+09:00'
    ) : NaN;
    const active = Number.isFinite(effectiveAt) && effectiveAt <= now;
    records.push({name:cells[0]+cells[1],area:cells[2],districts,uncertain,active,scheduled:Number.isFinite(effectiveAt)&&effectiveAt>now});
  }
  if (!count && !/(?:특보|자료)[^<]{0,45}(?:없습니다|없음)/.test(plainWeatherText(table))) throw new Error('Unrecognized warning table');
  return records;
}

export function parseCityWeather(page) {
  const stamp = page.match(/\bid="select-tm"[^>]*\bvalue="(\d{4})\.(\d{1,2})\.(\d{1,2})\.(\d{2}):(\d{2})"/);
  if (!stamp) throw new Error('City observation time unavailable');
  const [,year,month,day,hour,minute] = stamp;
  const observedAt = new Date(`${year}-${month.padStart(2,'0')}-${day.padStart(2,'0')}T${hour}:${minute}:00+09:00`).toISOString();
  const cityConditions = {};
  const snowObservations = {};
  const hasSnowColumn = /<th\b[^>]*>[\s\S]*?적설\s*(?:<[^>]*>\s*)*cm/i.test(page);
  for (const [,row] of page.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)) {
    const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)];
    const id = cells[0]?.[1].match(/(?:&amp;|&)stn=(\d+)"/)?.[1];
    if (!id || !cells[1]) continue;
    const station = plainWeatherText(cells[0][1]);
    if (hasSnowColumn && cells.length === 14) {
      // The full station table lists daily precipitation, then total snow depth.
      const depth = plainWeatherText(cells[9][1]);
      if (/^\d+(?:\.\d+)?$/.test(depth)) snowObservations[id] = {cm:Number(depth),station,observedAt};
    }
    const code = cityObservationDistricts[id];
    if (!code) continue;
    const title = plainWeatherText(cells[1][1]);
    if (!title) continue;
    const mixed = /진눈깨비|(?:비|눈)\s*(?:[/·,]|와|과|또는)\s*(?:비|눈)|눈비|비눈/.test(title);
    const ended = /이전|종료|그쳤|끝/.test(title);
    const kind = ended ? 'unknown' : mixed ? 'mix'
      : /눈|강설|싸락설/.test(title) ? 'snow'
      : /비|소나기/.test(title) ? 'rain'
      : /흐림|구름/.test(title) ? 'cloud'
      : /맑음/.test(title) ? 'clear' : 'unknown';
    const thunder = /뇌우|천둥|번개/.test(title) && !ended;
    const heavyRain = kind === 'rain' && /강한\s*(?:비|소나기)|폭우|호우/.test(title);
    cityConditions[code] = {kind,title,station,observedAt,id,thunder,heavyRain};
  }
  return {cityConditions,snowObservations,snowObservedAt:observedAt};
}

let statusCache;
let statusPending;
export async function weatherStatusResponse() {
  if (statusCache?.expires>Date.now()) return statusJSON(statusCache.data);
  if (!statusPending) {
    const get = (url) => fetch(url,{signal:AbortSignal.timeout(10000)}).then((response) => {
      if (!response.ok) throw new Error('KMA request failed');
      return response.text();
    });
    statusPending = Promise.allSettled([get(warningSource).then((page) => parseWarnings(page)),get(cityWeatherSource).then(parseCityWeather)])
      .then(([warning,city]) => {
        const data = {
          warnings:warning.status === 'fulfilled' ? warning.value : null,
          ...(city.status === 'fulfilled' ? city.value : {cityConditions:{},snowObservations:{}}),
          checkedAt:new Date().toISOString(),
        };
        statusCache = {data,expires:Date.now()+(data.warnings === null ? 60000 : 180000)};
        return data;
      })
      .finally(() => { statusPending = null; });
  }
  return statusJSON(await statusPending);
}
function statusJSON(data) {
  return Response.json(data,{headers:{'Cache-Control':'private, max-age=60'}});
}

let snowChangeCache;

export async function snowDepthChangeResponse() {
  const {snowObservations, snowObservedAt} = await (await weatherStatusResponse()).json();
  const stamp = Date.parse(snowObservedAt);
  if (!Number.isFinite(stamp) || !Object.keys(snowObservations).length) {
    return Response.json({observedAt:null,changes:{}});
  }
  if (snowChangeCache?.stamp !== stamp || snowChangeCache.expires <= Date.now()) {
    const hour = 3600000;
    const koreanDay = new Date(stamp + 9 * hour).toISOString().slice(0,10);
    const midnight = Date.parse(koreanDay + 'T00:00:00+09:00');
    const baselines = [stamp - hour, midnight, stamp - 24 * hour];
    const history = new Map(baselines.map((time) => [time,null]));
    for (const time of history.keys()) {
      if (time === stamp) {
        history.set(time,Promise.resolve(snowObservations));
        continue;
      }
      const localTime = new Date(time + 9 * hour).toISOString().slice(0,16).replaceAll('-','.').replace('T','.');
      const url = new URL(cityWeatherSource);
      url.search = new URLSearchParams({tm:localTime,type:'t99',reg:'105',auto_man:'m',mode:'0'});
      history.set(time,fetch(url,{signal:AbortSignal.timeout(9000)})
        .then((response) => {
          if (!response.ok) throw new Error('Snow depth history unavailable');
          return response.text();
        })
        .then(parseCityWeather)
        .then((result) => Date.parse(result.snowObservedAt) === time ? result.snowObservations : {})
        .catch(() => ({})));
    }
    const data = Promise.all(baselines.map((time) => history.get(time))).then((previous) => ({
      observedAt:snowObservedAt,
      changes:Object.fromEntries(Object.entries(snowObservations).map(([id,{cm}]) => [
        id,previous.map((snapshot) => {
          const baseline = snapshot[id]?.cm;
          return Number.isFinite(baseline) ? Math.round((cm-baseline)*10)/10 : null;
        }),
      ])),
    }));
    snowChangeCache = {stamp,data,expires:Date.now()+180000};
  }
  return Response.json(await snowChangeCache.data,{headers:{'Cache-Control':'private, max-age=60'}});
}
