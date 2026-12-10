'use strict';

// Existing user-entered reports retain the original site names from the demonstration.
const archivedSiteNames = {
  chuncheon:'춘천 사업소', hongcheon:'홍천 건설현장', pyeongchang:'평창 올림픽 사업소',
  gangneung:'강릉 시설 사업소', wonju:'원주 건설현장', sokcho:'속초 사업소',
};
const byId = (id) => document.getElementById(id);
const siteById = (id) => sites.find((site) => site.id === id);
const reportSiteName = (id) => siteById(id)?.name || archivedSiteNames[id] || '';
const safe = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const storageKey = 'gangwon-field-weather-reports-v1';
const observationKey = 'gangwon-field-weather-latest-observations-v1';
const cityObservationKey = 'gangwon-field-weather-latest-city-observations-v1';
const locationKey = 'gangwon-field-weather-coordinates-v1';
const timeFormat = new Intl.DateTimeFormat('ko-KR', {timeZone:'Asia/Seoul', month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const monthFormat = new Intl.DateTimeFormat('en', {timeZone:'Asia/Seoul',month:'numeric'});
const legacyReportTypes = new Map([['예방조치','상황보고'],['피해 보고','피해보고']]);
const statusClass = {'접수':'', '조치 중':'active', '조치 완료':'done'};
const headings = {overview:'상황판', reports:'안전 보고', sites:'현장 목록'};
let reports = loadReports();
let locations = loadLocations();
let selectedSite = sites.find((site) => site.precision)?.id || sites[0].id;
let activeReport = '';
let editingReport = '';
let deletingReport = '';
let editingSite = '';
let noticeTimer;
let observations = readWeatherRecord(observationKey,'observedAt','readings');
let cityObservations = readWeatherRecord(cityObservationKey,'snowObservedAt','snowObservations');
let weatherLoading = false;
let weatherStatus;
let selectedDistrict = '';
let weatherFilter = 'all';
let detailRequest;
let snowDepthChange;
const recentWeatherDetails = new Map();
const districtByCode = new Map(gangwonDistricts.map((district) => [district.code,district]));
const siteDistrictCodes = new Map(sites.map((site) => [site.id,gangwonDistricts.find((district) => site.address.includes(district.name))?.code
  || districtAt((site.precision ? site : weatherAreas[site.id]).lon,(site.precision ? site : weatherAreas[site.id]).lat)?.code]));

function seasonAt(now) {
  const month = Number(monthFormat.format(now));
  return ['winter','spring','summer','autumn'][Math.floor((month%12)/3)];
}
function renderSeason() {
  const season = seasonAt(new Date());
  document.querySelector('.hero').dataset.season = season;
}
function readWeatherRecord(key,timeField,dataField) {
  try {
    const record = JSON.parse(localStorage.getItem(key));
    return Number.isFinite(Date.parse(record?.[timeField])) && record?.[dataField] ? record : null;
  } catch {
    return null;
  }
}
function storeWeatherRecord(key,record) {
  try {
    localStorage.setItem(key,JSON.stringify(record));
  } catch {
    // The current page can still reuse its latest observation.
  }
}
function formatObservationStamp(value, maxAge = 30*60000) {
  const stamp = Date.parse(value);
  if (!Number.isFinite(stamp)) return '-';
  return `${observationTime.format(stamp)} KST${Date.now()-stamp > maxAge ? ' · 갱신 지연' : ''}`;
}
function renderObservationSummary() {
  byId('obs-summary').textContent = observations
    ? '관측 기준 '+formatObservationStamp(observations.observedAt) : '관측 기준 -';
}
function loadLocations() {
  try {
    const stored = JSON.parse(localStorage.getItem(locationKey));
    if (!stored || typeof stored !== 'object') return {};
    return Object.fromEntries(sites.flatMap(({id}) => {
      const point = stored[id];
      return point && Number.isFinite(point.lon) && Number.isFinite(point.lat) && districtAt(point.lon,point.lat) ? [[id,point]] : [];
    }));
  } catch {
    return {};
  }
}
function sitePoint(site) {
  return locations[site.id] || (site.precision ? site : null);
}
function siteStation(site) {
  return nearestWeatherStation(sitePoint(site) || weatherAreas[site.id]);
}
function districtWarnings(code) {
  return (weatherStatus?.warnings || []).flatMap((warning) => {
    const match = warning.districts.find((district) => district.code === code);
    return match ? [{...warning,partial:match.partial}] : [];
  });
}
function districtWeather(code) {
  const city = recentCityCondition(cityObservations,code);
  const district = districtByCode.get(code);
  const current = freshStationReadings();
  const wet = weatherStations.some((station) => station.address.includes(district.name) && current?.[station.id]?.wet);
  const condition = wet && !precipitationKinds.has(city?.kind) ? {kind:'wet',title:'지역 강수 관측 · 형태 미확인'} : city;
  const warnings = districtWarnings(code);
  const activeWarnings = warnings.filter((warning) => warning.active);
  const wind = activeWarnings.some((warning) => /^강풍/.test(warning.name));
  const heavyRain = activeWarnings.some((warning) => /^호우/.test(warning.name));
  return {
    kind:condition?.kind, title:condition?.title, warning:warnings.length > 0,
    wind, heavyRain, intenseRain:condition?.kind === 'rain' && (city?.heavyRain || heavyRain),
    thunder:city?.thunder,
    warningLabels:warnings.map(({name,partial,scheduled}) => name +
      (partial ? ' 일부 지역' : '') + (scheduled ? ' 발효 예정' : '')),
  };
}
function freshStationReadings() {
  const age = Date.now()-Date.parse(observations?.observedAt);
  return age >= -5*60000 && age <= 30*60000 ? observations.readings : null;
}
function siteWeather(site,station) {
  const code = siteDistrictCodes.get(site.id);
  const city = recentCityCondition(cityObservations,code);
  return stationCondition(freshStationReadings()?.[station.id],city);
}
function weatherSymbol(kind) {
  return `<span class="weather-mark ${safe(kind)}" aria-hidden="true">${weatherSymbols[kind] || '·'}</span>`;
}
function warningBadges(code) {
  const warnings = districtWarnings(code);
  if (!warnings.length) {
    const available = Array.isArray(weatherStatus?.warnings);
    const unresolved = weatherStatus?.warnings?.some((warning) => warning.uncertain);
    return `<span class="wx-badge">${available && !unresolved ? '지역 특보 없음' : '특보 확인 필요'}</span>`;
  }
  return warnings.map(({name,partial,scheduled}) => `<span class="wx-badge warning">${safe(name)}${partial ? ' · 일부 지역' : ''}${scheduled ? ' · 발효 예정' : ''}</span>`).join('');
}
function renderWarningStrip() {
  const strip = byId('warning-strip');
  const warnings = weatherStatus?.warnings;
  if (!Array.isArray(warnings)) {
    strip.innerHTML = '<strong>기상특보</strong><span>특보 확인 지연 · 기상청 공식 발표 확인</span>';
    return;
  }
  if (!warnings.length) {
    strip.innerHTML = '<strong>기상특보</strong><span>수신된 강원 육상 특보 없음</span>';
    return;
  }
  strip.innerHTML = '<strong>강원 육상 특보</strong><div class="warning-items">'+warnings.map((warning) => {
    const names = warning.districts.map(({code,partial}) => `${districtByCode.get(code).name}${partial ? ' 일부' : ''}`);
    const areas = names.length === 18 ? '강원 전역' : names.join(', ');
    return `<span class="warning-item"><b>${safe(warning.name)}${warning.scheduled ? ' 발효 예정' : ''}</b> ${safe(areas)}${warning.uncertain ? ' · 세부 대상은 공식 발표 확인' : ''}</span>`;
  }).join('')+'</div>';
}
function locationText(site) {
  const point = sitePoint(site);
  if (!point) return `${weatherAreas[site.id].area} 인근 관측소 사용`;
  const district = districtAt(point.lon,point.lat);
  return (district ? district.name+' · ' : '')+(locations[site.id] ? '입력한 현장 좌표' : site.precision);
}
function showSiteLocation(id) {
  editingSite = id;
  const site = siteById(id);
  const point = sitePoint(site);
  byId('location-instructions').textContent = site.name+'의 WGS84 십진 좌표를 입력하세요. 좌표는 이 브라우저에 저장됩니다.';
  byId('site-lat').value = point?.lat ?? '';
  byId('site-lon').value = point?.lon ?? '';
  byId('location-error').textContent = '';
  byId('reset-location').disabled = !locations[id];
  byId('location-dialog').showModal();
}
function updateSiteLocation(point) {
  const updated = {...locations};
  if (point) updated[editingSite] = point;
  else delete updated[editingSite];
  try {
    localStorage.setItem(locationKey,JSON.stringify(updated));
  } catch {
    byId('location-error').textContent = '이 브라우저에 좌표를 저장할 수 없습니다.';
    return;
  }
  locations = updated;
  renderPins();
  renderWeather();
  renderWeatherCards();
  renderReports();
  renderSiteList();
  byId('location-dialog').close();
  notice(point ? '현장 좌표를 저장했습니다.' : '기본 위치 상태로 복원했습니다.');
}

function redrawMap() {
  renderDistricts(byId('district-map'),selectedDistrict || siteDistrictCodes.get(selectedSite),districtWeather);
}
function renderDistrictButtons() {
  const container = byId('district-buttons');
  const focused = document.activeElement?.dataset.district;
  container.innerHTML = gangwonDistricts.map((district) => {
    const [x,y] = mapPoint(...regionLabels[district.code]);
    const status = districtWeather(district.code);
    const label = `${district.name} 사업장 보기`;
    const summary = [label,status.title,...status.warningLabels].filter(Boolean).join(' · ');
    const windMark = status.wind ? '<i class="map-wind-mark" aria-hidden="true">≈</i>' : '';
    const rainMark = status.heavyRain ? '<i class="map-heavy-mark" aria-hidden="true">호우</i>' : '';
    const thunderMark = status.thunder ? '<i class="map-thunder-mark" aria-hidden="true">ϟ</i>' : '';
    const alertMark = status.warning && !status.wind && !status.heavyRain ? '<i aria-hidden="true">!</i>' : '';
    return `<button class="district-button${status.warning ? ' warned' : ''}" type="button" style="left:${x*100}%;top:${y*100}%" aria-pressed="${selectedDistrict===district.code}" data-district="${district.code}" aria-label="${safe(summary)}" title="${safe(summary)}"><span>${safe(district.name.slice(0,-1))}</span>${status.kind && status.kind !== 'unknown' ? weatherSymbol(status.kind) : ''}${windMark}${rainMark}${thunderMark}${alertMark}</button>`;
  }).join('');
  if (focused) container.querySelector(`[data-district="${focused}"]`)?.focus({preventScroll:true});
}
function renderPins() {
  byId('map-pins').innerHTML = sites.filter((site) => !selectedDistrict || siteDistrictCodes.get(site.id) === selectedDistrict).map((site) => {
    const actual = sitePoint(site);
    const point = actual || siteStation(site);
    const [x,y] = mapPoint(point.lon,point.lat);
    const side = site.pinSide || (x > 0.76 ? 'left' : 'right');
    return `<button class="pin anchored ${side} ${actual ? '' : 'station-pin'}" style="left:${100*x}%;top:${100*y}%" data-pin="${site.id}" aria-pressed="${site.id===selectedSite}" aria-label="${safe(site.name)} ${actual ? '현장' : '관측소'} 위치 보기"><span class="dot"></span><span class="pin-label">${safe(site.mapLabel || site.name)}</span></button>`;
  }).join('');
  const located = sites.filter(sitePoint).length;
  byId('map-count').textContent = `현장 위치 ${located}곳 · 인근 관측소로 표시 ${sites.length-located}곳`;
}
function renderSiteList() {
  byId('sites-list').innerHTML = sites.map((site) => {
    const point = sitePoint(site);
    return `<article class="panel site-card"><h2>${safe(site.name)}</h2><p>${safe(site.address)}</p><p class="location-status ${point ? 'located' : ''}">${safe(locationText(site))}</p><div class="card-actions"><button class="secondary" data-site-card="${site.id}">현장 상세</button><button class="secondary" data-location="${site.id}">좌표 설정</button></div></article>`;
  }).join('');
}

function loadReports() {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey));
    if (Array.isArray(stored)) return stored.filter((report) => !['sample-1','sample-2','sample-3'].includes(report.id))
      .map((report) => ({...report,type:legacyReportTypes.get(report.type) ?? report.type}));
  } catch {
    // The dashboard remains readable when browser storage is unavailable.
  }
  return [];
}
function persist(updated) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(updated));
    reports = updated;
    return true;
  } catch {
    return false;
  }
}
function notice(message) {
  clearTimeout(noticeTimer);
  byId('notice').textContent = message;
  noticeTimer = setTimeout(() => { byId('notice').textContent = ''; }, 2800);
}
function showView(id) {
  Object.keys(headings).forEach((key) => { byId(key).hidden = key !== id; });
  document.querySelectorAll('[data-view]').forEach((button) => {
    if (button.dataset.view === id) button.setAttribute('aria-current','page');
    else button.removeAttribute('aria-current');
  });
  byId('breadcrumb').textContent = '현장안전관리 / ' + headings[id];
  window.scrollTo(0,0);
}
function renderWeather() {
  const site = siteById(selectedSite);
  byId('site-select').value = selectedSite;
  byId('weather-location').textContent = site?.name || '';
  document.querySelectorAll('[data-pin]').forEach((pin) => {
    pin.setAttribute('aria-pressed', String(pin.dataset.pin === selectedSite));
  });
  document.querySelectorAll('[data-weather-site]').forEach((card) => {
    card.setAttribute('aria-pressed', String(card.dataset.weatherSite === selectedSite));
  });
  redrawMap();
  if (!site) {
    byId('weather-detail').innerHTML = '<p class="no-weather">사업장 목록에서 확인할 곳을 선택하세요.</p>';
    return;
  }
  const point = sitePoint(site);
  const station = siteStation(site);
  const data = observations?.readings[station.id];
  const condition = siteWeather(site,station);
  const position = point ? `현장 좌표 ${point.lat.toFixed(5)}°, ${point.lon.toFixed(5)}°` : '현장 지번 좌표 확인 중 · 지도에는 관측소 위치 표시';
  const reference = site.source ? `<a href="${safe(site.source)}" target="_blank" rel="noopener noreferrer">위치 참고자료</a>` : '';
  const note = site.note ? `<p class="no-weather">${safe(site.note)}</p>` : '';
  byId('weather-detail').innerHTML = `
    <div class="condition-body">
      <p class="site-address">${safe(site.address)}</p>
      <div class="wx-badges"><span class="wx-badge ${precipitationKinds.has(condition.kind) ? 'wet' : ''}">${weatherSymbol(condition.kind)} ${safe(condition.title)}</span>${warningBadges(siteDistrictCodes.get(site.id))}</div>
      <div class="weather-kpis detail-kpis">${weatherKpis(data, siteSnowObservation(site,station).snow)}</div>
      <div class="position-meta"><strong>${safe(station.name)} 관측소 · ${point ? '현장' : safe(weatherAreas[site.id].area)+' 기준점'}에서 약 ${station.km.toFixed(1)}km</strong><span>${safe(station.address)}</span><span>${position}</span>${reference}</div>
      ${note}
      <button class="secondary location-action" data-location="${site.id}">좌표 설정</button>
    </div>`;
}
function weatherKpis(data,snow) {
  return [
    ['기온', data?.temperature, '°C'], ['10분 풍속', data?.wind, 'm/s'], ['일강수', data?.rain, 'mm'], ['현재 적설', snow?.cm, 'cm', snow?.station],
  ].map(([label,value,unit,source]) => `<span class="weather-kpi"><small>${label}</small><b>${weatherMetric(value,unit)}</b>${source ? `<small class="weather-kpi-source">${safe(source)} 관측소</small>` : ''}</span>`).join('');
}
function renderWeatherCards() {
  const query = byId('wx-find').value.trim().toLowerCase();
  const regionalSites = sites.filter((site) => !selectedDistrict || siteDistrictCodes.get(site.id) === selectedDistrict);
  const cards = regionalSites.flatMap((site) => {
    const station = siteStation(site);
    const condition = siteWeather(site,station);
    const warning = districtWarnings(siteDistrictCodes.get(site.id)).length>0;
    if (query && !`${site.name} ${site.address} ${station.name}`.toLowerCase().includes(query)) return [];
    if (weatherFilter === 'warning' && !warning) return [];
    if (weatherFilter === 'attention' && !warning && !precipitationKinds.has(condition.kind)) return [];
    return [{site,station,condition}];
  });
  byId('observations-title').textContent = selectedDistrict ? `${districtByCode.get(selectedDistrict).name} 사업장` : '사업장 관측 현황';
  byId('wx-list-count').textContent = cards.length+'곳';
  const list = byId('wx-cards');
  const scroll = list.scrollTop;
  const focusedCard = document.activeElement?.dataset.weatherSite;
  const empty = !regionalSites.length ? '등록된 사업장이 없습니다.' : weatherFilter !== 'all' && !Array.isArray(weatherStatus?.warnings)
    ? '표시할 현장이 없습니다. 기상특보 조회 상태를 확인하세요.' : '조건에 해당하는 사업장이 없습니다.';
  list.innerHTML = cards.length ? cards.map(({site,station,condition}) => `<button class="wx-card" data-weather-site="${site.id}" aria-pressed="${selectedSite===site.id}">
    <span class="wx-card-title"><strong>${weatherSymbol(condition.kind)} ${safe(site.name)}</strong><span>${safe(station.name)} 관측소</span></span>
    <span class="weather-kpis">${weatherKpis(observations?.readings[station.id],siteSnowObservation(site,station).snow)}</span>
    <span class="wx-badges"><span class="wx-badge ${precipitationKinds.has(condition.kind) ? 'wet' : ''}">${safe(condition.title)}</span>${warningBadges(siteDistrictCodes.get(site.id))}</span>
  </button>`).join('') : `<p class="empty-cell">${empty}</p>`;
  list.scrollTop = scroll;
  if (focusedCard) list.querySelector(`[data-weather-site="${focusedCard}"]`)?.focus({preventScroll:true});
}

function siteSnowObservation(site,station) {
  const point = sitePoint(site) || weatherAreas[site.id];
  const depths = cityObservations?.snowObservations || {};
  const district = districtByCode.get(siteDistrictCodes.get(site.id));
  const candidate = Object.hasOwn(depths,station.id) ? station : district && weatherStations
    .filter((item) => Object.hasOwn(depths,item.id) && item.address.includes(district.name))
    .map((item) => ({...item,km:stationDistance(point,item)}))
    .sort((a,b) => a.km-b.km)[0];
  return {candidate,snow:depths[candidate?.id]};
}

function refreshSiteSnow() {
  const panel = byId('site-snow-observation');
  if (!panel) return;
  const site = siteById(panel.dataset.site);
  const {candidate,snow} = siteSnowObservation(site,siteStation(site));
  let currentSnow = `<div class="detail-hero"><strong>${weatherStatus === undefined && !cityObservations ? '조회 중' : '-'}</strong><span>현재 쌓인 눈의 깊이</span></div>`;
  if (Number.isFinite(snow?.cm)) {
    const observedTime = formatObservationStamp(snow.observedAt,90*60000);
    const distance = sitePoint(site) ? ` · 현장에서 약 ${candidate.km.toFixed(1)} km` : '';
    currentSnow = `<div class="detail-hero"><strong>${weatherMetric(snow.cm,'cm')}</strong><span>현재 쌓인 눈의 깊이</span></div>
      <p class="detail-source">${safe(snow.station)} 관측소 · ${observedTime}${distance}</p>`;
  }
  const values = snow && snowDepthChange?.observedAt === snow.observedAt ? snowDepthChange.changes[candidate.id] : [];
  const periods = ['최근 1시간','오늘 0시 이후','최근 24시간'];
  panel.innerHTML = `${currentSnow}
    <h4 class="snow-change-title">기간별 적설 깊이 변화</h4>
    <dl class="detail-measurements">${periods.map((period,index) => {
      const value = values?.[index];
      const label = Number.isFinite(value) ? (value > 0 ? '+' : '') + weatherMetric(value,'cm') : snow && snowDepthChange === undefined ? '조회 중' : '-';
      return `<div><dt>${period}</dt><dd>${label}</dd></div>`;
    }).join('')}</dl>
    <p class="detail-note">같은 관측소의 관측 시각을 비교한 깊이 차이입니다. 눈이 녹거나 눌리면 감소할 수 있습니다.</p>`;
}

function renderSiteWeatherPopup(site,station,data,loading) {
  const reading = data?.reading;
  const stamp = data?.observedAt ? Date.parse(data.observedAt) : NaN;
  const timestamp = formatObservationStamp(data?.observedAt);
  const age = Date.now()-stamp;
  const delayed = Number.isFinite(stamp) && age>30*60000;
  const condition = stationCondition(delayed ? null : reading,recentCityCondition(cityObservations,siteDistrictCodes.get(site.id)));
  const metrics = (items) => `<dl class="detail-measurements">${items.map(([label,value,unit]) => `<div><dt>${label}</dt><dd>${weatherMetric(value,unit)}</dd></div>`).join('')}</dl>`;
  const rows = (data?.hourly ?? []).filter((row) => Date.parse(row.date) > Date.now());
  const hourly = rows.length ? `<div class="weather-detail-table"><table><thead><tr><th scope="col">시간</th><th scope="col">날씨</th><th scope="col">강수량</th><th scope="col">신적설량</th></tr></thead><tbody>${rows.map((row) => `<tr><th scope="row">${observationTime.format(new Date(row.date))}</th><td>${safe(row.label || '-')}</td><td>${safe(row.rain ?? '-')}</td><td>${safe(row.snow ?? '-')}</td></tr>`).join('')}</tbody></table></div>`
    : `<p class="detail-note">${loading ? '기상청 시간별 예보를 불러오는 중입니다.' : '-'}</p>`;
  const rain24 = data?.rain24;
  byId('site-weather-content').innerHTML = `
    <section class="site-weather-section">
      <div class="detail-section-heading"><h3>현재 기상</h3><span class="detail-type">관측</span></div>
      <p class="detail-source">${safe(station.name)} 관측소 · ${timestamp}</p>
      <div class="detail-hero"><strong>${weatherMetric(reading?.temperature,'°C')}</strong><span>${weatherSymbol(condition.kind)} ${safe(condition.title)}</span></div>
      ${metrics([['체감온도',reading?.feelsLike,'°C'],['습도',reading?.humidity,'%'],['10분 풍속',reading?.wind,'m/s']])}
      <div class="wx-badges">${warningBadges(siteDistrictCodes.get(site.id))}</div>
    </section>
    <section class="site-weather-section">
      <div class="detail-section-heading"><h3>강수량 요약</h3><span class="detail-type">관측</span></div>
      ${metrics([['최근 1시간',reading?.rainHour,'mm'],['오늘 누적',reading?.rain,'mm'],['최근 24시간',rain24,'mm']])}
      ${loading || Number.isFinite(rain24) ? `<p class="detail-note" role="status">${loading ? '24시간 누적 자료를 확인하는 중입니다.' : '관측 시각부터 지난 24시간의 누적 강수량입니다.'}</p>` : ''}
    </section>
    <section class="site-weather-section">
      <div class="detail-section-heading"><h3>적설량</h3><span class="detail-type">관측</span></div>
      <div id="site-snow-observation" data-site="${safe(site.id)}" role="status"></div>
      <p class="detail-note">출처 <a href="https://www.weather.go.kr/w/weather/land/city-obs.do">기상청 도시별관측</a></p>
    </section>
    <section class="site-weather-section">
      <div class="detail-section-heading"><h3>시간별 강수·강설</h3><span class="detail-type forecast-type">예보 · 향후 12시간</span></div>
      ${hourly}
      ${rows.length ? '<p class="detail-note">시각은 직전 1시간의 종료 시각(KST)입니다. - 표시는 미제공이며, 초단기예보 구간에는 신적설량이 제공되지 않습니다.</p>' : ''}
    </section>`;
  refreshSiteSnow();
}

async function openSiteWeather(siteId) {
  const site = siteById(siteId);
  if (!site) return;
  const station = siteStation(site);
  const dialog = byId('site-weather-dialog');
  detailRequest?.abort();
  const controller = new AbortController();
  detailRequest = controller;
  snowDepthChange = undefined;
  fetch('/api/snow-depth-change',{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(22000)])})
    .then((response) => response.ok ? response.json() : null)
    .catch(() => null)
    .then((result) => {
      if (detailRequest !== controller || !dialog.open || controller.signal.aborted) return;
      snowDepthChange = result;
      refreshSiteSnow();
    });
  const key = site.id+':'+station.id;
  const recent = recentWeatherDetails.get(key);
  const localReading = observations?.readings[station.id];
  const fallback = localReading && (!recent?.reading || Date.parse(observations.observedAt) > Date.parse(recent.observedAt))
    ? {reading:localReading,observedAt:observations.observedAt} : recent;

  byId('site-weather-title').textContent = site.name;
  byId('site-weather-address').textContent = site.address;
  renderSiteWeatherPopup(site,station,fallback,true);
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  try {
    const params = new URLSearchParams({site:site.id,station:station.id});
    const result = await fetch('/api/weather-detail?'+params,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(25000)])});
    if (!result.ok) throw new Error('weather detail unavailable');
    const data = await result.json();
    const useFallback = fallback?.reading && (!data.reading || Date.parse(fallback.observedAt) > Date.parse(data.observedAt));
    const latest = useFallback ? {...data,reading:fallback.reading,observedAt:fallback.observedAt,rain24:fallback.rain24} : data;
    if (latest.reading) recentWeatherDetails.set(key,latest);
    if (detailRequest === controller && dialog.open) renderSiteWeatherPopup(site,station,latest,false);
  } catch {
    if (detailRequest === controller && dialog.open) renderSiteWeatherPopup(site,station,fallback,false);
  }
}
function showDistrict(code) {
  selectedDistrict = code;
  if (code && siteDistrictCodes.get(selectedSite) !== code) selectedSite = '';
  byId('district-select').value = code;
  byId('site-select').innerHTML = '<option value="">사업장 선택</option>'+siteOptions(sites.filter((site) => !code || siteDistrictCodes.get(site.id) === code));
  renderDistrictButtons();
  renderPins();
  renderWeatherCards();
  renderWeather();
}
async function refreshWeather() {
  if (weatherLoading) return;
  weatherLoading = true;
  const control = byId('refresh-weather');
  control.disabled = true;
  if (!observations) byId('obs-summary').textContent = '기상청 관측 조회 중';
  try {
    const statusRequest = fetch('/api/weather-status',{signal:AbortSignal.timeout(12000)})
      .then((response) => response.ok ? response.json() : null).catch(() => null)
      .then((status) => {
        weatherStatus = status;
        if (Number.isFinite(Date.parse(status?.snowObservedAt)) &&
            (!cityObservations || Date.parse(status.snowObservedAt) >= Date.parse(cityObservations.snowObservedAt))) {
          const {snowObservedAt,snowObservations,cityConditions} = status;
          cityObservations = {snowObservedAt,snowObservations,cityConditions};
          storeWeatherRecord(cityObservationKey,cityObservations);
        }
        refreshSiteSnow();
        renderWarningStrip();
        renderDistrictButtons();
        renderWeatherCards();
        renderWeather();
      });
    const response = await fetch('/api/observations',{signal:AbortSignal.timeout(15500)});
    if (!response.ok) throw new Error('observation request failed');
    const payload = await response.json();
    const observedAt = new Date(payload.observedAt);
    if (!Number.isFinite(observedAt.getTime()) || !payload.readings) throw new Error('invalid observation response');
    if (!observations || observedAt.getTime() >= Date.parse(observations.observedAt)) {
      observations = payload;
      storeWeatherRecord(observationKey,observations);
    }
    await statusRequest;
  } catch {
    // Keep the latest valid observations when the request fails.
  } finally {
    renderObservationSummary();
    control.disabled = false;
    weatherLoading = false;
    renderWeatherCards();
    renderDistrictButtons();
    renderWeather();
  }
}
function currentRows() {
  return reports.filter((report) =>
    (!byId('filter-site').value || report.site === byId('filter-site').value) &&
    (!byId('filter-type').value || report.type === byId('filter-type').value) &&
    (!byId('filter-status').value || report.status === byId('filter-status').value));
}
function rowsMarkup(rows, manageable = false) {
  if (!rows.length) return `<tr><td colspan="${manageable ? 6 : 5}" class="empty-cell">조건에 해당하는 안전 보고가 없습니다.</td></tr>`;
  return rows.map((report) => {
    const id = safe(report.id);
    const title = safe(report.title);
    const actions = manageable ? `<td><div class="report-row-actions">
      <button class="report-link" data-edit-report="${id}" aria-label="${title} 수정">수정</button>
      <button class="report-link report-delete" data-delete-report="${id}" aria-label="${title} 삭제">삭제</button>
    </div></td>` : '';
    return `<tr><td><button class="report-link" data-report="${id}">${title}</button></td><td>${safe(reportSiteName(report.site))}</td><td>${safe(report.type)}</td><td>${timeFormat.format(new Date(report.at))}</td><td><span class="status ${statusClass[report.status]}">${safe(report.status)}</span></td>${actions}</tr>`;
  }).join('');
}
function renderReports() {
  const siteFilter = byId('filter-site');
  const selected = siteFilter.value;
  const historicSites = Object.entries(archivedSiteNames).filter(([id]) => reports.some((report) => report.site === id));
  siteFilter.innerHTML = '<option value="">전체 현장</option>'+options+historicSites.map(([id,name]) =>
    `<option value="${id}">${safe(name)} (이전 현장)</option>`).join('');
  siteFilter.value = [...siteFilter.options].some((option) => option.value === selected) ? selected : '';
  byId('recent-rows').innerHTML = rowsMarkup(reports.slice(0,4));
  byId('all-rows').innerHTML = rowsMarkup(currentRows(),true);
  const counters = [
    ['등록 현장', sites.length, '곳', 'sites'],
    ...Object.keys(statusClass).map((status) => [status, reports.filter((report) => report.status === status).length,'건', status]),
  ];
  byId('metrics').innerHTML = counters.map(([title,count,unit,filter]) => `<button class="metric" data-metric="${filter}"><small>${title}</small><strong>${count}<span>${unit}</span></strong></button>`).join('');
}
function openReport(id) {
  const report = reports.find((entry) => entry.id === id);
  if (!report) return;
  activeReport = id;
  byId('detail-title').textContent = report.title;
  byId('detail-body').innerHTML = `<p>${safe(reportSiteName(report.site))} · ${safe(report.type)} · ${timeFormat.format(new Date(report.at))}</p><p class="detail-description">${safe(report.description)}</p>`;
  if (/^data:image\/(jpeg|png|webp);base64,/.test(report.photo ?? '')) {
    const photo = new Image();
    photo.src = report.photo;
    photo.alt = '보고에 첨부된 현장 사진';
    photo.className = 'detail-image';
    byId('detail-body').append(photo);
  }
  byId('detail-status').value = report.status;
  byId('detail-error').textContent = '';
  byId('detail-dialog').showModal();
}
function updateReportTitleExample() {
  const suffix = byId('report-type').value === '피해보고' ? '피해보고' : '현황보고';
  const name = reportSiteName(byId('report-site').value) || 'OO사업소';
  byId('report-title').placeholder = `예시 · ${name} ${suffix}`;
}
function showReportForm(id) {
  const existing = reports.find((report) => report.id === id);
  if (id && !existing) return;
  const form = byId('report-form');
  form.reset();
  editingReport = existing?.id ?? '';
  byId('report-heading').textContent = existing ? '안전 보고 수정' : '안전 보고 등록';
  byId('report-submit').textContent = existing ? '수정 저장' : '등록';
  const previousSite = existing && !siteById(existing.site)
    ? [{id:existing.site,name:reportSiteName(existing.site)+' (이전 현장)'}] : [];
  byId('report-site').innerHTML = options+siteOptions(previousSite);
  byId('report-site').value = existing?.site || selectedSite || sites[0].id;
  byId('report-type').value = existing?.type ?? '상황보고';
  byId('report-title').value = existing?.title ?? '';
  form.elements.description.value = existing?.description ?? '';
  byId('photo-remove').hidden = !existing?.photo;
  byId('form-error').textContent = '';
  updateReportTitleExample();
  byId('report-dialog').showModal();
}
function confirmReportDeletion(id) {
  const report = reports.find((entry) => entry.id === id);
  if (!report) return;
  deletingReport = id;
  byId('delete-message').textContent = `‘${report.title}’ 보고를 삭제하시겠습니까?`;
  byId('delete-error').textContent = '';
  byId('delete-dialog').showModal();
}
function readPhoto(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => resolve(reader.result), {once:true});
    reader.addEventListener('error', reject, {once:true});
    reader.readAsDataURL(file);
  });
}
async function submitReport(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const title = data.get('title').trim();
  const description = data.get('description').trim();
  const file = data.get('photo');
  const error = byId('form-error');
  error.textContent = '';
  if (!title || !description) {
    error.textContent = '제목과 상세 내용을 입력하세요.';
    return;
  }
  if (file.size && (file.size > 1048576 || !['image/jpeg','image/png','image/webp'].includes(file.type))) {
    error.textContent = '1MB 이하의 JPG, PNG, WebP 파일을 선택하세요.';
    return;
  }
  const submit = form.querySelector('[type=submit]');
  submit.disabled = true;
  try {
    const id = editingReport;
    const uploaded = file.size ? await readPhoto(file) : null;
    if (!byId('report-dialog').open || id !== editingReport) return;
    const existing = reports.find((report) => report.id === id);
    if (id && !existing) {
      error.textContent = '이미 삭제된 보고입니다.';
      return;
    }
    const photo = uploaded ?? (data.has('remove-photo') ? '' : existing?.photo ?? '');
    const report = {
      ...(existing ?? {id:crypto.randomUUID(),status:'접수',at:new Date().toISOString()}),
      site:data.get('site'),type:data.get('type'),title,description,photo,
    };
    const updated = existing ? reports.map((entry) => entry.id === id ? report : entry) : [report,...reports];
    if (!persist(updated)) {
      error.textContent = '브라우저에 저장할 수 없습니다. 저장 공간이나 브라우저 설정을 확인하세요.';
      return;
    }
    byId('report-dialog').close();
    form.reset();
    renderReports();
    openReport(report.id);
    notice(existing ? '보고 내용을 수정했습니다.' : '시범 보고가 접수되었습니다.');
  } catch {
    error.textContent = '사진을 불러올 수 없습니다. 다른 파일을 선택하세요.';
  } finally {
    submit.disabled = false;
  }
}
function exportCsv() {
  function csvCell(value) {
    const text = String(value ?? '');
    const protectedText = /^[\s]*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text) ? "'"+text : text;
    return '"'+protectedText.replaceAll('"','""')+'"';
  }
  const header = ['제목','현장','유형','접수일시(KST)','상태','내용'];
  const entries = currentRows().map((report) => [
    report.title, reportSiteName(report.site), report.type,
    new Date(report.at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}),report.status,report.description,
  ]);
  const csv = '\ufeff'+[header,...entries].map((row) => row.map(csvCell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
  const download = document.createElement('a');
  download.href = url;
  download.download = '안전보고_시범이력.csv';
  download.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function siteOptions(entries) {
  return entries.map((site) => `<option value="${site.id}">${safe(site.name)}</option>`).join('');
}
const options = siteOptions(sites);
byId('site-select').innerHTML = '<option value="">사업장 선택</option>'+options;
byId('district-select').insertAdjacentHTML('beforeend',gangwonDistricts.map((district) => `<option value="${district.code}">${safe(district.name)}</option>`).join(''));
byId('hero-site-count').textContent = sites.length+'곳';
renderSeason();
renderObservationSummary();
renderDistrictButtons();
renderPins();
renderSiteList();
renderWeatherCards();
renderWeather();
renderReports();
new ResizeObserver(redrawMap).observe(byId('map'));
reducedMapMotion.addEventListener('change', redrawMap);
setInterval(renderSeason, 60000);
refreshWeather();
setInterval(() => { if (!document.hidden) refreshWeather(); }, 300000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) renderSeason(); });

byId('site-select').addEventListener('change', (event) => {
  selectedSite = event.target.value;
  renderWeather();
  if (selectedSite) openSiteWeather(selectedSite);
});
byId('site-weather-dialog').addEventListener('close',() => {
  if (!byId('site-weather-dialog').open) detailRequest?.abort();
});
byId('wx-find').addEventListener('input',renderWeatherCards);
byId('district-select').addEventListener('change',(event) => showDistrict(event.target.value));
byId('district-map').addEventListener('click',(event) => {
  const bounds = event.currentTarget.getBoundingClientRect();
  const lon = mapBounds.west+(event.clientX-bounds.left)/bounds.width*(mapBounds.east-mapBounds.west);
  const lat = mapBounds.north-(event.clientY-bounds.top)/bounds.height*(mapBounds.north-mapBounds.south);
  const district = districtAt(lon,lat);
  if (district) showDistrict(district.code);
});
byId('refresh-weather').addEventListener('click',refreshWeather);
['filter-site','filter-type','filter-status'].forEach((id) => {
  byId(id).addEventListener('input', () => { byId('all-rows').innerHTML = rowsMarkup(currentRows(),true); });
});
byId('report-form').addEventListener('submit', submitReport);
byId('report-site').addEventListener('change',updateReportTitleExample);
byId('report-type').addEventListener('change',updateReportTitleExample);
byId('edit-report').addEventListener('click', () => {
  byId('detail-dialog').close();
  showReportForm(activeReport);
});
byId('delete-report').addEventListener('click', () => confirmReportDeletion(activeReport));
byId('delete-form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (!deletingReport) return;
  if (!persist(loadReports().filter((report) => report.id !== deletingReport))) {
    byId('delete-error').textContent = '브라우저에 변경사항을 저장할 수 없습니다.';
    return;
  }
  byId('delete-dialog').close();
  if (byId('detail-dialog').open && activeReport === deletingReport) byId('detail-dialog').close();
  deletingReport = '';
  renderReports();
  notice('보고를 삭제했습니다.');
});
window.addEventListener('storage', (event) => {
  if (event.key !== storageKey && event.key !== null) return;
  reports = loadReports();
  renderReports();
});
byId('location-form').addEventListener('submit',(event) => {
  event.preventDefault();
  const point = {lat:byId('site-lat').valueAsNumber,lon:byId('site-lon').valueAsNumber};
  if (!districtAt(point.lon,point.lat)) {
    byId('location-error').textContent = '강원특별자치도 경계 안의 좌표를 입력하세요.';
    return;
  }
  updateSiteLocation(point);
});
byId('reset-location').addEventListener('click', () => updateSiteLocation(null));
byId('export').addEventListener('click', exportCsv);
byId('save-status').addEventListener('click', () => {
  const updated = reports.map((report) => report.id === activeReport ? {...report,status:byId('detail-status').value} : report);
  if (!persist(updated)) {
    byId('detail-error').textContent = '브라우저에 저장할 수 없습니다.';
    return;
  }
  byId('detail-dialog').close();
  renderReports();
  notice('처리 상태를 저장했습니다.');
});
document.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  const {view,go,pin,siteCard,weatherSite,metric,report,close,location,district,wxFilter} = button.dataset;
  if (view || go) showView(view || go);
  if (district) showDistrict(district);
  if (wxFilter) {
    weatherFilter = wxFilter;
    document.querySelectorAll('[data-wx-filter]').forEach((control) => control.setAttribute('aria-pressed',String(control.dataset.wxFilter===wxFilter)));
    renderWeatherCards();
  }
  if (pin || siteCard || weatherSite) {
    selectedSite = pin || siteCard || weatherSite;
    if (siteCard) {
      showView('overview');
      showDistrict(siteDistrictCodes.get(siteCard) || '');
    } else renderWeather();
    openSiteWeather(selectedSite);
  }
  if (metric && metric !== 'sites') {
    ['filter-site','filter-type'].forEach((id) => { byId(id).value = ''; });
    byId('filter-status').value = metric;
    renderReports();
    showView('reports');
  }
  if (metric === 'sites') showView('sites');
  if (report) openReport(report);
  if (button.dataset.editReport) showReportForm(button.dataset.editReport);
  if (button.dataset.deleteReport) confirmReportDeletion(button.dataset.deleteReport);
  if (location) showSiteLocation(location);
  if (close) byId(close).close();
  if (button.id === 'new-report') showReportForm();
});
