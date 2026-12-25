// 《侠客行》服务端：Node 内置 http，零依赖。开发期 JSON 文件存档（计划允许开发期 SQLite，此处更零依赖）。
// 上线前替换：PostgreSQL + 微信/抖音 code2session（需平台 AppID/Secret，等用户拍板，不擅自注册）。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as svc from '../shared/service.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'shared/config.json'), 'utf8'));
const dbPath = process.env.WJT_DB || path.join(root, 'data/db.json');
const DEV = process.env.WJT_DEV === '1';

function loadDb() {
  // TC19：主存档损坏时回滚到 .bak 备份，不丢号
  for (const f of [dbPath, dbPath + '.bak']) {
    try { const d = JSON.parse(fs.readFileSync(f, 'utf8')); if (d && d.saves) return d; } catch {}
  }
  return { saves: {}, tokens: {}, idempotent: {}, mirrors: {}, lastWeeklySettle: '' };
}
let db = loadDb();
function persist() {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const tmp = dbPath + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, dbPath);
  try { fs.copyFileSync(dbPath, dbPath + '.bak'); } catch {}
}
function nowOf(req) {
  if (DEV && req.headers['x-dev-now']) return Number(req.headers['x-dev-now']);
  return Date.now();
}
function maybeWeeklySettle(now) {
  const p = svc.beijingParts(now);
  if (p.dow === 0 && p.hour >= 22) {
    const wk = svc.weekKey(cfg, now);
    if (db.lastWeeklySettle !== wk) {
      svc.settleWeek(cfg, Object.values(db.saves), now);
      db.lastWeeklySettle = wk;
      persist();
    }
  }
}
function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(body);
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webp': 'image/webp' };
function serveStatic(req, res, urlPath) {
  const map = { '/': 'client/index.html', '/app.js': 'client/app.js', '/style.css': 'client/style.css', '/hero.webp': 'client/hero.webp', '/cultivate.webp': 'client/cultivate.webp', '/arena.webp': 'client/arena.webp', '/forge.webp': 'client/forge.webp' };
  let rel = map[urlPath];
  if (!rel && urlPath.startsWith('/shared/')) rel = urlPath.slice(1);
  if (!rel) return false;
  const file = path.join(root, rel);
  if (!file.startsWith(root) || !fs.existsSync(file)) return false;
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'text/plain', 'Cache-Control': 'no-cache' });
  res.end(fs.readFileSync(file));
  return true;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const now = nowOf(req);
  if (req.method === 'GET' && serveStatic(req, res, url.pathname)) return;
  let body = {};
  if (req.method === 'POST') {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    try { body = JSON.parse(Buffer.concat(chunks).toString() || '{}'); } catch { return send(res, 400, { error: '请求格式不对' }); }
  }
  try {
    maybeWeeklySettle(now);
    if (url.pathname === '/health') return send(res, 200, { ok: true, players: Object.keys(db.saves).length });
    if (url.pathname === '/config' && req.method === 'GET') return send(res, 200, cfg);
    if (url.pathname === '/auth/login' && req.method === 'POST') {
      const platform = body.platform === 'tt' ? 'tt' : 'wx';
      if (!body.code) return send(res, 400, { error: '缺少登录凭证' });
      // ASSUMPTION: 开发模拟 code2session；正式版用平台接口换 openid
      const playerId = `${platform}:${body.code}`;
      if (!db.saves[playerId]) db.saves[playerId] = svc.newSave(cfg, playerId, platform, body.name, now);
      const save = db.saves[playerId];
      if (body.name && body.name !== '无名剑修') save.player.name = String(body.name).slice(0, 12);
      save.offline.lastLoginAt = now;
      const token = 'tok_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
      db.tokens[token] = playerId;
      persist();
      return send(res, 200, { token, state: svc.publicState(cfg, save, now) });
    }
    const token = (req.headers.authorization || '').replace('Bearer ', '');
    const playerId = db.tokens[token];
    if (!playerId || !db.saves[playerId]) return send(res, 401, { error: '登录已失效，请重新进入' });
    const save = db.saves[playerId];
    // 幂等：发奖/消耗类请求带 requestId，重复请求返回缓存结果，不重复结算
    const requestId = body.requestId ? `${playerId}:${body.requestId}` : null;
    if (requestId && db.idempotent[requestId]) return send(res, 200, db.idempotent[requestId]);
    let result;
    const route = `${req.method} ${url.pathname}`;
    switch (route) {
      case 'GET /state': result = { state: svc.publicState(cfg, save, now) }; break;
      case 'POST /offline/settle': result = { offline: svc.settleOffline(cfg, save, now) }; break;
      case 'POST /stamina/claim-supply': result = svc.claimSupply(cfg, save, body.slot, now); break;
      case 'POST /stamina/use-pill': result = svc.usePill(cfg, save, now); break;
      case 'POST /cultivate': result = svc.cultivate(cfg, save, now); break;
      case 'POST /stats/allocate': result = svc.allocateStats(cfg, save, body, now); break;
      case 'POST /stats/reset': result = svc.resetStats(cfg, save, now); break;
      case 'POST /skills/equip': result = svc.equipSkill(cfg, save, body.slot, body.skillId ?? null, now); break;
      case 'POST /skills/unlock': result = svc.unlockSkill(cfg, save, body.skillId, now); break;
      case 'GET /arena/match-list': {
        if (url.searchParams.get('refresh')) save.counters.matchRefresh += 1;
        const list = svc.matchList(cfg, save, now, Object.values(db.saves));
        for (const m of list) db.mirrors[m.mirrorId] = m;
        result = { opponents: list.map(m => ({ mirrorId: m.mirrorId, name: m.name, level: m.level, realm: svc.realmName(cfg, m.level), code: m.sourcePlayerId ? '堂' + (svc.hashSeed(m.sourcePlayerId) % 9000 + 1000) : null, tier: m.tier, reputation: m.reputation, powerScore: m.derived.powerScore, stale: m.stale, isReal: !!m.sourcePlayerId })) };
        break;
      }
      case 'POST /arena/challenge': {
        let mirror = db.mirrors[body.mirrorId];
        if (!mirror && body.mirrorId && body.mirrorId.startsWith('player:')) {
          const target = db.saves[body.mirrorId.slice(7)];
          if (target) mirror = svc.playerSnapshot(cfg, target, now);
        }
        result = svc.challenge(cfg, save, mirror, now);
        // 镜像零损失；防守方只进因果簿（48小时），挑战者胜才记仇
        if (mirror && mirror.sourcePlayerId && db.saves[mirror.sourcePlayerId] && result.report.win) {
          const defender = db.saves[mirror.sourcePlayerId];
          defender.arena.revengeList = defender.arena.revengeList.filter(r => r.mirrorId !== 'player:' + playerId);
          defender.arena.revengeList.push({ mirrorId: 'player:' + playerId, name: save.player.name, expireAt: now + 48 * 3600 * 1000 });
        }
        break;
      }
      case 'GET /arena/rank': result = { rank: svc.rankList(cfg, Object.values(db.saves), now) }; break;
      case 'GET /arena/reports': result = { reports: save.arena.reports }; break;
      case 'POST /forge/craft': result = svc.craft(cfg, save, body.templateId, now); break;
      case 'POST /forge/enhance': result = svc.enhance(cfg, save, body.equipUid, now); break;
      case 'POST /forge/repair': result = svc.repair(cfg, save, body.equipUid, now); break;
      case 'POST /forge/dismantle': result = svc.dismantle(cfg, save, body.equipUid, now); break;
      case 'POST /equip/equip': result = svc.equipItem(cfg, save, body.uid, now); break;
      case 'POST /equip/unequip': result = svc.unequipItem(cfg, save, body.uid, now); break;
      case 'GET /quests': svc.touch(cfg, save, now); result = { quests: svc.questView(cfg, save) }; break;
      case 'POST /quests/claim': result = svc.claimQuest(cfg, save, body.questId, now); break;
      default: return send(res, 404, { error: '没有这个接口' });
    }
    save.checksum = svc.checksum(save);
    result.state = svc.publicState(cfg, save, now);
    if (requestId && req.method === 'POST') {
      db.idempotent[requestId] = result;
      const keys = Object.keys(db.idempotent);
      if (keys.length > 500) for (const k of keys.slice(0, keys.length - 500)) delete db.idempotent[k];
    }
    persist();
    return send(res, 200, result);
  } catch (e) {
    if (e.isGameError) return send(res, 400, { error: e.message });
    console.error(e);
    return send(res, 500, { error: '论剑中断，请稍后再试' });
  }
});
const port = Number(process.env.PORT || 3210);
server.listen(port, () => console.log(`侠客行服务端已启动 http://localhost:${port} DEV=${DEV}`));
