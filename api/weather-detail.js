import {weatherDetailResponse} from '../lib/weather-detail.js';
import {weatherEndpoint} from '../lib/weather-endpoint.js';

export default weatherEndpoint(weatherDetailResponse);
