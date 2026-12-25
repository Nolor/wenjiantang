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
<title>问剑堂</title><style>${css}</style></head><body>
<div id="toast"></div>
<main id="app"><p style="text-align:center;padding:40px">正在进入问剑堂…</p></main>
<nav class="tabs"><div>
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
    if (!save) save = newSave(CFG, 'demo:local', 'wx', '无名剑修', now);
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
    result = { opponents: list.map(m => ({ mirrorId: m.mirrorId, name: m.name, level: m.level, tier: m.tier, reputation: m.reputation, powerScore: m.derived.powerScore, stale: m.stale })) };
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
