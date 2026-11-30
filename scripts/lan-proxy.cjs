const https = require('node:https');
const http = require('node:http');
const { readFileSync } = require('node:fs');

const [ip, port, certPath, keyPath] = process.argv.slice(2);
const hosts = new Set([ip, 'rentflow.home.arpa']);
const server = https.createServer({ cert: readFileSync(certPath), key: readFileSync(keyPath), minVersion: 'TLSv1.2' }, (request, response) => {
  const host = request.headers.host?.toLowerCase().split(':')[0];
  if (!hosts.has(host)) {
    response.writeHead(421).end();
    return;
  }
  if (request.url === '/rentflow-lan-health') {
    response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify({ service: 'rentflow-lan', ip }));
    return;
  }
  const headers = { ...request.headers, 'x-forwarded-host': request.headers.host,
    'x-forwarded-proto': 'https', 'x-forwarded-for': request.socket.remoteAddress };
  delete headers.connection;
  const proxy = http.request({ hostname: '127.0.0.1', port: 32512, method: request.method, path: request.url, headers }, result => {
    const outgoing = { ...result.headers };
    if (outgoing['set-cookie']) {
      outgoing['set-cookie'] = outgoing['set-cookie'].map(cookie =>
        /^rentflow_session=/i.test(cookie) && !/;\s*secure\b/i.test(cookie) ? cookie + '; Secure' : cookie);
    }
    if (request.url.startsWith('/api/')) outgoing['cache-control'] = 'private, no-store';
    response.writeHead(result.statusCode, outgoing);
    result.pipe(response);
  });
  proxy.on('error', () => {
    if (response.headersSent) return response.destroy();
    response.writeHead(502, { 'Cache-Control': 'no-store' }).end('RentFlow Web is unavailable');
  });
  response.on('close', () => proxy.destroy());
  request.pipe(proxy);
});
server.listen(Number(port), ip);
