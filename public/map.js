'use strict';

const mapBounds = {west:126.94, east:129.68, south:36.94, north:38.72};
const regionLabels = {
  '51110':[127.64,37.94], '51130':[127.83,37.31], '51150':[128.77,37.70],
  '51170':[129.21,37.56], '51190':[128.95,37.15], '51210':[128.61,38.23],
  '51230':[129.23,37.28], '51720':[128.00,37.77], '51730':[128.06,37.52],
  '51750':[128.40,37.17], '51760':[128.42,37.56], '51770':[128.73,37.38],
  '51780':[127.29,38.25], '51790':[127.64,38.18], '51800':[127.99,38.24],
  '51810':[128.25,38.13], '51820':[128.44,38.49], '51830':[128.65,38.02],
};

function mapPoint(lon, lat) {
  return [
    (lon-mapBounds.west)/(mapBounds.east-mapBounds.west),
    (mapBounds.north-lat)/(mapBounds.north-mapBounds.south),
  ];
}

function ringIncludes(ring, lon, lat) {
  let inside = false;
  for (let i=0, j=ring.length-1; i<ring.length; j=i++) {
    const [x1,y1] = ring[i];
    const [x2,y2] = ring[j];
    if ((y1>lat)!==(y2>lat) && lon<(x2-x1)*(lat-y1)/(y2-y1)+x1) inside = !inside;
  }
  return inside;
}

function districtAt(lon, lat) {
  return gangwonDistricts.find((district) => district.polygons.some(([exterior,...holes]) =>
    ringIncludes(exterior,lon,lat) && !holes.some((ring) => ringIncludes(ring,lon,lat))));
}

const weatherTextures = new Map();
function weatherTexture(context, kind) {
  if (!weatherTextures.has(kind)) {
    const tile = document.createElement('canvas');
    tile.width = 23;
    tile.height = 20;
    const pen = tile.getContext('2d');
    pen.strokeStyle = '#427fa183';
    pen.lineWidth = 1.2;
    if (kind === 'wet') {
      pen.fillStyle = '#53859a85';
      pen.beginPath();
      pen.arc(11, 10, 1.5, 0, Math.PI * 2);
      pen.fill();
    } else if (kind !== 'snow') {
      pen.beginPath();
      pen.moveTo(15,3);
      pen.lineTo(12,10);
      pen.stroke();
    }
    if (kind === 'snow' || kind === 'mix') {
      pen.beginPath();
      pen.moveTo(5,10);
      pen.lineTo(5,16);
      pen.moveTo(2.4,11.5);
      pen.lineTo(7.6,14.5);
      pen.moveTo(7.6,11.5);
      pen.lineTo(2.4,14.5);
      pen.stroke();
    }
    weatherTextures.set(kind,tile);
  }
  return context.createPattern(weatherTextures.get(kind),'repeat');
}

const reducedMapMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function traceDistrict(path, district, width, height) {
  for (const polygon of district.polygons) {
    for (const ring of polygon) {
      ring.forEach(([lon, lat], index) => {
        const [x, y] = mapPoint(lon, lat);
        if (index === 0) path.moveTo(x * width, y * height);
        else path.lineTo(x * width, y * height);
      });
      path.closePath();
    }
  }
}

function renderDistricts(canvas, selectedCode, statusFor) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width*scale);
  canvas.height = Math.round(height*scale);
  const context = canvas.getContext('2d');
  context.scale(scale,scale);

  const animated = !reducedMapMotion.matches && typeof Path2D !== 'undefined';
  const masks = new Map();
  const fills = {rain:'#d9effa',snow:'#e7edfb',mix:'#e4edfc',wet:'#e1f0f7'};
  context.lineWidth = 1;
  for (const district of gangwonDistricts) {
    context.beginPath();
    traceDistrict(context, district, width, height);
    const status = statusFor(district.code);
    context.fillStyle = district.code === selectedCode ? '#b9e5db' : status.warning ? '#ffe9d6' : fills[status.kind] || '#f7fbfc';
    context.strokeStyle = district.code === selectedCode ? '#45877d' : '#88a9b8';
    context.fill('evenodd');
    if (precipitationKinds.has(status.kind) && !animated) {
      context.fillStyle = weatherTexture(context, status.kind);
      context.fill('evenodd');
    }
    context.stroke();
    if (!animated) continue;
    const effects = [];
    if (precipitationKinds.has(status.kind)) {
      effects.push(status.intenseRain ? 'heavy-rain' : status.kind);
    }
    if (status.wind) effects.push('wind');
    for (const effect of effects) {
      if (!masks.has(effect)) masks.set(effect, new Path2D());
      traceDistrict(masks.get(effect), district, width, height);
    }
  }
  setMapPrecipitation(document.getElementById('precipitation-map'), masks, width, height, scale);
}

let precipitationLayer;
let precipitationFrame = null;

function setMapPrecipitation(canvas, masks, width, height, scale) {
  stopMapPrecipitation();
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const pen = canvas.getContext('2d');
  pen.scale(scale, scale);
  precipitationLayer = {pen, masks, width, height, lastFrame: -Infinity};
  startMapPrecipitation();
}

function stopMapPrecipitation() {
  if (precipitationFrame !== null) cancelAnimationFrame(precipitationFrame);
  precipitationFrame = null;
}

function startMapPrecipitation() {
  if (precipitationFrame === null && !document.hidden && precipitationLayer?.masks.size) {
    precipitationFrame = requestAnimationFrame(drawMapPrecipitation);
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopMapPrecipitation();
  else startMapPrecipitation();
});

function drawMapPrecipitation(time) {
  precipitationFrame = null;
  const {pen, masks, width, height, lastFrame} = precipitationLayer;
  if (time - lastFrame >= 30) {
    precipitationLayer.lastFrame = time;
    pen.clearRect(0, 0, width, height);
    const seconds = time / 1000;
    for (const [kind, mask] of masks) {
      pen.save();
      pen.clip(mask, 'evenodd');
      if (kind === 'rain' || kind === 'mix' || kind === 'heavy-rain') {
        drawMapRain(pen, width, height, seconds, kind);
      }
      if (kind === 'snow' || kind === 'mix') {
        drawMapFlakes(pen, width, height, seconds, kind);
      }
      if (kind === 'wet') drawMapUnknownPrecipitation(pen, width, height, seconds);
      if (kind === 'wind') drawMapWind(pen, width, height, seconds);
      pen.restore();
    }
  }
  startMapPrecipitation();
}

function drawMapUnknownPrecipitation(pen, width, height, seconds) {
  const span = height + 24;
  pen.lineCap = 'round';
  pen.lineWidth = 2.3;
  pen.strokeStyle = '#496779b0';
  pen.beginPath();
  for (let column = 0; column * 23 < width; column++) {
    const offset = (column * 79) % 127;
    const speed = 74 + (column % 4) * 13;
    for (let row = 0; row * 34 < span; row++) {
      const y = (row * 34 + offset + seconds * speed) % span - 12;
      const x = column * 23 + (row * 11 + column * 3) % 19;
      pen.moveTo(x, y);
      pen.lineTo(x, y + 6);
    }
  }
  pen.stroke();
}

function drawMapRain(pen, width, height, seconds, kind) {
  const mixed = kind === 'mix';
  const heavy = kind === 'heavy-rain';
  pen.lineCap = 'round';
  const span = height + 44;
  for (const {spacing, speed, length, color, weight} of [
    {spacing: heavy ? 17 : mixed ? 34 : 26, speed: heavy ? 245 : 165, length: heavy ? 24 : 15, color: '#11699bb0', weight: heavy ? 1.75 : 1.4},
    {spacing: heavy ? 26 : mixed ? 48 : 39, speed: heavy ? 165 : 100, length: heavy ? 30 : 20, color: '#328cb96e', weight: 1.1},
  ]) {
    pen.strokeStyle = color;
    pen.lineWidth = weight;
    pen.beginPath();
    for (let column = 0; column <= (width + span * 0.24) / spacing; column++) {
      const offset = (column * 97) % 151;
      for (let row = 0; row < span / (spacing * 1.85); row++) {
        const y = (row * spacing * 1.85 + offset + seconds * speed) % span - 28;
        const x = column * spacing - (y + 28) * 0.24 + ((row * 13) % 17);
        pen.moveTo(x, y);
        pen.lineTo(x - length * 0.24, y + length);
      }
    }
    pen.stroke();
  }
}

function drawMapFlakes(pen, width, height, seconds, kind) {
  const spacing = kind === 'snow' ? 31 : 41;
  const span = height + 24;
  pen.lineCap = 'round';
  pen.lineWidth = 2.7;
  pen.strokeStyle = '#fbfdffe0';
  pen.beginPath();
  for (let column = 0; column <= width / spacing + 1; column++) {
    for (let row = 0; row < span / (spacing * 1.55); row++) {
      const phase = column * 29 + row * 11;
      const y = (row * spacing * 1.55 + column * 31 + seconds * (16 + phase % 11)) % span - 12;
      const x = column * spacing + Math.sin(seconds * 1.1 + phase) * 9 + (phase % 13);
      const radius = 2.6 + (phase % 4) * 0.56;
      for (let axis = 0; axis < 3; axis++) {
        const angle = phase + axis * Math.PI / 3 + seconds * 0.18;
        const dx = radius * Math.cos(angle);
        const dy = radius * Math.sin(angle);
        pen.moveTo(x - dx, y - dy);
        pen.lineTo(x + dx, y + dy);
      }
    }
  }
  pen.stroke();
  pen.lineWidth = 1.15;
  pen.strokeStyle = '#526ebba3';
  pen.stroke();
}

function drawMapWind(pen, width, height, seconds) {
  const span = width + 86;
  pen.lineCap = 'round';
  pen.strokeStyle = '#087c708f';
  pen.lineWidth = 1.8;
  pen.beginPath();
  for (let row = 0; row * 35 < height + 35; row++) {
    const y = 35 * row + Math.sin(seconds * 1.6 + row) * 5;
    for (let column = 0; column * 104 < span; column++) {
      const x = (column * 104 + row * 53 + seconds * (88 + (row % 3) * 17)) % span - 54;
      pen.moveTo(x, y);
      pen.bezierCurveTo(x + 11, y - 5, x + 25, y + 4, x + 38, y - 1);
      pen.bezierCurveTo(x + 50, y - 6, x + 44, y - 14, x + 38, y - 10);
      pen.moveTo(x + 12, y + 7);
      pen.quadraticCurveTo(x + 25, y + 4, x + 34, y + 7);
    }
  }
  pen.stroke();
}
