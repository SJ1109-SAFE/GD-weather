'use strict';

const observationTime = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function stationDistance(point, station) {
  const radians = Math.PI / 180;
  const dLat = (station.lat - point.lat) * radians;
  const dLon = (station.lon - point.lon) * radians;
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(point.lat * radians) * Math.cos(station.lat * radians) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(a)));
}

function nearestWeatherStation(point) {
  return weatherStations.reduce((nearest, station) => {
    const km = stationDistance(point, station);
    return !nearest || km < nearest.km ? {...station, km} : nearest;
  }, null);
}

function weatherMetric(value, unit) {
  return Number.isFinite(value) ? value.toFixed(1) + ' ' + unit : '-';
}

const weatherSymbols = {rain:'☔',snow:'❄',mix:'🌨',wet:'☂',cloud:'☁',clear:'☀',unknown:'·',dry:'·'};
const precipitationKinds = new Set(['rain','snow','mix','wet']);

function recentCityCondition(status, code, now = Date.now()) {
  const condition = status?.cityConditions?.[code];
  const age = condition ? now-Date.parse(condition.observedAt) : Infinity;
  return age >= -5*60000 && age <= 90*60000 ? condition : null;
}

function stationCondition(reading, city) {
  if (reading?.wet === false) return {kind:'dry',title:'강수 관측 없음'};
  if (reading?.wet === true) {
    if (city && precipitationKinds.has(city.kind)) {
      return {kind:city.kind,title:`${city.title} · 지역 관측`};
    }
    return {kind:'wet',title:'강수 관측 · 형태 미확인'};
  }
  return city?.kind && city.kind !== 'unknown'
    ? {kind:city.kind,title:`${city.title} · 지역 관측`} : {kind:'unknown',title:'-'};
}
