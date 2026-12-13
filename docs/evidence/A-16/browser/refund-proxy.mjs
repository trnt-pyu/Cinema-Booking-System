// Scratch fault injector for the #117 refund_pending browser evidence (not committed to the repo).
// Core -> :3012 -> Payment :3011. While the file `proxy.mode` holds "drop", refund requests are cut at
// connection level BEFORE reaching Payment (outcome unknown to Core). Everything else is forwarded.
import http from 'node:http';
import { readFileSync } from 'node:fs';
const MODE_FILE = new URL('./proxy.mode', import.meta.url);
const mode = () => { try { return readFileSync(MODE_FILE, 'utf8').trim(); } catch { return 'pass'; } };
const log = [];
http.createServer((req, res) => {
  if (req.url === '/__log') { res.end(JSON.stringify(log)); return; }
  const isRefund = /refund/i.test(req.url);
  if (isRefund && mode() === 'drop') {
    log.push({ t: Date.now(), url: req.url, action: 'dropped' });
    req.socket.destroy();
    return;
  }
  if (isRefund) log.push({ t: Date.now(), url: req.url, action: 'forwarded' });
  const upstream = http.request({ host: '127.0.0.1', port: 3011, path: req.url, method: req.method, headers: req.headers }, (up) => {
    res.writeHead(up.statusCode, up.headers);
    up.pipe(res);
  });
  upstream.on('error', () => { res.statusCode = 502; res.end(); });
  req.pipe(upstream);
}).listen(3012, '127.0.0.1');
