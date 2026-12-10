export function weatherEndpoint(handler) {
  return async function handleWeatherRequest(request, response) {
    if (request.method === 'HEAD') {
      response.writeHead(200, {'Content-Type':'application/json'});
      response.end();
      return;
    }
    if (request.method !== 'GET') {
      response.writeHead(405, {Allow:'GET, HEAD'});
      response.end('Method Not Allowed');
      return;
    }
    const url = new URL(request.url, 'https://weather.local');
    const result = await handler(url);
    response.writeHead(result.status, Object.fromEntries(result.headers));
    response.end(Buffer.from(await result.arrayBuffer()));
  };
}
