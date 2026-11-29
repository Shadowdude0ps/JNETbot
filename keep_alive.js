const http = require('http');

// 'METHOD /path' → async (req, res, bodyString)
const routes = {};

function readBody(req, limit = 20_000) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', c => { data += c; if (data.length > limit) { reject(new Error('too large')); req.destroy(); } });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

function keepAlive() {
  const port = process.env.PORT || 8080;
  const server = http.createServer(async (req, res) => {
    const url = req.url.split('?')[0];
    if (url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ status: 'ok', uptime: Math.floor(process.uptime()) }));
    }
    const handler = routes[`${req.method} ${url}`];
    if (handler) {
      try { return await handler(req, res, await readBody(req)); }
      catch (err) {
        console.error('❌ http handler:', err.message);
        if (!res.headersSent) res.writeHead(err.message === 'too large' ? 413 : 500);
        return res.end();
      }
    }
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('Bot is running!');
  });
  server.listen(port, '0.0.0.0', () => console.log(`✅ HTTP server running on port ${port}`));
  return server;
}

module.exports = { keepAlive, routes };
