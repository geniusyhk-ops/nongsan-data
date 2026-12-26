// 배포 묶음을 Cloudflare Pages처럼 _redirects·_headers·404.html을 지키며 여는 작은 서버. 시험에서만 쓴다
const http = require("node:http"), fs = require("node:fs"), path = require("node:path");
module.exports = (DIST) => {
const TYPE = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".txt": "text/plain", ".xml": "application/xml", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json" };
const rules = fs.readFileSync(path.join(DIST, "_redirects"), "utf8").trim().split("\n").map((l) => l.split(" ")), heads = {}; { let k; for (const l of fs.readFileSync(path.join(DIST, "_headers"), "utf8").split("\n")) if (/^\S/.test(l)) heads[(k = l)] = {}; else if (l.trim()) { const i = l.indexOf(":"); heads[k][l.slice(0, i).trim()] = l.slice(i + 1).trim(); } }
return http.createServer((q, r) => {
  const u = new URL(q.url, "http://x"), h = { ...heads["/*"] }, to = rules.find(([a]) => a === u.pathname); if (to) { r.writeHead(+to[2], { Location: to[1] + u.search }); return r.end(); }
  if (!u.pathname.endsWith("/") && fs.existsSync(path.join(DIST, decodeURIComponent(u.pathname), "index.html"))) { r.writeHead(308, { Location: u.pathname + "/" + u.search }); return r.end(); }
  let f = path.join(DIST, decodeURIComponent(u.pathname)), code = 200; if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, "index.html"); if (!fs.existsSync(f) || /^_/.test(path.basename(f))) { f = path.join(DIST, "404.html"); code = 404; }
  r.writeHead(code, { ...h, "Content-Type": TYPE[path.extname(f)] || "application/octet-stream" }); r.end(fs.readFileSync(f));
});
};
