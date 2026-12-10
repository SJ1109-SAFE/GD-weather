import {observationResponse} from '../lib/observations.js';
import {weatherEndpoint} from '../lib/weather-endpoint.js';

export default weatherEndpoint(observationResponse);
