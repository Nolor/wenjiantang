// 《侠客行》客户端：只提交意图、渲染服务端（或演示版同逻辑层）返回的状态与战报。全中文界面。
(function () {
  let cfg = null, api = null, S = null, tab = 'home', forgeTab = 'craft', opponents = [], quests = null, rank = null, pendingAlloc = {}, selectedSlot = null;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const cnNum = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
  function floatText(t) { const d = document.createElement('div'); d.className = 'float'; d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), 1150); }
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.style.display = 'block'; setTimeout(() => t.style.display = 'none', 2600); }
  function matText(cost) { return Object.entries(cost || {}).map(([k, v]) => `${cfg.materialNames[k] || (k === 'pill' ? '聚神丹' : k === 'reputation' ? '剑望' : k)}×${v}`).join(' '); }
  function missingText(cost) { const m = Object.entries(cost || {}).filter(([k, v]) => (S.save.player.materials[k] || 0) < v).map(([k, v]) => `缺${cfg.materialNames[k] || k}${v - (S.save.player.materials[k] || 0)}`); return m.length ? m.join('、') : ''; }
  function canAfford(cost) { return Object.entries(cost || {}).every(([k, v]) => (S.save.player.materials[k] || 0) >= v); }
  async function act(action, payload, after) {
    try {
      const r = await api(action, payload || {});
      if (r.state) S = r.state;
      if (after) after(r);
      render();
      return r;
    } catch (e) { toast(e.message || '操作失败'); render(); return null; }
  }
  const EVENTS=[['山道遇老者赠茶','喝下','道谢离去'],['溪边捡到旧剑穗','系上','放回原处'],['夜闻钟声','静坐聆听','继续赶路'],['市集听闻秘闻','驻足细听','一笑而过'],['雨后彩虹','驻足观赏','趁晴赶路'],['樵夫指路','道谢','独自探路'],['古碑残字','拓印下来','默记于心'],['白鹤盘旋','仰头观看','低头前行'],['茶摊拼桌','闲聊几句','独自饮茶'],['落叶满径','扫开一条路','踏叶而行']];
  function maybeEvent(){ if(Math.random()>0.25) return; const e=EVENTS[Math.floor(Math.random()*EVENTS.length)]; showModal(`<h2>奇遇</h2><p>${e[0]}。</p><div class="grid2"><button class="primary" onclick="document.querySelector('#modal').classList.remove('open')">${e[1]}</button><button onclick="document.querySelector('#modal').classList.remove('open')">${e[2]}</button></div>`); }
  function header() {
    const p = S.save.player, st = S.save.stamina;
    const pct = Math.min(100, st.current / cfg.constants.STAMINA_MAX * 100);
    const nextIn = st.current >= cfg.constants.STAMINA_MAX ? '已满' : `下一点约${Math.max(1, Math.ceil((600000 - (Date.now() - st.lastTickAt) % 600000) / 60000))}分钟`;
    return `<div class="topbar"><div class="row" style="font-size:13px;color:#96835f"><span><b>${esc(p.name)}</b> · ${esc(S.realm)}</span><span class="num">心神 ${st.current}/${cfg.constants.STAMINA_MAX}${st.current > cfg.constants.STAMINA_MAX ? '溢出' : ''} · 战力 ${S.derived.powerScore}${p.pills ? ` · 聚神丹×${p.pills}` : ''}</span></div><div class="bar"><i style="width:${pct}%"></i></div>${p.pills ? '<button class="small" id="usePill">服用聚神丹（心神加二十）</button>' : ''}</div>`;
  }
  function viewHome() {
    const p = S.save.player, st = S.save.stamina, a = S.save.arena;
    const overflowFull = st.current >= cfg.constants.STAMINA_OVERFLOW_MAX;
    const supplyLabel = (slotName, claimed, open, openText) => claimed ? slotName + '补给已领'
      : !open ? slotName + '补给' + openText + '开领'
      : overflowFull ? '心神已溢出上限，先消耗再领'
      : st.current >= cfg.constants.STAMINA_MAX ? `领${slotName}补给（溢出至${Math.min(cfg.constants.STAMINA_OVERFLOW_MAX, st.current + 30)}）`
      : `领${slotName}补给（心神加三十）`;
    const noonBtn = supplyLabel('午间', st.supplyClaimed.noon, S.supplyWindow.noon, '十二点');
    const nightBtn = supplyLabel('晚间', st.supplyClaimed.night, S.supplyWindow.night, '十八点');
    const myReports = a.reports.slice(0, 3).map(r => `<div class="stat"><span>${r.win ? '胜' : '败'} ${esc(r.opponentName)}${r.isRanked ? '（排位）' : '（切磋）'}</span><span>剑望${r.reputationDelta >= 0 ? '加' : '减'}${Math.abs(r.reputationDelta)}</span></div>`).join('');
    const dayX = Math.max(1, Math.floor((Date.now() - (p.createdAt || Date.now())) / 86400000) + 1);
    const isNew = p.level === 1 && S.save.counters.cultivateToday === 0 && a.wins + a.losses === 0;
    const primaryGo = p.potentialPoints > 0 && p.level > 1 ? 'character' : 'cultivate';
    return `${header()}
    <h1>侠客行</h1><img src="/hero.webp" alt="侠客行" style="width:100%;border-radius:6px;margin:6px 0 4px">
    <div style="background:#fff8;border-left:4px solid #c67b5c;padding:12px 14px;line-height:1.9;margin:10px 0">雨停了，山道泥泞。你背着旧剑下山，茶摊上有人议论：昨夜论剑台，又有人一招败了守擂人。</div><div style="display:flex;gap:8px;flex-wrap:wrap;margin:8px 0"><button class="small" data-go="arena">上论剑台</button><button class="small" data-go="cultivate">回洞府吐纳</button><span class="tag">今日奇遇待触发</span></div><div style="display:flex;gap:8px;margin:14px 0">
<span class="pill"><svg class="ic"><use href="#i-jade"/></svg> 灵石 ${p.materials.jade ?? 0}</span><span class="pill"><svg class="ic"><use href="#i-rep"/></svg> 剑望 ${a.reputation ?? p.reputation}</span><span class="pill"><svg class="ic"><use href="#i-iron"/></svg> 精铁 ${p.materials.iron ?? 0}</span><span class="pill"><svg class="ic"><use href="#i-cold"/></svg> 寒髓 ${p.materials.coldIron ?? 0}</span></div>
<div class="row"><b style="font-size:19px">${esc(p.name)}</b><span class="muted">${esc(S.realm)} · 入江湖第${dayX}日</span></div>
<div class="bar" style="height:9px"><i style="width:${S.expNeed ? Math.min(100, p.exp / S.expNeed * 100) : 100}%"></i></div>
<p class="muted" style="margin:2px 0 14px">${S.expNeed ? `道行 ${p.exp}/${S.expNeed}` : '已炼虚圆满'} · 吐纳升境界，论剑赢材料。</p>
        <button class="primary" data-go="${primaryGo}">${primaryGo === 'character' ? `去加点（${p.potentialPoints}点待分配）` : '打坐吐纳'}</button>
    
    <div class="grid2" style="margin:4px 0 12px"><button data-go="forge">${p.level < 3 ? '炼器坊（3级开）' : '炼器坊'}</button><button data-go="quests">${p.level < 2 ? '课业（2级开）' : '课业领奖'}</button></div>
    
    <div class="card"><h2>每日补给</h2><div class="grid2">
      <button id="supplyNoon" ${st.supplyClaimed.noon || !S.supplyWindow.noon || overflowFull ? 'disabled' : ''}>${noonBtn}</button>
      <button id="supplyNight" ${st.supplyClaimed.night || !S.supplyWindow.night || overflowFull ? 'disabled' : ''}>${nightBtn}</button></div>
      ${st.current >= cfg.constants.STAMINA_MAX && !overflowFull ? '<div class="muted" style="margin-top:8px">心神已满，补给溢出保存（上限二百）。</div>' : ''}
      ${S.offlinePreview.exp > 0 ? `<div class="row" style="margin-top:12px"><span>洞府静修：道行加${S.offlinePreview.exp}${S.offlinePreview.capped ? '（已达上限）' : ''}</span><button class="small primary" id="offlineBtn">领取</button></div>` : '<div class="muted" style="margin-top:10px">离线积累道行，上限十二小时。</div>'}
    </div>
    <button id="rulesBtn" style="width:100%;border:none">玩法说明 · 排行奖励</button><div class="card"><h2>论剑实录（与你相关）</h2>
      ${myReports || '<div class="muted">暂无记录，去打第一场。</div>'}
    </div>`;
  }
  function viewCultivate() {
    const p = S.save.player, st = S.save.stamina;
    const wit = S.derived.effectiveStats.wit;
    const gain = Math.floor((cfg.constants.CULTIVATE_BASE_A + cfg.constants.CULTIVATE_BASE_B * p.level) * (1 + wit * cfg.constants.CULTIVATE_WIT_FACTOR));
    const pct = S.expNeed ? Math.min(100, p.exp / S.expNeed * 100) : 100;
    const remain = S.expNeed ? S.expNeed - p.exp : 0;
    const gainNote = !S.expNeed ? '已炼虚圆满，吐纳不再增加道行。'
      : gain > remain ? `本层还差道行${remain}，这次预计加${gain}，超出部分自动带入下一层，一点不浪费。`
      : `这次预计道行加${gain}，吐纳后本层道行 ${p.exp + gain} / ${S.expNeed}。`;
    const fullIn = st.current >= cfg.constants.STAMINA_MAX ? '心神已满' : `心神恢复满还需约${(cfg.constants.STAMINA_MAX - st.current) * 10}分钟`;
    return `${header()}<p class="muted" style="margin:4px 0 10px">这页打坐吐纳：花心神换道行，升境界。</p>
    ${p.potentialPoints > 0 ? `<button data-go="character" style="width:100%;margin-bottom:12px">有 ${p.potentialPoints} 点可分配点数，去加点 →</button>` : ''}
    <img src="/cultivate.webp" alt="闭关参悟" style="width:100%;border-radius:6px"><p class="story">盘膝坐下，呼吸渐缓。<br>灵气自百会而入，走完一周天。</p><div class="card">
      <div class="row"><span>${esc(S.realm)}</span><span class="num">${S.expNeed ? `道行 ${p.exp} / ${S.expNeed}` : '已炼虚圆满'}</span></div>
      <div class="bar exp"><i style="width:${pct}%"></i></div>
      <p class="muted">打坐吐纳一次耗心神二十。${gainNote}材料去论剑台赢。</p>
      <button class="primary bigbtn" id="cultivateBtn" style="width:100%" ${st.current < 20 ? 'disabled' : ''}>${st.current < 20 ? `心神不足，还差${20 - st.current}点，约${(20 - st.current) * 10}分钟恢复，先去课业领奖或看论剑实录` : '打坐吐纳（耗心神二十）'}</button>
    </div>
    <div class="card"><h2>今日修行</h2>
      <div class="stat"><span>今日已吐纳</span><span>${S.save.counters.cultivateToday} 次</span></div>
      <div class="stat"><span>修炼速度</span><span>${wit}（越高吐纳道行越多）</span></div>
      <div class="stat"><span><svg class="ic"><use href="#i-heart"/></svg> 心神</span><span>${st.current} / ${cfg.constants.STAMINA_MAX} · ${fullIn}</span></div>
      <div class="stat"><span>洞府静修</span><span>${S.offlinePreview.exp > 0 ? `可领道行${S.offlinePreview.exp}，回主城领取` : '离线积累道行，上限十二小时'}</span></div>
    </div>
    <div class="card"><h2>接下来</h2>
      <div class="grid2">
        <button class="bigbtn" data-go="arena">论剑赢材料</button>
        <button class="bigbtn" data-go="forge">炼器坊</button>
      </div>
      <div class="muted" style="margin-top:10px">吐纳升境，论剑赢材料。</div>
    </div>`;
  }
  function viewArena() {
    const p = S.save.player, a = S.save.arena;
    const myPower = S.derived.powerScore;
    const sorted = [...opponents].sort((x, y) => x.powerScore - y.powerScore);
    const opp = sorted.map((o, i) => {
      const ratio = o.powerScore / Math.max(1, myPower);
      const hint = ratio <= 0.9 ? '<span class="hint-good">胜算较高</span>' : ratio <= 1.1 ? '<span class="hint-even">势均力敌</span>' : ratio <= 1.3 ? '<span class="hint-hard">略强于你，谨慎</span>' : '<span class="hint-hard">强敌，新手慎打</span>';
      const recommend = i === 0 && ratio <= 1.1;
      return `<div class="card"><div><b>${esc(o.name)}</b> <span class="tag">${o.isReal ? '真人镜像' : '宗门影子'}</span><span class="tag">${cfg.arenaTiers[o.tier].name}档</span>${o.stale ? '<span class="tag">闭关中</span>' : ''}${recommend ? '<span class="tag tag-rec">推荐先打</span>' : i === 0 ? '<span class="tag">最弱对手</span>' : ''}</div>
      <div class="row" style="margin-top:6px"><span class="muted num">${esc(o.realm || '')} ${o.level}级${o.code ? ' · ' + o.code : ''} · 战力 ${o.powerScore}（你 ${myPower}）· 剑望 ${o.reputation}</span>${hint}</div>
      <button class="${recommend ? 'primary' : ''}" style="width:100%;margin-top:10px" data-challenge="${esc(o.mirrorId)}" ${S.save.stamina.current < 10 ? 'disabled' : ''}>挑战（耗心神十）</button></div>`;
    }).join('');
    const revenge = a.revengeList.length ? `<div class="card"><h2>因果簿</h2>${a.revengeList.map(r => `<div class="row"><span>${esc(r.name || '道友')} 曾胜你镜像</span><button class="small" data-challenge="${esc(r.mirrorId)}" ${S.save.stamina.current < 10 ? 'disabled' : ''}>复仇（耗心神十）</button></div>`).join('')}<div class="muted">复仇胜额外剑望加五；被挑战的镜像不扣任何东西。</div></div>` : '';
    const reports = a.reports.slice(0, 8).map((r, i) => `<div class="stat"><span>${r.win ? '胜' : '败'} ${esc(r.opponentName)}${r.isRanked ? '（排位）' : '（切磋）'}</span><button class="small" data-report="${i}">看战报</button></div>`).join('');
    const rankHtml = rank ? `<div class="card"><h2>论剑榜</h2>${rank.slice(0, 20).map((r, i) => `<div class="stat"><span>第${i + 1}名 ${esc(r.name)}${r.code ? ' · ' + r.code : ''}<div class="muted">${esc(r.realm || '')} ${r.level}级${r.title ? ' · ' + esc(r.title) : ''} · ${r.wins}胜</div></span><span>剑望 ${r.reputation}</span></div>`).join('') || '<div class="muted">榜上暂无他人</div>'}</div>` : '';
    return `${header()}<p class="muted" style="margin:4px 0 10px">这页打架：赢材料和剑望，输也有保底。</p>${p.potentialPoints >= 5 ? `<button data-go="character" style="width:100%;margin-bottom:12px">有 ${p.potentialPoints} 点可分配点数，先加点再打 →</button>` : ''}<div class="card"><img src="/arena.webp" alt="论剑台" style="width:100%;border-radius:6px"><h2 style="margin-top:14px">论剑台</h2>
      <div class="stat"><span>剑望</span><span>${p.reputation}</span></div>
      <div class="stat"><span>今日排位</span><span>${a.challengesToday} / ${cfg.constants.RANKED_FREE_PER_DAY} 场</span></div>
      <div class="stat"><span>战绩</span><span>${a.wins} 胜 ${a.losses} 负</span></div>
      <p class="muted">胜得剑望与材料，败有保底。</p><details><summary class="muted">收益详情</summary><p class="muted">胜剑望加十五，胜更高者再加五，复仇再加五；材料按档掉落，新手档精铁二至三，另有概率寒髓、灵石。败保底精铁一，剑望至多减五。已装备法器每场器蕴减一。</p></details>
      <button id="refreshMatch" style="margin-top:8px">换一批对手（免费）</button>
      <button id="showRank" style="margin-top:8px">论剑榜</button></div>
      ${opponents.length && sorted.every(o => o.powerScore > myPower * 1.2) ? '<div class="card"><b>这批对手都比你强不少</b><div class="muted">建议先加点或炼器提升战力，或换一批；宗门影子也会刷出势均力敌的。</div><button class="primary" id="refreshMatch2" style="margin-top:8px">换一批对手（免费）</button></div>' : ''}
      ${opp || '<div class="card muted">正在匹配对手…</div>'}${revenge}
      <div class="card"><h2>你的战报</h2>${reports || '<div class="muted">还没有论剑记录</div>'}</div>${rankHtml}`;
  }
  function equipName(eq) { const t = cfg.equipment.find(e => e.id === eq.templateId); return t ? t.name : eq.templateId; }
  function affixText(eq) { return (eq.affixes || []).map(a => `${a.name}${a.type === 'crit' ? '暴击加' + Math.round(a.value * 100) + '%' : a.type === 'stat_random' ? cfg.statNames[a.stat] + '加' + a.value : (cfg.derivedNames[a.type] || a.type) + '加' + a.value}`).join(' · '); }
  function viewForge() {
    const p = S.save.player;
    const tabs = [['craft', '炼器'], ['enhance', '淬炼'], ['repair', '温养'], ['dismantle', '熔炼']];
    let body = '';
    if (forgeTab === 'craft') {
      const sorted = [...cfg.equipment].sort((a, b) => (canAfford(b.recipe) ? 1 : 0) - (canAfford(a.recipe) ? 1 : 0));
      let lastSlot = '';
      body = sorted.map(t => {
        const head = t.slot !== lastSlot ? `<div class="muted" style="margin:4px 0 8px">${cfg.slotNames[t.slot]}</div>` : '';
        lastSlot = t.slot;
        const miss = missingText(t.recipe);
        return head + `<div class="card"><div><b class="q-${t.quality}">${t.name}</b> <span class="tag">${cfg.qualityNames[t.quality]}</span><span class="tag">${cfg.slotNames[t.slot]}</span>
        <div class="muted">${Object.entries(t.stats).map(([k, v]) => (cfg.derivedNames[k] || cfg.statNames[k]) + (v >= 0 ? '加' : '减') + Math.abs(v)).join(' · ')} · 器蕴 ${t.durability}</div>
        <div class="muted">配方：${matText(t.recipe)}${miss ? ` · <span class="hint-hard">${miss}</span>` : ' · 材料齐全'}</div></div>
        <button style="width:100%;margin-top:10px" class="${miss ? '' : 'primary'}" data-craft="${t.id}" ${miss ? 'disabled' : ''}>${miss ? '炼器（' + miss + '）' : '炼器'}</button></div>`;
      }).join('');
    } else {
      const list = p.inventory;
      body = list.length ? list.map(eq => {
        const next = eq.enhanceLevel + 1;
        const row = next <= 10 ? cfg.enhanceTable[next] : null;
        const rate = row ? Math.min(1, row.rate + (eq.pityCounter >= 3 ? 0.15 : 0)) : 0;
        const tpl = cfg.equipment.find(e => e.id === eq.templateId);
        const back = tpl ? Object.entries(tpl.recipe).map(([k, v]) => [k, Math.floor(v * cfg.constants.DISMANTLE_RATE)]).filter(([, v]) => v > 0) : [];
        const repairMiss = missingText(cfg.repairCost[eq.quality]);
        const enhanceMiss = row ? missingText(row.cost) : '';
        let action = '';
        if (forgeTab === 'enhance') action = row
          ? `<div class="muted">淬炼至${cnNum[next]}重：成功率${Math.round(rate * 100)}%${eq.pityCounter >= 3 ? '（含连败保底）' : ''} · 耗${matText(row.cost)}${enhanceMiss ? ` · <span class="hint-hard">${enhanceMiss}</span>` : ''}${next >= 7 ? ' · 失败可能退落一重并崩散器纹' : ' · 失败不降级'}</div>
             <div class="grid2" style="margin-top:10px"><button data-equip="${eq.uid}">${eq.equipped ? '卸下' : '装备'}</button>
             <button class="${enhanceMiss ? '' : 'primary'}" data-enhance="${eq.uid}" ${enhanceMiss ? 'disabled' : ''}>${enhanceMiss ? '淬炼（' + enhanceMiss + '）' : '淬炼'}</button></div>`
          : '<div class="muted">已十重圆满</div>';
        else if (forgeTab === 'repair') action = eq.durability >= eq.maxDurability
          ? '<div class="muted">器蕴已满，无需温养</div>'
          : `<div class="muted">温养费用：${matText(cfg.repairCost[eq.quality])}，器蕴恢复至满${repairMiss ? ` · <span class="hint-hard">${repairMiss}</span>` : ''}</div>
             <button style="width:100%;margin-top:10px" class="${repairMiss ? '' : 'primary'}" data-repair="${eq.uid}" ${repairMiss ? 'disabled' : ''}>${repairMiss ? '温养（' + repairMiss + '）' : '温养（' + matText(cfg.repairCost[eq.quality]) + '）'}</button>`;
        else action = `<div class="muted">熔炼实际返还：${back.length ? back.map(([k, v]) => cfg.materialNames[k] + '×' + v).join(' ') : '无（材料太少）'}${eq.equipped ? ' · 已装备，熔炼会自动卸下' : ''}</div>
             <button style="width:100%;margin-top:10px" data-dismantle="${eq.uid}">熔炼（返还${back.length ? back.map(([k, v]) => cfg.materialNames[k] + v).join('、') : '无'}）</button>`;
        return `<div class="card ${eq.durability <= 0 ? 'dead' : ''}"><div><b class="q-${eq.quality}">${equipName(eq)}</b> <span class="tag">${cfg.qualityNames[eq.quality]}</span>${eq.equipped ? '<span class="tag">已装备</span>' : ''}
        <div class="muted">淬炼${eq.enhanceLevel ? cnNum[eq.enhanceLevel] + '重' : '未淬炼'} · 器蕴 ${eq.durability}/${eq.maxDurability}${eq.durability <= 0 ? ' · <span class="hint-hard">器蕴耗尽，属性失效，去温养</span>' : ''}</div>
        ${eq.affixes.length ? `<div class="muted">器纹：${affixText(eq)}</div>` : ''}</div>${action}</div>`;
      }).join('') : '<div class="card muted">还没有装备，先去论剑赢些材料，炼第一把剑。</div>';
    }
    return `${header()}<p class="muted" style="margin:4px 0 10px">这页铸剑强化：材料从论剑来。</p><div class="card"><img src="/forge.webp" alt="炼器坊" style="width:100%;border-radius:6px"><h2 style="margin-top:14px">炼器坊</h2>
      <div class="muted">材料只产自论剑台，胜场掉落、败场保底精铁一。</div>
      <div class="stat"><span>材料</span><span>${Object.entries(p.materials).map(([k, v]) => cfg.materialNames[k] + ' ' + v).join(' · ')}</span></div>
      <button data-go="arena" style="margin-top:8px">去论剑赢材料（耗心神十）</button></div>
    <div class="seg4">${tabs.map(([k, label]) => `<button data-forgetab="${k}" class="${forgeTab === k ? 'on' : ''}">${label}</button>`).join('')}</div>${body}`;
  }
  function viewCharacter() {
    const p = S.save.player, d = S.derived;
    const pendingTotal = Object.values(pendingAlloc).reduce((a, b) => a + b, 0);
    const statDesc = { con: '气血', str: '攻伐', end: '护体', agi: '遁速', wit: '蓝耗与吐纳' };
    const stats = Object.keys(cfg.statNames).map(k => `<div class="stat"><span>${cfg.statNames[k]} ${p.baseStats[k]}${pendingAlloc[k] ? ' +' + pendingAlloc[k] : ''} <span class="muted">上限${S.statCap} · 主${statDesc[k]}</span></span>
      <span><button class="small" data-alloc="${k}|-1" ${pendingAlloc[k] ? '' : 'disabled'}>减</button> <button class="small" data-alloc="${k}|1" ${p.potentialPoints - pendingTotal > 0 && p.baseStats[k] + (pendingAlloc[k] || 0) < S.statCap ? '' : 'disabled'}>加</button></span></div>`).join('');
    const slots = p.skillSlots.map((id, i) => {
      const locked = p.level < cfg.constants.SKILL_SLOT_UNLOCK_LEVELS[i];
      const skill = cfg.skills.find(s => s.id === id);
      return `<button data-slot="${i}" ${locked ? 'disabled' : ''} style="width:100%;margin-bottom:8px;text-align:left">${locked ? `功法栏${cnNum[i + 1]}：${cfg.constants.SKILL_SLOT_UNLOCK_LEVELS[i]}级解锁` : `功法栏${cnNum[i + 1]}：${skill ? skill.name + '（' + skill.gradeTag + '）' : '空，点此选择'}`}</button>`;
    }).join('');
    const picker = selectedSlot !== null ? `<div class="card"><h2>为功法栏${cnNum[selectedSlot + 1]}选择功法</h2>
      ${cfg.skills.map(s => {
        const unlocked = p.unlockedSkills.includes(s.id);
        const cond = s.unlock.level ? `${s.unlock.level}级解锁` : `剑望${s.unlock.reputation}兑换`;
        const equippedHere = p.skillSlots[selectedSlot] === s.id;
        const equippedElse = p.skillSlots.includes(s.id) && !equippedHere;
        return `<div class="stat"><span><b>${s.name}</b> <span class="tag">${s.gradeTag}</span>${equippedHere ? '<span class="tag tag-rec">已装备</span>' : equippedElse ? '<span class="tag">其他栏已装备</span>' : ''}<div class="muted">${s.desc} · 蓝耗${s.mpCost}</div></span>
        ${unlocked ? `<button class="small" data-pickskill="${s.id}" ${equippedHere ? 'disabled' : ''}>${equippedHere ? '已装备' : '装备'}</button>` : s.unlock.reputation ? `<button class="small" data-unlock="${s.id}" ${p.reputation >= s.unlock.reputation ? '' : 'disabled'}>${p.reputation >= s.unlock.reputation ? cond : `剑望${p.reputation}/${s.unlock.reputation}，还差${s.unlock.reputation - p.reputation}`}</button>` : `<span class="muted">${cond}</span>`}</div>`;
      }).join('')}<div class="grid2"><button class="small" data-pickskill="">卸下此栏</button><button class="small" id="closePicker">收起</button></div></div>` : '';
    const equips = p.inventory.filter(e => e.equipped).map(eq => `<div class="stat ${eq.durability <= 0 ? 'dead' : ''}"><span class="q-${eq.quality}">${equipName(eq)}</span><span>${eq.enhanceLevel ? cnNum[eq.enhanceLevel] + '重 · ' : ''}器蕴 ${eq.durability}/${eq.maxDurability}${eq.durability <= 0 ? ' · 属性失效，去炼器温养' : ''}</span></div>`).join('');
    return `${header()}<p class="muted" style="margin:4px 0 10px">这页加点选功法：决定你打架强不强。</p><div class="card"><h2>加点</h2>
      <div class="muted">可分配点数剩余 ${p.potentialPoints - pendingTotal} 点${pendingTotal ? `（待保存 ${pendingTotal} 点）` : ''}</div>${stats}
      <div class="grid2" style="margin-top:10px"><button class="primary" id="saveAlloc" ${pendingTotal ? '' : 'disabled'}>${pendingTotal ? `保存加点（${pendingTotal}点）` : '保存加点'}</button>
      <button id="resetStats" ${p.resetCountToday ? 'disabled' : ''}>${p.resetCountToday ? '今日已重置加点' : '重置加点（免费）'}</button></div></div>
    <div class="card"><h2>战斗属性${pendingTotal ? '（加点预览）' : ''}</h2>
      ${Object.keys(cfg.derivedNames).map(k => {
        const delta = { hp: (pendingAlloc.con || 0) * 12, atk: (pendingAlloc.str || 0) * 2, def: Math.round((pendingAlloc.end || 0) * 1.5), spd: pendingAlloc.agi || 0, mp: (pendingAlloc.wit || 0) * 5 }[k] || 0;
        return `<div class="stat"><span>${cfg.derivedNames[k]}</span><span>${d[k]}${delta ? ` <span class="hint-good">→ ${d[k] + delta}</span>` : ''}</span></div>`;
      }).join('')}
      <div class="stat"><span>暴击率</span><span>${Math.round(d.critRate * 100)}%</span></div>
      <div class="stat"><span>战力评分</span><span>${d.powerScore}</span></div></div>
    <div class="card"><h2>功法栏</h2>${slots}</div>${picker}
    <div class="card"><h2>已装备</h2>${equips || '<div class="muted">还没有装备，去炼器坊炼一件。</div>'}</div>`;
  }
  function viewQuests() {
    if (!quests) return `${header()}<div class="card muted">课业加载中…</div>`;
    const howTo = { cultivate: ['去参悟打坐吐纳', 'cultivate'], arena: ['去论剑台挑战', 'arena'], forge: ['去炼器坊炼器/淬炼', 'forge'], rankedWins: ['去论剑台赢排位', 'arena'], allDaily: ['完成上面三项每日课业', 'quests'] };
    const list = (arr, title) => `<div class="card"><h2>${title}</h2>${arr.map(q => {
      const how = howTo[q.counter] || ['去完成', 'home'];
      return `<div class="stat"><span><b>${q.name}</b> <span class="muted">${Math.min(q.progress, q.target)}/${q.target} · 奖励${matText(q.reward)}${q.done || q.claimed ? '' : ' · ' + how[0]}</span></span>
      ${q.claimed ? '<span class="muted">已领取</span>' : q.done ? `<button class="small primary" data-claim="${q.id}">领取</button>` : `<button class="small" data-go="${how[1]}">去做</button>`}</div>`;
    }).join('')}</div>`;
    return `${header()}<p class="muted" style="margin:4px 0 10px">这页做任务领奖励，每天刷新。</p>${list(quests.daily, '修行课业（每日）')}${list(quests.weekly, '宗门功课（每周）')}
    <div class="card muted">周日晚十点大比结算，跨天奖励作废。</div>`;
  }
  let lastFocus = null;
  function showModal(html) { lastFocus = document.activeElement; $('#sheet').innerHTML = html + '<button style="width:100%;margin-top:14px" id="closeModal">关闭</button>'; $('#modal').classList.add('open'); const close = () => { $('#modal').classList.remove('open'); if (lastFocus && lastFocus.focus) lastFocus.focus(); }; $('#closeModal').onclick = close; $('#modal').onclick = (e) => { if (e.target.id === 'modal') close(); }; document.onkeydown = (e) => { if (e.key === 'Escape') close(); }; $('#closeModal').focus(); }
  function showReport(report) { setTimeout(() => document.querySelectorAll('.ev').forEach((el, i) => setTimeout(() => el.classList.add('show'), 260 * (i + 1))), 60);
    const loot = Object.keys(report.loot || {}).length ? matText(report.loot) : '无';
    showModal(`<div class="${report.win ? 'win' : 'lose'}">${report.win ? '论剑得胜' : '论剑落败'}</div>
      <div class="muted">对手 ${esc(report.opponentName)} · ${report.isRanked ? '排位' : '切磋'} · 掉落 ${loot} · 剑望${report.reputationDelta >= 0 ? '加' : '减'}${Math.abs(report.reputationDelta)}${report.durabilityCost ? ' · 已装备法器器蕴减一' : ''}</div>
      <button class="primary" style="width:100%;margin-top:10px" id="againBtn">再战一场（耗心神十）</button>
      <button class="small" onclick="document.querySelectorAll('.ev').forEach(e=>e.classList.add('show'))">跳过</button><div style="margin-top:8px">${report.rounds.map(e => `<div class="ev"><span class="muted">${e.round}</span> ${esc(e.text)}${e.crit ? ' <b>暴击</b>' : ''} <span class="muted">你${e.actor === 'A' ? e.actorHp : e.targetHp} · 敌${e.actor === 'A' ? e.targetHp : e.actorHp}</span></div>`).join('')}</div>`);
  }
  function bindAgain() { const b = document.querySelector('#againBtn'); if (b) b.onclick = async () => { document.querySelector('#modal').classList.remove('open'); tab = 'arena'; const r = await api('matchList', { refresh: true }); opponents = r.opponents; if (r.state) S = r.state; render(); window.scrollTo(0, 0); }; }
  function levelUpModal(ups) {
    if (!ups || !ups.length) return;
    const last = ups[ups.length - 1];
    showModal(`<h2>${esc(last.realm)}</h2><p>${esc(last.text || '境界精进，可分配点数增加。')}</p><p class="muted">已升至${last.level}级，可分配点数待分配。</p><button class="primary" style="width:100%" id="goAllocate">去角色页加点</button>`);
    const b = document.querySelector('#goAllocate'); if (b) b.onclick = () => { document.querySelector('#modal').classList.remove('open'); go('character'); };
  }
  function render() {
    if (!S) return;
    const views = { home: viewHome, cultivate: viewCultivate, arena: viewArena, forge: viewForge, character: viewCharacter, quests: viewQuests };
    $('#app').innerHTML = views[tab]();
    document.querySelector('.tabs').style.display = 'flex';
    const unlock = { forge: 3, quests: 2 };
    document.querySelectorAll('.tabs button').forEach(b => { b.classList.toggle('on', b.dataset.tab === tab); const need = unlock[b.dataset.tab]; const locked = need && S.save.player.level < need; b.style.opacity = locked ? .45 : 1; b.title = locked ? need + '级开启' : ''; });
    bind();
  }
  function bind() {
    document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { const need = { forge: 3, quests: 2 }[b.dataset.go]; if (need && S.save.player.level < need) return toast(need + '级开启，先吐纳升境界'); go(b.dataset.go); });
    const on = (sel, fn) => { const el = $(sel); if (el) el.onclick = fn; };
    on('#rulesBtn', () => showModal('<h2>玩法说明</h2><p>吐纳升境界，论剑赢材料炼剑，再回去打更强的人。</p><p>心神是行动力，午晚有补给。每日前五场排位涨剑望，周日晚十点按剑望排名发奖。</p><p>输了也有保底材料，连败有加成。</p>'));
    on('#usePill', () => act('usePill', {}, () => toast('心神已补')));
    on('#supplyNoon', () => act('claimSupply', { slot: 'noon' }, () => toast('午间补给已领')));
    on('#supplyNight', () => act('claimSupply', { slot: 'night' }, () => toast('晚间补给已领')));
    on('#offlineBtn', () => act('offlineSettle', {}, r => { toast(`洞府静修道行加${r.offline.exp}`); levelUpModal(r.offline.levelUps); }));
    on('#cultivateBtn', () => {
      const btn = document.querySelector('#cultivateBtn');
      let done = false;
      const finish = () => { if (done) return; done = true; act('cultivate', {}, r => { floatText(`道行 +${r.exp}`); if(r.levelUps&&r.levelUps.length)levelUpModal(r.levelUps); else setTimeout(maybeEvent,600); }); };
      btn.disabled = true; btn.textContent = '运功中…点此跳过';
      btn.onclick = finish;
      setTimeout(finish, 3000);
    });
    on('#refreshMatch2', async () => { const r = await act('matchList', { refresh: true }); if (r) opponents = r.opponents; render(); });
    on('#refreshMatch', async () => { const r = await act('matchList', { refresh: true }); if (r) opponents = r.opponents; render(); });
    on('#showRank', async () => { const r = await act('rank', {}); if (r) rank = r.rank; render(); });
    document.querySelectorAll('[data-challenge]').forEach(b => b.onclick = async () => {
      const r = await act('challenge', { mirrorId: b.dataset.challenge });
      if (r && r.report) { showReport(r.report); bindAgain(); }
    });
    document.querySelectorAll('[data-report]').forEach(b => b.onclick = () => { showReport(S.save.arena.reports[Number(b.dataset.report)]); bindAgain(); });
    document.querySelectorAll('[data-forgetab]').forEach(b => b.onclick = () => { forgeTab = b.dataset.forgetab; render(); });
    document.querySelectorAll('[data-craft]').forEach(b => b.onclick = () => act('craft', { templateId: b.dataset.craft }, () => { toast('炼器成功'); forgeTab = 'enhance'; }));
    document.querySelectorAll('[data-enhance]').forEach(b => b.onclick = () => act('enhance', { equipUid: b.dataset.enhance }, r => toast(r.result === 'success' ? '淬炼成功' : r.clearedAffix ? '淬炼失败，一道器纹崩散' : r.downgraded ? '淬炼失败，退落一重' : '淬炼失败，材料已耗')));
    document.querySelectorAll('[data-repair]').forEach(b => b.onclick = () => act('repair', { equipUid: b.dataset.repair }, () => toast('温养完成，器蕴已满')));
    document.querySelectorAll('[data-dismantle]').forEach(b => b.onclick = () => { if (confirm('熔炼这件装备？返还三成材料。')) act('dismantle', { equipUid: b.dataset.dismantle }, r => toast('熔炼返还 ' + matText(r.returned))); });
    document.querySelectorAll('[data-equip]').forEach(b => b.onclick = () => {
      const eq = S.save.player.inventory.find(e => e.uid === b.dataset.equip);
      act(eq && eq.equipped ? 'unequipItem' : 'equipItem', { uid: b.dataset.equip }, () => toast('已更新装备'));
    });
    document.querySelectorAll('[data-alloc]').forEach(b => b.onclick = () => {
      const [k, d] = b.dataset.alloc.split('|');
      pendingAlloc[k] = Math.max(0, (pendingAlloc[k] || 0) + Number(d));
      render();
    });
    on('#closePicker', () => { selectedSlot = null; render(); });
    on('#saveAlloc', () => act('allocate', pendingAlloc, () => { pendingAlloc = {}; toast('加点已生效，论剑镜像已更新'); }));
    on('#resetStats', () => { if (confirm('重置加点？可分配点数全额返还。')) act('resetStats', {}, r => toast(`返还可分配点数${r.returned}点`)); });
    document.querySelectorAll('[data-slot]').forEach(b => b.onclick = () => { selectedSlot = Number(b.dataset.slot); render(); });
    document.querySelectorAll('[data-pickskill]').forEach(b => b.onclick = () => act('equipSkill', { slot: selectedSlot, skillId: b.dataset.pickskill || null }, () => { selectedSlot = null; toast('功法已更新'); }));
    document.querySelectorAll('[data-unlock]').forEach(b => b.onclick = () => act('unlockSkill', { skillId: b.dataset.unlock }, () => toast('功法已解锁')));
    document.querySelectorAll('[data-claim]').forEach(b => b.onclick = async () => {
      await act('claimQuest', { questId: b.dataset.claim }, () => toast('课业奖励已领取'));
      const r = await api('quests', {}); quests = r.quests; render();
    });
  }
  async function go(next) {
    tab = next; render(); window.scrollTo(0, 0);
    if (next === 'arena' && !opponents.length) { const r = await api('matchList', {}); opponents = r.opponents; if (r.state) S = r.state; render(); }
    if (next === 'quests') { const r = await api('quests', {}); quests = r.quests; if (r.state) S = r.state; render(); }
  }
  window.WJT_START = async function (adapter, config) {
    api = adapter; cfg = config;
    document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => { const need = { forge: 3, quests: 2 }[b.dataset.tab]; if (need && S.save.player.level < need) return toast(need + '级开启，先吐纳升境界'); go(b.dataset.tab); });
    const r = await api('login', {});
    S = r.state; render();
    if (S.offlinePreview && S.offlinePreview.exp > 0) {
      showModal(`<h2>洞府静修</h2><p>你离线静修了${S.offlinePreview.minutes}分钟，道行加${S.offlinePreview.exp}${S.offlinePreview.capped ? '（已达十二小时上限）' : ''}。</p><button class="primary" style="width:100%" id="claimOffline">领取</button>`);
      $('#claimOffline').onclick = async () => { $('#modal').classList.remove('open'); await act('offlineSettle', {}, x => levelUpModal(x.offline.levelUps)); };
    }
  };
})();
