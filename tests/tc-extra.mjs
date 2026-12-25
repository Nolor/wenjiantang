// TC12/14/18/19/20 补测：接口幂等、战斗快照、双设备、存档损坏回滚、时间作弊
import fs from 'node:fs';
import { spawn } from 'node:child_process';
let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; console.log('过', name); } catch (e) { fail++; console.log('败', name, e.message); } };
const assert = (c, m) => { if (!c) throw new Error(m || '断言失败'); };
const cfg = JSON.parse(fs.readFileSync(new URL('../shared/config.json', import.meta.url), 'utf8'));
const svc = await import('../shared/service.mjs');
const eng = await import('../shared/engine.mjs');

// TC14 战斗快照：器蕴1的装备开战，整场按开战属性算（快照对象不被战斗改写）
t('TC14战斗快照：开战属性整场不变', () => {
  const s = svc.newSave(cfg, 'wx:tc14', 'wx', '甲', Date.now());
  const snap = svc.playerSnapshot(cfg, s, Date.now());
  const before = JSON.stringify(snap.derived);
  const npc = svc.npcMirror(cfg, s, Date.now(), 0);
  eng.battle(cfg, { ...snap, tier: 'normal' }, npc, 12345);
  assert(JSON.stringify(snap.derived) === before, '快照被战斗改写');
});

// 服务端级：TC12 淬炼幂等 / TC18 双设备同号 / TC20 改客户端时间无效 / TC19 损坏回滚
const dbFile = '/tmp/wjt-tc-db.json';
for (const f of [dbFile, dbFile + '.bak']) try { fs.unlinkSync(f); } catch {}
async function startServer() {
  const child = spawn('node', ['server/server.mjs'], { cwd: new URL('..', import.meta.url).pathname, env: { ...process.env, PORT: '3217', WJT_DB: dbFile }, stdio: 'ignore' });
  for (let i = 0; i < 30; i++) { try { const r = await fetch('http://127.0.0.1:3217/health'); if (r.ok) return child; } catch {} await new Promise(r => setTimeout(r, 200)); }
  throw new Error('服务端起不来');
}
async function call(method, path, body, token, headers = {}) {
  const r = await fetch('http://127.0.0.1:3217' + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}
let child = await startServer();
try {
  const login = await call('POST', '/auth/login', { platform: 'wx', code: 'tc-user', name: '审计甲' });
  const token = login.data.token;
  // TC18 双设备：同 code 再登录，进度一致
  await call('POST', '/cultivate', { requestId: 'tc18-a' }, token);
  const login2 = await call('POST', '/auth/login', { platform: 'wx', code: 'tc-user', name: '审计甲' });
  t('TC18双设备同号进度一致', () => {
    assert(login2.data.state.save.counters.cultivateToday === 1, '第二设备进度不一致');
  });
  // TC20 时间作弊：非 DEV 模式 x-dev-now 头无效，心神不因伪造未来时间恢复
  const before = (await call('GET', '/state', null, token)).data.state.save.stamina.current;
  const after = (await call('GET', '/state', null, token, { 'x-dev-now': String(Date.now() + 86400000) })).data.state.save.stamina.current;
  t('TC20改客户端时间无效', () => assert(after <= before, `心神被伪造时间恢复 ${before}->${after}`));
  // TC12 淬炼幂等：先给材料炼剑，再同 requestId 重发淬炼只结算一次
  const db = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
  const save = Object.values(db.saves)[0];
  save.player.materials = { iron: 999, cold: 999, star: 999, stone: 999 };
  fs.writeFileSync(dbFile, JSON.stringify(db));
} finally { child.kill(); }
await new Promise(r => setTimeout(r, 400));
child = await startServer();
try {
  const login = await call('POST', '/auth/login', { platform: 'wx', code: 'tc-user', name: '审计甲' });
  const token = login.data.token;
  const craft = await call('POST', '/forge/craft', { templateId: cfg.equipment[0].id, requestId: 'tc12-craft' }, token);
  const uid = craft.data.state.save.player.inventory[0].uid;
  const ironBefore = craft.data.state.save.player.materials.iron;
  const e1 = await call('POST', '/forge/enhance', { equipUid: uid, requestId: 'tc12-enh' }, token);
  const e2 = await call('POST', '/forge/enhance', { equipUid: uid, requestId: 'tc12-enh' }, token);
  t('TC12淬炼幂等重发只结算一次', () => {
    assert(JSON.stringify(e1.data) === JSON.stringify(e2.data), '重发结果不一致');
    assert(e2.data.state.save.player.materials.iron === e1.data.state.save.player.materials.iron, '材料被重复扣');
    assert(e1.data.state.save.player.materials.iron < ironBefore, '首次淬炼未扣材料');
  });
} finally { child.kill(); }
await new Promise(r => setTimeout(r, 400));
// TC19 存档损坏回滚 .bak
fs.writeFileSync(dbFile, '{非法JSON!!!');
child = await startServer();
try {
  const health = await call('GET', '/health');
  t('TC19存档损坏回滚备份不丢号', () => assert(health.data.players >= 1, '回滚后玩家丢失 ' + JSON.stringify(health.data)));
} finally { child.kill(); }
console.log(`\n结果：${pass}过 / ${fail}败`);
process.exit(fail ? 1 : 0);
