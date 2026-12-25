// 《问剑堂》战斗引擎与属性计算（纯函数，服务端权威；客户端只渲染战报）
// ASSUMPTION: 开发期用 JS 模块镜像计划书 TS 接口，Cocos/TS 迁移时逐文件转类型。
export function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < String(str).length; i++) { h ^= String(str).charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export function makeRng(seed) {
  let a = (typeof seed === 'number' ? seed : hashSeed(seed)) >>> 0;
  return function rng() {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function randInt(rng, min, max) { return min + Math.floor(rng() * (max - min + 1)); }
export function expNeed(cfg, level) { return Math.round(cfg.constants.EXP_COEF * Math.pow(level, cfg.constants.EXP_POW)); }
export function realmName(cfg, level) {
  const r = cfg.realms.find(x => level >= x.min && level <= x.max) || cfg.realms[cfg.realms.length - 1];
  const layer = level - r.min + 1;
  const cn = ['一', '二', '三', '四', '五'][layer - 1] || layer;
  return `${r.name}·${cn}层`;
}
export function statCap(cfg, level) { return level * 3 + 10; }

// 装备有效属性：器蕴归零全失效；淬炼每级 +8% 基础属性（加法叠加），器纹不受淬炼影响
export function equipmentStats(cfg, eq) {
  const out = { hp: 0, atk: 0, def: 0, spd: 0, mp: 0, crit: 0, con: 0, str: 0, end: 0, agi: 0, wit: 0 };
  if (!eq || eq.durability <= 0) return out;
  const tpl = cfg.equipment.find(e => e.id === eq.templateId);
  if (!tpl) return out;
  const mult = 1 + cfg.constants.ENHANCE_PER_LEVEL * (eq.enhanceLevel || 0);
  for (const [k, v] of Object.entries(tpl.stats)) out[k] = (out[k] || 0) + v * mult;
  for (const af of eq.affixes || []) {
    if (af.type === 'stat_random') { if (af.stat) out[af.stat] += af.value; }
    else out[af.type] = (out[af.type] || 0) + af.value;
  }
  return out;
}
// playerLike: {baseStats, inventory, equipSlots} 或 {baseStats, equipment:[已装备]}
export function derivedStats(cfg, p) {
  const eqs = p.equipment || (p.inventory || []).filter(e => e.equipped);
  const sum = { hp: 0, atk: 0, def: 0, spd: 0, mp: 0, crit: 0, con: 0, str: 0, end: 0, agi: 0, wit: 0 };
  for (const eq of eqs) { const s = equipmentStats(cfg, eq); for (const k in sum) sum[k] += s[k] || 0; }
  const bs = { ...p.baseStats };
  for (const k of ['con', 'str', 'end', 'agi', 'wit']) bs[k] += sum[k] || 0;
  const hp = Math.round(bs.con * 12 + 100 + sum.hp);
  const atk = Math.round(bs.str * 2 + sum.atk);
  const def = Math.round(bs.end * 1.5 + sum.def);
  const spd = Math.round(bs.agi + sum.spd);
  const mp = Math.round(bs.wit * 5 + 50 + sum.mp);
  const critRate = cfg.constants.CRIT_BASE + (sum.crit || 0);
  const powerScore = Math.round(hp * 0.3 + atk * 3 + def * 2 + spd * 2 + mp * 0.5);
  return { hp, atk, def, spd, mp, critRate, powerScore, effectiveStats: bs };
}
export function damageCalc(cfg, atk, multiplier, targetDef, critRate, rng, ignoreDefRate = 0) {
  const def = targetDef * (1 - ignoreDefRate);
  let raw = atk * multiplier * 200 / (200 + def);
  const crit = rng() < critRate;
  if (crit) raw *= cfg.constants.CRIT_MULT;
  return { dmg: Math.max(1, Math.floor(raw)), crit };
}
// 控制递减：按 目标×控制类型 计数。第1次全额；第2次减半(向下取整最少1)；第3次免疫1回合清零；连续3回合未被控清零
export function controlDuration(state, targetKey, kind, baseDuration, round) {
  const key = targetKey + ':' + kind;
  const rec = state[key] || { count: 0, lastRound: -99 };
  if (round - rec.lastRound >= 3) rec.count = 0;
  rec.count += 1; rec.lastRound = round;
  if (rec.count >= 3) { rec.count = 0; state[key] = rec; return { applied: false, duration: 0, immune: 1, count: 3 }; }
  const duration = rec.count === 2 ? Math.max(1, Math.floor(baseDuration / 2)) : baseDuration;
  state[key] = rec;
  return { applied: true, duration, immune: 0, count: rec.count };
}

function makeCombatant(cfg, snap, key) {
  const d = snap.derived || derivedStats(cfg, snap);
  return {
    key, name: snap.name, level: snap.level || 1, tier: snap.tier || 'normal',
    maxHp: d.hp, hp: d.hp, maxMp: d.mp, mp: d.mp,
    atk: d.atk, def: d.def, spd: d.spd, critRate: d.critRate,
    skills: (snap.skills || []).map(id => cfg.skills.find(s => s.id === id)).filter(Boolean),
    buffs: {}, // reflect/damageReduce/defUp -> {value, rounds}
    attackBan: 0, silence: 0, slow: 0, controlImmune: 0,
  };
}
function effSpd(c) { return c.slow > 0 ? Math.floor(c.spd * 0.5) : c.spd; }
function effDef(c) { return c.buffs.defUp ? c.def * (1 + c.buffs.defUp.value) : c.def; }

export function aiPriority(cfg, skill, actor, target, ctrlState) {
  let p = skill.aiPriority;
  const hpRate = actor.hp / actor.maxHp;
  if (skill.id === 'S05') p = hpRate < 0.4 ? 90 : 30;
  if (skill.id === 'S06') p = (actor.attackBan > 0 || actor.silence > 0 || actor.slow > 0) ? 95 : 0;
  if (skill.id === 'S03' && target.atk > actor.atk) p += 20;
  if (skill.id === 'S04' && hpRate < 0.6) p += 20;
  if (skill.id === 'S07' && effSpd(target) > effSpd(actor)) p += 15;
  if (skill.id === 'S08' && actor.mp < 60) p = 40;
  if (skill.id === 'S10' && actor.mp < 40) p += 15;
  if (skill.id === 'S11' && target.atk > actor.def * 2) p += 20;
  if (skill.id === 'S12') p = (hpRate > 0.5 && actor.mp < 10) ? 88 : 0;
  if (skill.id === 'S13') p = actor.mp < 15 ? 50 : 0;
  if (skill.id === 'S14' && target.hp / target.maxHp < 0.5) p += 20;
  if (skill.id === 'S02' && target.controlImmune > 0) p = 0;
  if (skill.type === 'buff' && actor.buffs[skill.buffKind]) p = 0;
  if (skill.id === 'S05' && hpRate > 0.85) p = 0;
  return p;
}
function usableSkills(actor) {
  if (actor.silence > 0) return [];
  return actor.skills.filter(s => {
    if (actor.mp < s.mpCost) return false;
    if (actor.attackBan > 0 && (s.type === 'attack' || (s.type === 'special' && s.multiplier > 0) || (s.type === 'control' && s.multiplier > 0))) return false;
    return true;
  });
}
export function aiChoose(cfg, actor, target, rng, ctrlState) {
  const usable = usableSkills(actor).map(s => ({ s, p: aiPriority(cfg, s, actor, target, ctrlState) })).filter(x => x.p > 0);
  if (!usable.length) return null;
  const tier = actor.tier;
  if (tier === 'novice') return usable[Math.floor(rng() * usable.length)].s;
  if (tier === 'elite' || tier === 'season') {
    let pool = usable;
    // 精英规则：对手挂反弹时停高倍率；赛季规避第3次控制递减
    if (target.buffs.reflect) { const f = pool.filter(x => !(x.s.multiplier >= 1.8)); if (f.length) pool = f; }
    if (tier === 'season' && ctrlState) {
      const f = pool.filter(x => {
        if (x.s.type !== 'control') return true;
        const rec = ctrlState[target.key + ':' + x.s.controlKind];
        return !(rec && rec.count >= 2);
      });
      if (f.length) pool = f;
    }
    if (actor.mp < 20) { const f = pool.filter(x => x.s.mpCost <= 15); if (!f.length) return null; pool = f; }
    pool.sort((a, b) => b.p - a.p);
    return pool[0].s;
  }
  // normal / player：按优先级加权随机
  const total = usable.reduce((a, x) => a + x.p, 0);
  let roll = rng() * total;
  for (const x of usable) { roll -= x.p; if (roll <= 0) return x.s; }
  return usable[usable.length - 1].s;
}

// 战斗：challenger 先手同速优先；最多20回合；气血%判胜，同%防守方胜；反弹不连锁
export function battle(cfg, challengerSnap, defenderSnap, seed) {
  const rng = makeRng(seed);
  const A = makeCombatant(cfg, challengerSnap, 'A');
  const B = makeCombatant(cfg, defenderSnap, 'B');
  const ctrlState = {};
  const events = [];
  let winner = null;
  for (let round = 1; round <= cfg.constants.ARENA_MAX_ROUNDS; round++) {
    // 预选功法以判定御剑突袭必先手
    const pickA = aiChoose(cfg, A, B, rng, ctrlState);
    const pickB = aiChoose(cfg, B, A, rng, ctrlState);
    let order = [[A, B, pickA], [B, A, pickB]];
    const aFirst = pickA && pickA.firstStrike, bFirst = pickB && pickB.firstStrike;
    if (aFirst && !bFirst) order = [[A, B, pickA], [B, A, pickB]];
    else if (bFirst && !aFirst) order = [[B, A, pickB], [A, B, pickA]];
    else if (effSpd(B) > effSpd(A)) order = [[B, A, pickB], [A, B, pickA]];
    for (const [actor, target, picked] of order) {
      if (actor.hp <= 0 || target.hp <= 0) continue;
      // 行动前复核预选功法（可能刚被封/灵力变化）
      let skill = picked;
      if (skill && !usableSkills(actor).some(s => s.id === skill.id)) skill = aiChoose(cfg, actor, target, rng, ctrlState);
      const ev = { round, actor: actor.key, actorName: actor.name, targetName: target.name, skillId: skill ? skill.id : null, skillName: skill ? skill.name : '普攻', dmg: 0, heal: 0, crit: false, notes: [] };
      let dmg = 0;
      if (!skill) {
        const r = damageCalc(cfg, actor.atk, 1.0, effDef(target), actor.critRate, rng);
        dmg = r.dmg; ev.crit = r.crit;
        actor.mp = Math.min(actor.maxMp, actor.mp + cfg.constants.MP_REGEN_ON_NORMAL);
        ev.text = `${actor.name}挥剑普攻，斩去${dmg}点气血`;
      } else {
        actor.mp -= skill.mpCost;
        if (skill.type === 'attack' || (skill.multiplier > 0 && skill.type !== 'control')) {
          if (skill.specialKind === 'bloodBurn') {
            const cost = Math.min(actor.hp - 1, Math.floor(actor.hp * skill.hpCostRate));
            actor.hp -= cost; ev.notes.push(`燃血耗去${cost}点气血`);
          }
          const r = damageCalc(cfg, actor.atk, skill.multiplier, effDef(target), actor.critRate, rng, skill.ignoreDefRate || 0);
          dmg = r.dmg; ev.crit = r.crit;
          ev.text = `${actor.name}${skill.desc}，斩去${dmg}点气血`;
          if (skill.mpStealRate) {
            const back = Math.min(skill.mpStealCap, Math.floor(dmg * skill.mpStealRate));
            actor.mp = Math.min(actor.maxMp, actor.mp + back); ev.notes.push(`回复${back}点灵力`);
          }
        } else if (skill.type === 'control') {
          ev.text = `${actor.name}${skill.desc}`;
          if (skill.multiplier > 0) {
            const r = damageCalc(cfg, actor.atk, skill.multiplier, effDef(target), actor.critRate, rng);
            dmg = r.dmg; ev.crit = r.crit; ev.text += `，斩去${dmg}点气血`;
          }
          if (target.controlImmune > 0) {
            ev.notes.push('对方道心稳固，咒法无效');
          } else {
            const res = controlDuration(ctrlState, target.key, skill.controlKind, skill.duration, round);
            if (!res.applied) { target.controlImmune = Math.max(target.controlImmune, res.immune); ev.notes.push('对方道心渐固，本回合免疫控制'); }
            else {
              if (res.count === 2) ev.notes.push('对方道心渐固，咒法效力减半');
              if (skill.controlKind === 'attackBan') target.attackBan = Math.max(target.attackBan, res.duration);
              if (skill.controlKind === 'silence') target.silence = Math.max(target.silence, res.duration);
              if (skill.controlKind === 'slow') target.slow = Math.max(target.slow, res.duration);
            }
          }
        } else if (skill.type === 'buff') {
          actor.buffs[skill.buffKind] = { value: skill.buffValue, rounds: skill.duration };
          ev.text = `${actor.name}${skill.desc}`;
        } else if (skill.type === 'heal') {
          if (skill.healRate) {
            ev.heal = Math.min(actor.maxHp - actor.hp, Math.floor(actor.maxHp * skill.healRate));
            actor.hp += ev.heal; ev.text = `${actor.name}${skill.desc}，回复${ev.heal}点气血`;
          } else if (skill.mpRestore) {
            const back = Math.min(actor.maxMp - actor.mp, skill.mpRestore);
            actor.mp += back; ev.text = `${actor.name}${skill.desc}，回复${back}点灵力`;
          }
        } else if (skill.specialKind === 'cleanse') {
          actor.attackBan = 0; actor.silence = 0; actor.slow = 0;
          actor.controlImmune = Math.max(actor.controlImmune, skill.duration);
          ev.text = `${actor.name}${skill.desc}`;
        }
      }
      if (dmg > 0) {
        if (target.buffs.damageReduce) dmg = Math.max(1, Math.floor(dmg * (1 - target.buffs.damageReduce.value)));
        const actual = Math.min(target.hp, dmg);
        target.hp -= actual; ev.dmg = actual;
        if (target.buffs.reflect && actual > 0) {
          const back = Math.floor(actual * target.buffs.reflect.value);
          if (back > 0) { actor.hp -= back; ev.notes.push(`镜返反弹${back}点伤害`); }
        }
      }
      ev.actorHp = Math.max(0, actor.hp); ev.targetHp = Math.max(0, target.hp);
      ev.actorMp = actor.mp; ev.targetMp = target.mp;
      events.push(ev);
      if (A.hp <= 0 || B.hp <= 0) break;
    }
    // 回合末递减持续状态
    for (const c of [A, B]) {
      for (const k of Object.keys(c.buffs)) { c.buffs[k].rounds -= 1; if (c.buffs[k].rounds <= 0) delete c.buffs[k]; }
      if (c.attackBan > 0) c.attackBan -= 1;
      if (c.silence > 0) c.silence -= 1;
      if (c.slow > 0) c.slow -= 1;
      if (c.controlImmune > 0) c.controlImmune -= 1;
    }
    if (A.hp <= 0 || B.hp <= 0) break;
  }
  if (A.hp > 0 && B.hp <= 0) winner = 'A';
  else if (B.hp > 0 && A.hp <= 0) winner = 'B';
  else if (A.hp <= 0 && B.hp <= 0) winner = 'B'; // 同归于尽防守方胜
  else {
    const pa = A.hp / A.maxHp, pb = B.hp / B.maxHp;
    winner = pa > pb ? 'A' : 'B'; // 同%防守方胜
  }
  return {
    winner, challengerWin: winner === 'A', rounds: events.length ? events[events.length - 1].round : 0,
    events, seed, battleVersion: cfg.battleVersion,
    finalHp: { A: Math.max(0, A.hp), B: Math.max(0, B.hp) },
    maxHp: { A: A.maxHp, B: B.maxHp },
  };
}
export function rollAffixes(cfg, quality, rng) {
  const count = cfg.qualityAffixCount[quality] || 0;
  const out = [];
  const totalW = cfg.affixPool.reduce((a, x) => a + x.weight, 0);
  for (let i = 0; i < count; i++) {
    let roll = rng() * totalW, pick = cfg.affixPool[0];
    for (const a of cfg.affixPool) { roll -= a.weight; if (roll <= 0) { pick = a; break; } }
    const value = pick.float ? Math.round((pick.min + rng() * (pick.max - pick.min)) * 1000) / 1000 : randInt(rng, pick.min, pick.max);
    const af = { type: pick.type, name: pick.name, value };
    if (pick.type === 'stat_random') af.stat = ['con', 'str', 'end', 'agi', 'wit'][Math.floor(rng() * 5)];
    out.push(af);
  }
  return out;
}
export function rollLoot(cfg, tier, rng, sparring) {
  const t = cfg.drops[tier] || cfg.drops.normal;
  const loot = {};
  loot.iron = randInt(rng, t.iron[0], t.iron[1]);
  for (const m of ['coldIron', 'darkIron', 'jade']) {
    if (t[m] && rng() < t[m].chance) loot[m] = randInt(rng, t[m].count[0], t[m].count[1]);
  }
  if (sparring) for (const k of Object.keys(loot)) loot[k] = Math.floor(loot[k] / 2);
  return loot;
}
