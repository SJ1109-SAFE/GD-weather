import {weatherStatusResponse} from '../lib/weather-status.js';
import {weatherEndpoint} from '../lib/weather-endpoint.js';

export default weatherEndpoint(weatherStatusResponse);
