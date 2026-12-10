'use strict';

const sites = [
  { id:'headquarters', name:'강원개발공사 본사', address:'강원특별자치도 춘천시 외솔길 17', lat:37.857116, lon:127.749836, mapLabel:'본사', precision:'도로명주소 시설 위치', source:'https://dfi.purpleo.co.kr/view/8995', pinSide:'left' },
  { id:'yanggu-sports', name:'양구종합체육공원', address:'양구군 양구읍 하리 314-1 일원' },
  { id:'inje-stadium', name:'인제종합운동장', address:'인제군 인제읍 남북리 517-2번지' },
  { id:'dogye-housing', name:'삼척 도계공공임대주택', address:'삼척시 도계읍 도계리 206-46번지 외 2필지', lat:37.2280497, lon:129.0529938, mapLabel:'도계임대', precision:'대표 지번 206-46', source:'https://findby.co.kr/details/25948-512303224009-st-652b217e8c641f9e3894c8b8' },
  { id:'hongcheon-housing', name:'홍천임대아파트', address:'홍천군 북방면 하화계리 27-14번지' },
  { id:'wonju-hospital', name:'원주의료원', address:'원주시 개운동 서원대로 387 (원주의료원 부지 내)', lat:37.332870, lon:127.949194, mapLabel:'원주의료원', precision:'의료원 공식 안내 위치', source:'https://kwmc.or.kr/use_guide/map.html' },
  { id:'semiconductor', name:'한국반도체교육원', address:'원주시 학성동 469-1' },
  { id:'gangneung-olympic', name:'강릉올림픽사업소', address:'강릉시 수리골길 100', lat:37.779073, lon:128.899932, mapLabel:'올림픽사업소', precision:'도로명주소 시설 위치', source:'https://www.olympedia.org/venues/944' },
  { id:'gangneung-hospital', name:'강릉의료원', address:'강릉시 명주동 47-3 외 2필지', lat:37.7504119, lon:128.8907216, mapLabel:'강릉의료원', precision:'대표 지번 47-3', source:'https://ko.findby.co.kr/details/25535-511504460103-st-6acd026f4e1696a7538c7000', pinSide:'left' },
  { id:'seokhwa', name:'석화지구', address:'횡성군 서원면 옥계리 1056-9' },
  { id:'samcheok-hydrogen', name:'삼척수소특화', address:'강원 삼척시 근덕면 동막리 산546' },
  { id:'taebaek-antiaging', name:'태백항노화', address:'태백시 문곡동 71-1' },
  { id:'wildflower', name:'야생화마을', address:'정선군 고한읍 고한리 284', note:'공개 사업 자료에는 산2-284로 표기된 사례가 있어 지번 확인이 필요합니다.', source:'https://uni-design.co.kr/wp-content/uploads/2025/02/%EC%9C%A0%EB%8B%88%EB%94%94%EC%9E%90%EC%9D%B8%EC%8A%A4%ED%8A%9C%EB%94%94%EC%98%A4-2025-%ED%86%B5%ED%95%A9-%EC%9B%B9%EC%9A%A9.pdf#page=9' },
  { id:'forest-bio', name:'산림바이오', address:'춘천시 남산면 광판리 1139-89 (구은동길 120)' },
  { id:'daegwallyeong-wind', name:'대관령풍력발전사업소', address:'경강로 5754 (평창군)', lat:37.685504, lon:128.758245, mapLabel:'대관령풍력', precision:'동일 주소 발전단지 공개 위치', source:'https://xn--hq1bk10a0wb12g.kr/facility/wind-power-plant-95zl5h/' },
  { id:'pyeongchang-olympic', name:'평창올림픽사업소', address:'강원특별자치도 평창군 대관령면 스포츠파크길 135', lat:37.663139, lon:128.681917, mapLabel:'평창올림픽', precision:'스키점프센터 공개 시설 좌표', source:'https://irp.cdn-website.com/eb1da83a/files/uploaded/G2024_Site_Fact_Sheet1012.pdf#page=6', pinSide:'left' },
  { id:'pyeongchang-greenbio', name:'평창그린바이오', address:'평창군 대화면 신리 2017' },
];

// Local weather reference points derived from V-World town boundaries.
const weatherAreas = {
  "yanggu-sports": {
    "lat": 38.11423,
    "lon": 127.95288,
    "area": "양구읍"
  },
  "inje-stadium": {
    "lat": 38.06596,
    "lon": 128.24819,
    "area": "인제읍"
  },
  "hongcheon-housing": {
    "lat": 37.73191,
    "lon": 127.81297,
    "area": "북방면"
  },
  "semiconductor": {
    "lat": 37.36093,
    "lon": 127.94503,
    "area": "학성동"
  },
  "seokhwa": {
    "lat": 37.49122,
    "lon": 127.84764,
    "area": "서원면"
  },
  "samcheok-hydrogen": {
    "lat": 37.31833,
    "lon": 129.23699,
    "area": "근덕면"
  },
  "taebaek-antiaging": {
    "lat": 37.12046,
    "lon": 128.99146,
    "area": "문곡동"
  },
  "wildflower": {
    "lat": 37.19216,
    "lon": 128.87105,
    "area": "고한읍"
  },
  "forest-bio": {
    "lat": 37.7792,
    "lon": 127.6213,
    "area": "남산면"
  },
  "pyeongchang-greenbio": {
    "lat": 37.49808,
    "lon": 128.44737,
    "area": "대화면"
  }
};
