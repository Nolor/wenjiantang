// 生成单文件演示版：同一套逻辑层内嵌，存档在浏览器本地。正式版走服务端权威结算。
import fs from 'node:fs';
const root = new URL('..', import.meta.url).pathname;
const cfg = fs.readFileSync(root + 'shared/config.json', 'utf8');
const strip = (src) => src
  .replace(/^import .*$/gm, '')
  .replace(/^export (function|const|let)/gm, '$1')
  .replace(/^export \{.*$/gm, '');
const engine = strip(fs.readFileSync(root + 'shared/engine.mjs', 'utf8'));
const service = strip(fs.readFileSync(root + 'shared/service.mjs', 'utf8'));
const css = fs.readFileSync(root + 'client/style.css', 'utf8');
const app = fs.readFileSync(root + 'client/app.js', 'utf8');
const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>问剑堂</title><link rel="icon" href="data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 100 100%27%3E%3Ctext y=%27.9em%27 font-size=%2790%27 fill=%27%23d8b36a%27%3E%E5%89%91%3C/text%3E%3C/svg%3E"><style>${css}</style></head><body>
<div id="toast"></div>
<main id="app"><p style="text-align:center;padding:40px">正在进入问剑堂…</p></main>
<nav class="tabs" style="display:none"><div>
<button data-tab="home" class="on">主城</button><button data-tab="cultivate">参悟</button><button data-tab="arena">论剑</button><button data-tab="forge">炼器</button><button data-tab="character">角色</button><button data-tab="quests">课业</button>
</div></nav>
<div class="modal" id="modal"><div class="sheet" id="sheet"></div></div>
<script>
const CFG = ${cfg};
${engine}
${service}
// 演示版适配层：与服务端共用逻辑层，存档存浏览器本地
let save = null, mirrors = {};
try { save = JSON.parse(localStorage.getItem('wjt_demo_save') || 'null'); } catch (e) {}
function persist() { localStorage.setItem('wjt_demo_save', JSON.stringify(save)); }
async function adapter(action, payload) {
  const now = Date.now();
  if (action === 'login') {
    if (!save || save.player.name === '无名剑修') {
      const name = await new Promise((resolve) => {
        const pool = ['听雨剑客', '青衫客', '归鸿', '寒江雪', '一剑霜寒', '夜行舟', '松下问童', '白鹭洲', '临渊', '破晓'];
        document.querySelector('#app').innerHTML = '<h1>问剑堂</h1><div class="sub">文字仙侠 · 吐纳参悟 · 论剑江湖</div><div class="card"><h2>先起个道号</h2><p class="muted">道号会显示在论剑榜和对手的因果簿里，起好再进堂。</p><input id="nameInput" maxlength="12" placeholder="输入道号（最多十二个字）" autocomplete="off"><div class="grid2" style="margin-top:12px"><button id="randomName">随机一个</button><button id="enterBtn" class="primary" disabled>进入问剑堂</button></div></div>';
        const input = document.querySelector('#nameInput'); const enter = document.querySelector('#enterBtn');
        input.addEventListener('input', () => { enter.disabled = !input.value.trim(); });
        document.querySelector('#randomName').onclick = () => { input.value = pool[Math.floor(Math.random() * pool.length)]; enter.disabled = false; };
        enter.onclick = () => { const v = input.value.trim().slice(0, 12); if (v) resolve(v); };
        input.focus();
      });
      if (!save) save = newSave(CFG, 'demo:local', 'wx', name, now); else save.player.name = name;
    }
    save.offline.lastLoginAt = now; persist();
    return { state: publicState(CFG, save, now) };
  }
  let result = {};
  if (action === 'offlineSettle') result = { offline: settleOffline(CFG, save, now) };
  else if (action === 'claimSupply') result = claimSupply(CFG, save, payload.slot, now);
  else if (action === 'usePill') result = usePill(CFG, save, now);
  else if (action === 'cultivate') result = cultivate(CFG, save, now);
  else if (action === 'allocate') result = allocateStats(CFG, save, payload, now);
  else if (action === 'resetStats') result = resetStats(CFG, save, now);
  else if (action === 'equipSkill') result = equipSkill(CFG, save, payload.slot, payload.skillId, now);
  else if (action === 'unlockSkill') result = unlockSkill(CFG, save, payload.skillId, now);
  else if (action === 'matchList') {
    if (payload.refresh) save.counters.matchRefresh += 1;
    const list = matchList(CFG, save, now, []);
    mirrors = {}; for (const m of list) mirrors[m.mirrorId] = m;
    result = { opponents: list.map(m => ({ mirrorId: m.mirrorId, name: m.name, level: m.level, realm: realmName(CFG, m.level), code: null, tier: m.tier, reputation: m.reputation, powerScore: m.derived.powerScore, stale: m.stale, isReal: !!m.sourcePlayerId })) };
  }
  else if (action === 'challenge') result = challenge(CFG, save, mirrors[payload.mirrorId], now);
  else if (action === 'rank') result = { rank: rankList(CFG, [save], now) };
  else if (action === 'craft') result = craft(CFG, save, payload.templateId, now);
  else if (action === 'enhance') result = enhance(CFG, save, payload.equipUid, now);
  else if (action === 'repair') result = repair(CFG, save, payload.equipUid, now);
  else if (action === 'dismantle') result = dismantle(CFG, save, payload.equipUid, now);
  else if (action === 'equipItem') result = equipItem(CFG, save, payload.uid, now);
  else if (action === 'unequipItem') result = unequipItem(CFG, save, payload.uid, now);
  else if (action === 'quests') { touch(CFG, save, now); result = { quests: questView(CFG, save) }; }
  else if (action === 'claimQuest') result = claimQuest(CFG, save, payload.questId, now);
  else throw new Error('未知操作');
  result.state = publicState(CFG, save, now);
  persist();
  return result;
}
</script>
<script>${app}</script>
<script>window.WJT_START(adapter, CFG);</script>
</body></html>`;
const out = process.argv[2] || root + 'client/demo.html';
fs.writeFileSync(out, html);
console.log('演示版已生成', out, Math.round(html.length / 1024) + 'KB');
