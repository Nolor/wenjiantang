// 《问剑堂》服务端权威逻辑层：所有发奖/消耗在此结算，客户端只提交意图。
// server 负责持久化与幂等缓存；浏览器演示版用 localStorage 包装同一套逻辑。
import { makeRng, hashSeed, randInt, expNeed, realmName, statCap, derivedStats, battle, rollAffixes, rollLoot } from './engine.mjs';

export function beijingParts(now) {
  const d = new Date(now + 8 * 3600 * 1000);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: d.getUTCHours(), min: d.getUTCMinutes(), dow: d.getUTCDay() };
}
export function gameDate(cfg, now) {
  const shifted = now + 8 * 3600 * 1000 - cfg.constants.DAILY_RESET_HOUR * 3600 * 1000;
  const d = new Date(shifted);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}
export function weekKey(cfg, now) {
  // 周一 05:00（UTC+8）为周界
  const gd = gameDate(cfg, now);
  const d = new Date(gd + 'T00:00:00Z');
  const dow = d.getUTCDay(); // 0周日
  const diff = dow === 0 ? 6 : dow - 1;
  d.setUTCDate(d.getUTCDate() - diff);
  return d.toISOString().slice(0, 10);
}
let uidCounter = 0;
export function newUid(prefix, now) { uidCounter += 1; return `${prefix}_${now.toString(36)}_${uidCounter}_${Math.floor(Math.random() * 1e6).toString(36)}`; }

export function newSave(cfg, playerId, platform, name, now) {
  const save = {
    saveVersion: cfg.saveVersion, balanceVersion: cfg.balanceVersion, battleVersion: cfg.battleVersion,
    playerId, platform, updatedAt: now, checksum: '',
    player: {
      name: name || '无名剑修', level: 1, exp: 0, potentialPoints: cfg.constants.POINTS_PER_LEVEL,
      baseStats: { con: 5, str: 5, end: 5, agi: 5, wit: 5 },
      skillSlots: ['S01', null, null, null], unlockedSkills: ['S01'],
      equipSlots: { weapon: null, armor: null, shoes: null, accessory: null },
      inventory: [], materials: { iron: 0, coldIron: 0, darkIron: 0, jade: 0 },
      pills: 0, reputation: 0, resetCountToday: 0, title: null, titleExpireAt: 0, createdAt: now,
    },
    stamina: { current: cfg.constants.STAMINA_MAX, lastTickAt: now, supplyClaimed: { noon: false, night: false }, gameDate: gameDate(cfg, now) },
    arena: { wins: 0, losses: 0, challengesToday: 0, sparringToday: 0, revengeList: [], weeklyRank: null, opponentCounts: {}, arenaWeek: 0, reports: [] },
    quests: { daily: { cultivate: 0, arena: 0, forge: 0, claimed: [] }, weekly: { arena: 0, rankedWins: 0, cultivate: 0, claimed: [] }, weekKey: weekKey(cfg, now) },
    offline: { lastSettleAt: now, lastLoginAt: now, pendingExp: 0 },
    counters: { cultivateToday: 0, matchRefresh: 0 },
  };
  save.checksum = checksum(save);
  return save;
}
export function checksum(save) {
  const copy = { ...save, checksum: '' };
  return hashSeed(JSON.stringify(copy)).toString(16);
}
function err(msg) { const e = new Error(msg); e.isGameError = true; return e; }
export function touch(cfg, save, now) {
  // 每日/每周重置 + 心神恢复，任何行动前调用（服务端时间权威，改客户端时间无效）
  const gd = gameDate(cfg, now);
  if (save.stamina.gameDate !== gd) {
    save.stamina.gameDate = gd;
    save.stamina.supplyClaimed = { noon: false, night: false };
    save.arena.challengesToday = 0; save.arena.sparringToday = 0; save.arena.opponentCounts = {};
    save.player.resetCountToday = 0;
    save.quests.daily = { cultivate: 0, arena: 0, forge: 0, claimed: [] };
    save.counters.cultivateToday = 0;
  }
  const wk = weekKey(cfg, now);
  if (save.quests.weekKey !== wk) {
    save.quests.weekKey = wk;
    save.quests.weekly = { arena: 0, rankedWins: 0, cultivate: 0, claimed: [] };
    save.arena.arenaWeek = 0;
  }
  save.arena.revengeList = save.arena.revengeList.filter(r => r.expireAt > now);
  regenStamina(cfg, save, now);
  save.updatedAt = now;
}
export function regenStamina(cfg, save, now) {
  const st = save.stamina;
  if (st.current >= cfg.constants.STAMINA_MAX) { st.lastTickAt = now; return 0; }
  const gained = Math.floor((now - st.lastTickAt) / cfg.constants.STAMINA_REGEN_MS);
  if (gained <= 0) return 0;
  const add = Math.min(gained, cfg.constants.STAMINA_MAX - st.current);
  st.current += add;
  st.lastTickAt += add * cfg.constants.STAMINA_REGEN_MS;
  if (st.current >= cfg.constants.STAMINA_MAX) st.lastTickAt = now;
  return add;
}
export function grantExp(cfg, save, amount) {
  const p = save.player; const ups = [];
  if (p.level >= cfg.constants.LEVEL_CAP) { p.exp = 0; return ups; }
  p.exp += amount;
  while (p.level < cfg.constants.LEVEL_CAP && p.exp >= expNeed(cfg, p.level)) {
    p.exp -= expNeed(cfg, p.level);
    p.level += 1;
    p.potentialPoints += cfg.constants.POINTS_PER_LEVEL;
    for (const s of cfg.skills) {
      if (s.unlock.level && p.level >= s.unlock.level && !p.unlockedSkills.includes(s.id)) p.unlockedSkills.push(s.id);
    }
    ups.push({ level: p.level, realm: realmName(cfg, p.level), text: cfg.breakthroughText[String(p.level)] || null });
  }
  if (p.level >= cfg.constants.LEVEL_CAP) p.exp = 0;
  return ups;
}
function payMaterials(save, cost) {
  for (const [k, v] of Object.entries(cost)) if ((save.player.materials[k] || 0) < v) return false;
  for (const [k, v] of Object.entries(cost)) save.player.materials[k] -= v;
  return true;
}
function missingText(cfg, save, cost) {
  return Object.entries(cost).filter(([k, v]) => (save.player.materials[k] || 0) < v)
    .map(([k, v]) => `${cfg.materialNames[k]}还差${v - (save.player.materials[k] || 0)}`).join('，');
}
function spendStamina(cfg, save, cost) {
  if (save.stamina.current < cost) throw err(`心神不足，还差${cost - save.stamina.current}点`);
  save.stamina.current -= cost;
}
export function publicState(cfg, save, now) {
  touch(cfg, save, now);
  const d = derivedStats(cfg, save.player);
  return {
    save, derived: d, realm: realmName(cfg, save.player.level),
    expNeed: save.player.level >= cfg.constants.LEVEL_CAP ? null : expNeed(cfg, save.player.level),
    statCap: statCap(cfg, save.player.level),
    supplyWindow: supplyWindow(cfg, now),
    offlinePreview: offlinePreview(cfg, save, now),
  };
}
export function supplyWindow(cfg, now) {
  const h = beijingParts(now).hour;
  return { noon: h >= 12 && h < 14, night: h >= 18 && h < 21 };
}
export function claimSupply(cfg, save, slot, now) {
  touch(cfg, save, now);
  const win = supplyWindow(cfg, now);
  if (slot === 'noon' && !win.noon) throw err('午间补给在12:00–14:00领取');
  if (slot === 'night' && !win.night) throw err('晚间补给在18:00–21:00领取');
  if (save.stamina.supplyClaimed[slot]) throw err('这一份补给已经领过了');
  save.stamina.supplyClaimed[slot] = true;
  const amount = slot === 'noon' ? cfg.constants.SUPPLY_NOON : cfg.constants.SUPPLY_NIGHT;
  save.stamina.current = Math.min(cfg.constants.STAMINA_OVERFLOW_MAX, save.stamina.current + amount);
  return { amount, current: save.stamina.current };
}
export function usePill(cfg, save, now) {
  touch(cfg, save, now);
  if (save.player.pills <= 0) throw err('没有聚神丹');
  save.player.pills -= 1;
  save.stamina.current = Math.min(cfg.constants.STAMINA_OVERFLOW_MAX, save.stamina.current + cfg.constants.PILL_STAMINA);
  return { current: save.stamina.current };
}
export function offlinePreview(cfg, save, now) {
  const ageMin = Math.floor((now - (save.player.createdAt || now)) / 60000);
  const minutes = Math.max(0, Math.min(Math.floor((now - save.offline.lastSettleAt) / 60000), cfg.constants.OFFLINE_CAP_MIN, ageMin));
  if (minutes <= 0) return { minutes: 0, exp: 0, capped: false };
  const wit = derivedStats(cfg, save.player).effectiveStats.wit;
  const exp = Math.floor(minutes * cfg.constants.OFFLINE_RATE * (1 + Math.min(wit, 100) * cfg.constants.OFFLINE_WIT_FACTOR));
  return { minutes, exp, capped: minutes >= cfg.constants.OFFLINE_CAP_MIN };
}
export function settleOffline(cfg, save, now) {
  touch(cfg, save, now);
  const prev = offlinePreview(cfg, save, now);
  if (prev.minutes <= 0) return { exp: 0, minutes: 0, capped: false, levelUps: [] };
  // 先推进结算点再发放（幂等：同一时刻重发只发一次）；未封顶保留不足1分钟的余数
  save.offline.lastSettleAt = prev.capped ? now : save.offline.lastSettleAt + prev.minutes * 60000;
  save.offline.lastLoginAt = now;
  const levelUps = grantExp(cfg, save, prev.exp);
  return { ...prev, levelUps };
}
export function cultivate(cfg, save, now) {
  touch(cfg, save, now);
  spendStamina(cfg, save, cfg.constants.COST_CULTIVATE);
  const p = save.player;
  const wit = derivedStats(cfg, p).effectiveStats.wit;
  const exp = Math.floor((cfg.constants.CULTIVATE_BASE_A + cfg.constants.CULTIVATE_BASE_B * p.level) * (1 + wit * cfg.constants.CULTIVATE_WIT_FACTOR));
  const levelUps = grantExp(cfg, save, exp);
  save.counters.cultivateToday += 1;
  save.quests.daily.cultivate += 1; save.quests.weekly.cultivate += 1;
  return { exp, levelUps, stamina: save.stamina.current };
}
export function allocateStats(cfg, save, alloc, now) {
  touch(cfg, save, now);
  const p = save.player; const cap = statCap(cfg, p.level);
  let total = 0;
  for (const k of ['con', 'str', 'end', 'agi', 'wit']) {
    const v = alloc[k] || 0;
    if (!Number.isInteger(v) || v < 0) throw err('加点数值不对');
    if (p.baseStats[k] + v > cap) throw err(`${cfg.statNames[k]}已到上限${cap}`);
    total += v;
  }
  if (total <= 0) throw err('还没有分配资质点');
  if (total > p.potentialPoints) throw err('资质点不够');
  for (const k of ['con', 'str', 'end', 'agi', 'wit']) p.baseStats[k] += alloc[k] || 0;
  p.potentialPoints -= total;
  return { derived: derivedStats(cfg, p) };
}
export function resetStats(cfg, save, now) {
  touch(cfg, save, now);
  const p = save.player;
  if (p.resetCountToday >= cfg.constants.RESET_FREE_PER_DAY) throw err('今天已经重塑过根骨了');
  let returned = 0;
  for (const k of ['con', 'str', 'end', 'agi', 'wit']) { returned += p.baseStats[k] - 5; p.baseStats[k] = 5; }
  p.potentialPoints += returned;
  p.resetCountToday += 1;
  return { returned, derived: derivedStats(cfg, p) };
}
export function equipSkill(cfg, save, slot, skillId, now) {
  touch(cfg, save, now);
  const p = save.player;
  if (slot < 0 || slot > 3) throw err('功法栏位置不对');
  if (p.level < cfg.constants.SKILL_SLOT_UNLOCK_LEVELS[slot]) throw err(`这个功法栏${cfg.constants.SKILL_SLOT_UNLOCK_LEVELS[slot]}级解锁`);
  if (skillId !== null && !p.unlockedSkills.includes(skillId)) throw err('这个功法还没有解锁');
  // 同一功法不重复装两格
  p.skillSlots = p.skillSlots.map(s => (s === skillId && skillId !== null ? null : s));
  p.skillSlots[slot] = skillId;
  return { skillSlots: p.skillSlots };
}
export function unlockSkill(cfg, save, skillId, now) {
  touch(cfg, save, now);
  const p = save.player;
  const skill = cfg.skills.find(s => s.id === skillId);
  if (!skill) throw err('没有这个功法');
  if (p.unlockedSkills.includes(skillId)) throw err('已经解锁过了');
  if (!skill.unlock.reputation) throw err('这个功法靠升级解锁');
  if (p.reputation < skill.unlock.reputation) throw err(`剑望还差${skill.unlock.reputation - p.reputation}`);
  p.reputation -= skill.unlock.reputation; // ASSUMPTION: 剑望兑换为消耗剑望
  p.unlockedSkills.push(skillId);
  return { unlockedSkills: p.unlockedSkills, reputation: p.reputation };
}
// ---- 装备线 ----
export function craft(cfg, save, templateId, now, seed) {
  touch(cfg, save, now);
  const tpl = cfg.equipment.find(e => e.id === templateId);
  if (!tpl) throw err('没有这件装备');
  if (!payMaterials(save, tpl.recipe)) throw err('材料不足：' + missingText(cfg, save, tpl.recipe));
  const rng = makeRng(seed || (save.playerId + now + Math.random()));
  const eq = {
    uid: newUid('eq', now), templateId, quality: tpl.quality, slot: tpl.slot,
    enhanceLevel: 0, durability: tpl.durability, maxDurability: tpl.durability,
    affixes: rollAffixes(cfg, tpl.quality, rng), pityCounter: 0, equipped: false,
  };
  save.player.inventory.push(eq);
  save.quests.daily.forge += 1;
  return { equipment: eq };
}
export function enhance(cfg, save, equipUid, now, seed) {
  touch(cfg, save, now);
  const eq = save.player.inventory.find(e => e.uid === equipUid);
  if (!eq) throw err('找不到这件装备');
  const target = eq.enhanceLevel + 1;
  if (target > 10) throw err('已十重圆满');
  const row = cfg.enhanceTable[target];
  if (!payMaterials(save, row.cost)) throw err('材料不足：' + missingText(cfg, save, row.cost));
  const rng = makeRng(seed || (save.playerId + equipUid + now + Math.random()));
  let rate = row.rate;
  const pityApplied = eq.pityCounter >= cfg.constants.PITY_THRESHOLD;
  if (pityApplied) rate += cfg.constants.PITY_BONUS;
  const roll = rng();
  let result, clearedAffix = null, downgraded = false;
  if (roll < rate) {
    eq.enhanceLevel = target; eq.pityCounter = 0; result = 'success';
  } else {
    eq.pityCounter += 1; result = 'fail';
    if (target >= 7) {
      eq.enhanceLevel = Math.max(0, eq.enhanceLevel - 1); downgraded = true;
      const minKeep = eq.quality === 'purple' ? 1 : 0; // 法宝器纹保底剩1条
      if (rng() < cfg.constants.AFFIX_CLEAR_CHANCE && eq.affixes.length > minKeep) {
        const idx = Math.floor(rng() * eq.affixes.length);
        clearedAffix = eq.affixes.splice(idx, 1)[0];
      }
    }
  }
  save.quests.daily.forge += 1;
  return { result, equipment: eq, rate, pityApplied, clearedAffix, downgraded };
}
export function repair(cfg, save, equipUid, now) {
  touch(cfg, save, now);
  const eq = save.player.inventory.find(e => e.uid === equipUid);
  if (!eq) throw err('找不到这件装备');
  if (eq.durability >= eq.maxDurability) throw err('器蕴是满的，不用温养');
  const cost = cfg.repairCost[eq.quality];
  if (!payMaterials(save, cost)) throw err('材料不足：' + missingText(cfg, save, cost));
  eq.durability = eq.maxDurability;
  return { equipment: eq };
}
export function dismantle(cfg, save, equipUid, now) {
  touch(cfg, save, now);
  const idx = save.player.inventory.findIndex(e => e.uid === equipUid);
  if (idx < 0) throw err('找不到这件装备');
  const eq = save.player.inventory[idx];
  const tpl = cfg.equipment.find(e => e.id === eq.templateId);
  const back = {};
  for (const [k, v] of Object.entries(tpl.recipe)) {
    const n = Math.floor(v * cfg.constants.DISMANTLE_RATE);
    if (n > 0) { back[k] = n; save.player.materials[k] += n; }
  }
  if (eq.equipped) save.player.equipSlots[eq.slot] = null;
  save.player.inventory.splice(idx, 1);
  return { returned: back };
}
export function equipItem(cfg, save, uid, now) {
  touch(cfg, save, now);
  const eq = save.player.inventory.find(e => e.uid === uid);
  if (!eq) throw err('找不到这件装备');
  for (const e of save.player.inventory) if (e.slot === eq.slot) e.equipped = false;
  eq.equipped = true;
  save.player.equipSlots[eq.slot] = uid;
  return { derived: derivedStats(cfg, save.player) };
}
export function unequipItem(cfg, save, uid, now) {
  touch(cfg, save, now);
  const eq = save.player.inventory.find(e => e.uid === uid);
  if (!eq) throw err('找不到这件装备');
  eq.equipped = false;
  if (save.player.equipSlots[eq.slot] === uid) save.player.equipSlots[eq.slot] = null;
  return { derived: derivedStats(cfg, save.player) };
}
// ---- 论剑台 ----
export function tierForReputation(cfg, reputation) {
  if (reputation >= 2000) return 'season';
  if (reputation >= 800) return 'elite';
  if (reputation >= 200) return 'normal';
  return 'novice';
}
export function playerSnapshot(cfg, save, now) {
  const p = save.player;
  const stale = now - save.offline.lastLoginAt > 7 * 24 * 3600 * 1000;
  const d = derivedStats(cfg, p);
  if (stale) for (const k of ['hp', 'atk', 'def', 'spd', 'mp']) d[k] = Math.round(d[k] * 0.95);
  return {
    mirrorId: 'player:' + save.playerId, sourcePlayerId: save.playerId, name: p.name, level: p.level,
    tier: tierForReputation(cfg, p.reputation), reputation: p.reputation,
    baseStats: { ...p.baseStats }, skills: p.skillSlots.filter(Boolean),
    equipment: p.inventory.filter(e => e.equipped).map(e => ({ ...e })),
    derived: d, capturedAt: now, stale,
  };
}
export function npcMirror(cfg, save, now, index) {
  const p = save.player;
  const tier = tierForReputation(cfg, p.reputation);
  const t = cfg.arenaTiers[tier];
  const seed = `${save.playerId}:${gameDate(cfg, now)}:${save.counters.matchRefresh}:${index}`;
  const rng = makeRng(seed);
  // NPC 等级在玩家 ±2 内，五维总点与玩家同量级随机分配
  const level = Math.max(1, Math.min(30, p.level + randInt(rng, -2, 2)));
  const totalPoints = 25 + (level - 1) * 5;
  const baseStats = { con: 5, str: 5, end: 5, agi: 5, wit: 5 };
  let left = totalPoints - 25;
  const keys = ['con', 'str', 'end', 'agi', 'wit'];
  const cap = statCap(cfg, level);
  while (left > 0) {
    const k = keys[Math.floor(rng() * 5)];
    if (baseStats[k] < cap) { baseStats[k] += 1; left -= 1; }
  }
  const equipment = [];
  for (const slot of ['weapon', 'armor', 'shoes', 'accessory']) {
    const pool = cfg.equipment.filter(e => e.slot === slot && t.qualities.includes(e.quality));
    if (!pool.length) continue;
    const tpl = pool[Math.floor(rng() * pool.length)];
    equipment.push({
      uid: 'npc_' + hashSeed(seed + slot).toString(36), templateId: tpl.id, quality: tpl.quality, slot,
      enhanceLevel: randInt(rng, t.enhance[0], t.enhance[1]), durability: tpl.durability, maxDurability: tpl.durability,
      affixes: rollAffixes(cfg, tpl.quality, rng), pityCounter: 0, equipped: true,
    });
  }
  const learnable = cfg.skills.filter(s => s.unlock.level && level >= s.unlock.level).map(s => s.id);
  const skills = [];
  const shuffled = [...learnable].sort(() => rng() - 0.5);
  for (const id of shuffled.slice(0, t.skillCount)) skills.push(id);
  if (!skills.length) skills.push('S01');
  const d = derivedStats(cfg, { baseStats, equipment });
  for (const k of ['hp', 'atk', 'def', 'spd', 'mp']) d[k] = Math.round(d[k] * t.coef);
  d.powerScore = Math.round(d.hp * 0.3 + d.atk * 3 + d.def * 2 + d.spd * 2 + d.mp * 0.5);
  const name = cfg.npcNames[Math.floor(rng() * cfg.npcNames.length)] + '·影';
  return {
    mirrorId: 'npc:' + hashSeed(seed).toString(36), sourcePlayerId: null, name, level, tier,
    reputation: Math.max(0, p.reputation + randInt(rng, -60, 120)),
    baseStats, skills, equipment, derived: d, capturedAt: now, stale: false,
  };
}
export function matchList(cfg, save, now, otherSaves = []) {
  touch(cfg, save, now);
  const myPower = derivedStats(cfg, save.player).powerScore;
  const reals = otherSaves.filter(s => s.playerId !== save.playerId).map(s => playerSnapshot(cfg, s, now))
    .filter(m => Math.abs(m.derived.powerScore - myPower) <= Math.max(50, myPower * 0.2));
  const list = [];
  for (const m of reals.slice(0, 3)) list.push(m);
  // NPC 候选池挑战力最接近玩家的，避免新手被强敌糊脸（推荐战力±20%）
  const pool = [];
  for (let i = 0; i < 16; i++) pool.push(npcMirror(cfg, save, now, i));
  pool.sort((a, b) => Math.abs(a.derived.powerScore - myPower) - Math.abs(b.derived.powerScore - myPower));
  const usedNames = new Set(list.map(m => m.name));
  for (const m of pool) {
    if (list.length >= 3) break;
    if (usedNames.has(m.name)) continue;
    usedNames.add(m.name); list.push(m);
  }
  let i = 16;
  while (list.length < 3) { list.push(npcMirror(cfg, save, now, i)); i += 1; }
  return list;
}
export function challenge(cfg, save, mirror, now, opts = {}) {
  touch(cfg, save, now);
  if (!mirror) throw err('对手不存在，先刷新匹配');
  if (mirror.sourcePlayerId === save.playerId) throw err('不能挑战自己');
  const count = save.arena.opponentCounts[mirror.mirrorId] || 0;
  if (count >= cfg.constants.SAME_OPPONENT_PER_DAY) throw err('今天已经挑战这个对手3次了');
  spendStamina(cfg, save, cfg.constants.COST_ARENA);
  const ranked = save.arena.challengesToday < cfg.constants.RANKED_FREE_PER_DAY;
  const me = playerSnapshot(cfg, save, now);
  me.tier = 'normal'; // ASSUMPTION: 玩家自动战斗按优先级加权随机
  const seed = opts.seed || hashSeed(save.playerId + mirror.mirrorId + now + Math.random());
  const result = battle(cfg, me, mirror, seed);
  const rng = makeRng(seed ^ 0x9e3779b9);
  let loot = {}, reputationDelta = 0;
  const isRevenge = save.arena.revengeList.some(r => r.mirrorId === mirror.mirrorId);
  if (result.challengerWin) {
    loot = rollLoot(cfg, mirror.tier, rng, !ranked);
    for (const [k, v] of Object.entries(loot)) save.player.materials[k] += v;
    if (ranked) {
      reputationDelta = cfg.drops[mirror.tier].reputation;
      if (mirror.reputation > save.player.reputation && cfg.drops[mirror.tier].upsetBonus) reputationDelta += cfg.drops[mirror.tier].upsetBonus;
      if (isRevenge) reputationDelta += 5;
      save.player.reputation += reputationDelta;
    }
    save.arena.wins += 1;
    if (ranked) save.quests.weekly.rankedWins += 1;
    if (isRevenge) save.arena.revengeList = save.arena.revengeList.filter(r => r.mirrorId !== mirror.mirrorId);
  } else {
    loot = { iron: 1 }; // 失败保底精铁1
    save.player.materials.iron += 1;
    if (ranked) {
      reputationDelta = -Math.min(5, save.player.reputation);
      save.player.reputation += reputationDelta;
    }
    save.arena.losses += 1;
  }
  if (ranked) save.arena.challengesToday += 1; else save.arena.sparringToday += 1;
  save.arena.arenaWeek += 1;
  save.arena.opponentCounts[mirror.mirrorId] = count + 1;
  save.quests.daily.arena += 1; save.quests.weekly.arena += 1;
  // 器蕴：每场论剑已装备 -1（本场按开战快照，下场才失效）
  for (const eq of save.player.inventory) if (eq.equipped && eq.durability > 0) eq.durability -= 1;
  const report = {
    battleId: newUid('bt', now), battleVersion: cfg.battleVersion, seed,
    opponentMirrorId: mirror.mirrorId, opponentName: mirror.name, opponentLevel: mirror.level,
    isRanked: ranked, win: result.challengerWin, rounds: result.events,
    loot, reputationDelta, durabilityCost: save.player.inventory.some(e => e.equipped) ? 1 : 0, createdAt: now, finalHp: result.finalHp, maxHp: result.maxHp,
  };
  save.arena.reports.unshift(report);
  save.arena.reports = save.arena.reports.slice(0, 20);
  return { report, ranked, stamina: save.stamina.current };
}
export function rankList(cfg, allSaves, now) {
  return allSaves.map(s => ({
    playerId: s.playerId, name: s.player.name, level: s.player.level, realm: realmName(cfg, s.player.level),
    code: '堂' + (hashSeed(s.playerId) % 9000 + 1000),
    reputation: s.player.reputation, wins: s.arena.wins, title: s.player.title && s.player.titleExpireAt > now ? s.player.title : null,
  })).sort((a, b) => b.reputation - a.reputation || b.wins - a.wins).slice(0, 100);
}
// 周日22:00宗门大比结算：按重置前排名发奖，随后软重置 新剑望=100+旧×0.4
export function settleWeek(cfg, allSaves, now) {
  const ranked = [...allSaves].sort((a, b) => b.player.reputation - a.player.reputation || b.arena.wins - a.arena.wins);
  const results = [];
  ranked.forEach((save, i) => {
    const rank = i + 1;
    let reward = null, title = null;
    for (const row of cfg.weeklyRewards) {
      if (row.maxRank && rank <= row.maxRank) { reward = row.reward; title = row.title || null; break; }
      if (row.minArenaWeek && save.arena.arenaWeek >= row.minArenaWeek) { reward = row.reward; break; }
    }
    if (reward) for (const [k, v] of Object.entries(reward)) save.player.materials[k] += v;
    if (title) { save.player.title = title; save.player.titleExpireAt = now + 7 * 24 * 3600 * 1000; }
    const oldRep = save.player.reputation;
    save.player.reputation = Math.floor(100 + oldRep * 0.4);
    save.arena.weeklyRank = rank;
    save.arena.arenaWeek = 0;
    results.push({ playerId: save.playerId, rank, reward, oldRep, newRep: save.player.reputation });
  });
  return results;
}
// ---- 任务 ----
export function questView(cfg, save) {
  const dailyDone = cfg.dailyQuests.slice(0, 3).filter(q => save.quests.daily[q.counter] >= q.target).length;
  const view = (list, state, extra) => list.map(q => ({
    ...q, progress: q.counter === 'allDaily' ? extra : state[q.counter],
    done: (q.counter === 'allDaily' ? extra : state[q.counter]) >= q.target,
    claimed: state.claimed.includes(q.id),
  }));
  return { daily: view(cfg.dailyQuests, save.quests.daily, dailyDone), weekly: view(cfg.weeklyQuests, save.quests.weekly, 0) };
}
export function claimQuest(cfg, save, questId, now) {
  touch(cfg, save, now);
  const view = questView(cfg, save);
  const q = [...view.daily, ...view.weekly].find(x => x.id === questId);
  if (!q) throw err('没有这个课业');
  if (q.claimed) throw err('已经领取过了');
  if (!q.done) throw err('课业还没有完成');
  const state = questId.startsWith('DQ') ? save.quests.daily : save.quests.weekly;
  state.claimed.push(questId);
  for (const [k, v] of Object.entries(q.reward)) {
    if (k === 'pill') save.player.pills += v;
    else if (k === 'reputation') save.player.reputation += v;
    else save.player.materials[k] += v;
  }
  return { reward: q.reward };
}

export { realmName, hashSeed };
