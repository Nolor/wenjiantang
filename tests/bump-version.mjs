// 部署前必跑：按 app.js+style.css 内容哈希升资源版本号，防 Cloudflare/浏览器缓存旧界面。
import fs from 'node:fs'; import crypto from 'node:crypto';
const h = crypto.createHash('sha256');
for (const f of ['client/app.js', 'client/style.css']) h.update(fs.readFileSync(f));
const v = h.digest('hex').slice(0, 10);
const idx = fs.readFileSync('client/index.html', 'utf8').replace(/v=[a-z0-9]+/g, 'v=' + v);
fs.writeFileSync('client/index.html', idx);
console.log('资源版本号', v);
