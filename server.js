'use strict';
/** Zero-dependency Node server: JSON API + static dashboard page.
 *  Run: npm start  (then open http://localhost:3000) */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { summarise } = require('./lib/data');

const PORT = process.env.PORT || 3000;
const rawRows = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'data', 'service-usage.json'), 'utf8')
);

const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (url.pathname === '/api/summary') {
    const body = JSON.stringify(
      summarise(rawRows, {
        service: url.searchParams.get('service') || 'all',
        from: url.searchParams.get('from'),
        to: url.searchParams.get('to'),
      })
    );
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(body);
  }

  const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  const filePath = path.join(__dirname, 'public', file);
  if (!filePath.startsWith(path.join(__dirname, 'public')) || !fs.existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    return res.end('Not found');
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'text/plain' });
  fs.createReadStream(filePath).pipe(res);
});

server.listen(PORT, () => console.log(`Dashboard: http://localhost:${PORT}`));
