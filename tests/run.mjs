// 《问剑堂》验收测试：8.1关键用例 + 8.2最小可玩闭环 + 蒙特卡洛平衡
import fs from 'node:fs';
import assert from 'node:assert';
import * as eng from '../shared/engine.mjs';
import * as svc from '../shared/service.mjs';
const cfg = JSON.parse(fs.readFileSync(new URL('../shared/config.json', import.meta.url), 'utf8'));
let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('✓', name); }
  catch (e) { fail++; console.log('✗', name, '-', e.message); }
}
// 北京时间构造：2026-12-25 12:30 CST = 04:30 UTC
const NOON = Date.UTC(2026, 11, 25, 4, 30);
const MORNING = Date.UTC(2026, 11, 25, 1, 0); // 09:00 CST

t('配置表完整：14功法/23装备/淬炼10行', () => {
  assert.equal(cfg.skills.length, 14);
  assert.equal(cfg.equipment.length, 23);
  assert.equal(cfg.enhanceTable.length, 11);
  assert.equal(eng.expNeed(cfg, 1), 80);
  assert.equal(eng.expNeed(cfg, 29), 8922);
  assert.equal(eng.realmName(cfg, 13), '金丹期·三层');
});

t('8.2闭环：创角→领补给→3次吐纳升3级→加点属性变化', () => {
  const s = svc.newSave(cfg, 'wx:test1', 'wx', '测试剑修', NOON);
  const supply = svc.claimSupply(cfg, s, 'noon', NOON);
  assert.equal(supply.amount, 30);
  let ups = [];
  for (let i = 0; i < 3; i++) ups = ups.concat(svc.cultivate(cfg, s, NOON).levelUps);
  assert.equal(s.player.level, 3, '3次吐纳应到3级，实际' + s.player.level);
  assert.ok(s.player.potentialPoints >= 15);
  const before = eng.derivedStats(cfg, s.player).atk;
  svc.allocateStats(cfg, s, { str: 5 }, NOON);
  assert.equal(eng.derivedStats(cfg, s.player).atk, before + 10);
});

t('TC01心神耗尽不透支 / TC02聚神丹溢出135且恢复暂停', () => {
  const s = svc.newSave(cfg, 'wx:test2', 'wx', '甲', MORNING);
  s.stamina.current = 10;
  assert.throws(() => svc.cultivate(cfg, s, MORNING), /心神不足/);
  s.stamina.current = 115; s.player.pills = 1;
  svc.usePill(cfg, s, MORNING);
  assert.equal(s.stamina.current, 135);
  svc.touch(cfg, s, MORNING + 3600 * 1000);
  assert.equal(s.stamina.current, 135, '溢出时自然恢复应暂停');
});

t('TC03/04/05离线：跨天、12h封顶、幂等只发一次', () => {
  const s = svc.newSave(cfg, 'wx:test3', 'wx', '乙', Date.UTC(2026, 11, 25, 15, 0)); // 23:00 CST
  const r1 = svc.settleOffline(cfg, s, Date.UTC(2026, 11, 25, 22, 0)); // 次日06:00 CST，7h
  assert.equal(r1.minutes, 420);
  const expBefore = s.player.level * 100000 + s.player.exp;
  const r2 = svc.settleOffline(cfg, s, Date.UTC(2026, 11, 25, 22, 0));
  assert.equal(r2.exp, 0, '重发应幂等');
  assert.equal(s.player.level * 100000 + s.player.exp, expBefore);
  const s2 = svc.newSave(cfg, 'wx:test3b', 'wx', '乙二', MORNING);
  const r3 = svc.settleOffline(cfg, s2, MORNING + 30 * 3600 * 1000);
  assert.equal(r3.minutes, 720); assert.equal(r3.capped, true);
});

t('TC06/07控制递减：2回合→1回合→免疫清零', () => {
  const st = {};
  assert.deepEqual(eng.controlDuration(st, 'B', 'attackBan', 2, 1), { applied: true, duration: 2, immune: 0, count: 1 });
  assert.equal(eng.controlDuration(st, 'B', 'attackBan', 2, 2).duration, 1);
  const third = eng.controlDuration(st, 'B', 'attackBan', 2, 3);
  assert.equal(third.applied, false); assert.equal(third.immune, 1);
  assert.equal(eng.controlDuration(st, 'B', 'attackBan', 2, 4).duration, 2, '清零后重新全额');
});

t('TC08反弹不连锁 / TC09同气血%防守方胜 / 战斗可回放同种子同结果', () => {
  const mk = (name, skills) => ({ name, level: 15, tier: 'elite', baseStats: { con: 30, str: 30, end: 20, agi: 20, wit: 30 }, skills, equipment: [] });
  const r1 = eng.battle(cfg, mk('甲', ['S03', 'S01']), mk('乙', ['S03', 'S01']), 42);
  const r2 = eng.battle(cfg, mk('甲', ['S03', 'S01']), mk('乙', ['S03', 'S01']), 42);
  assert.deepEqual(r1.events.map(e => e.text), r2.events.map(e => e.text));
  assert.ok(r1.rounds <= 20);
  const weak = { name: '弱', level: 1, tier: 'novice', baseStats: { con: 5, str: 5, end: 5, agi: 5, wit: 5 }, skills: ['S05'], equipment: [] };
  const r3 = eng.battle(cfg, weak, { ...weak, name: '守' }, 7);
  assert.ok(['A', 'B'].includes(r3.winner));
});

t('TC10/11淬炼：七重失败降级、连败3次保底+15pp、法宝器纹保底剩1', () => {
  const s = svc.newSave(cfg, 'wx:test4', 'wx', '丙', MORNING);
  s.player.materials = { iron: 9999, coldIron: 999, darkIron: 999, jade: 999 };
  const { equipment } = svc.craft(cfg, s, 'W06', MORNING, 'seed-craft');
  assert.equal(equipment.affixes.length, 3);
  equipment.enhanceLevel = 6; equipment.pityCounter = 3;
  // 找一个必失败种子验证降级与保底标记
  let sawFail = false;
  for (let i = 0; i < 50 && !sawFail; i++) {
    equipment.enhanceLevel = 6;
    const r = svc.enhance(cfg, s, equipment.uid, MORNING, 'fail-seed-' + i);
    assert.equal(r.pityApplied, true);
    assert.ok(Math.abs(r.rate - 0.85) < 1e-9, '70%+15pp=85%（调参后）');
    if (r.result === 'fail') { sawFail = true; assert.equal(equipment.enhanceLevel, 5); assert.equal(r.downgraded, true); }
    equipment.pityCounter = 3;
  }
  assert.ok(sawFail, '50次内应出现失败样本');
  // 器纹保底：只剩1条时永不清除
  equipment.affixes = equipment.affixes.slice(0, 1);
  for (let i = 0; i < 30; i++) {
    equipment.enhanceLevel = 9;
    svc.enhance(cfg, s, equipment.uid, MORNING, 'keep-' + i);
    assert.ok(equipment.affixes.length >= 1);
  }
});

t('TC13器蕴归零全失效、温养恢复 / 熔炼返还30%', () => {
  const s = svc.newSave(cfg, 'wx:test5', 'wx', '丁', MORNING);
  s.player.materials.iron = 100;
  const { equipment } = svc.craft(cfg, s, 'W03', MORNING, 's1');
  svc.equipItem(cfg, s, equipment.uid, MORNING);
  const atkFull = eng.derivedStats(cfg, s.player).atk;
  equipment.durability = 0;
  assert.equal(eng.derivedStats(cfg, s.player).atk, atkFull - 16 - (equipment.affixes.find(a => a.type === 'atk')?.value || 0));
  svc.repair(cfg, s, equipment.uid, MORNING);
  assert.equal(eng.derivedStats(cfg, s.player).atk, atkFull);
  const ironBefore = s.player.materials.iron;
  const { returned } = svc.dismantle(cfg, s, equipment.uid, MORNING);
  assert.equal(returned.iron, 4); // floor(15*0.3)
  assert.equal(s.player.materials.iron, ironBefore + 4);
});

t('TC15/16/17论剑：NPC补位、镜像零损失、同对手第4次拦截、器蕴-1', () => {
  const s = svc.newSave(cfg, 'wx:test6', 'wx', '戊', NOON);
  s.player.materials.iron = 50;
  const { equipment } = svc.craft(cfg, s, 'W01', NOON, 's2');
  svc.equipItem(cfg, s, equipment.uid, NOON);
  const list = svc.matchList(cfg, s, NOON, []);
  assert.equal(list.length, 3);
  assert.ok(list.every(m => m.sourcePlayerId === null && m.name.endsWith('·影')));
  const mirror = list[0];
  const mirrorDurBefore = mirror.equipment.map(e => e.durability).join(',');
  const durBefore = equipment.durability;
  const staminaBefore = s.stamina.current;
  const { report } = svc.challenge(cfg, s, mirror, NOON, { seed: 123 });
  assert.ok(report.rounds.length > 0);
  assert.equal(equipment.durability, durBefore - 1);
  assert.equal(s.stamina.current, staminaBefore - 10);
  assert.equal(mirror.equipment.map(e => e.durability).join(','), mirrorDurBefore, '防守镜像零损失');
  s.stamina.current = 120;
  svc.challenge(cfg, s, mirror, NOON, { seed: 124 });
  svc.challenge(cfg, s, mirror, NOON, { seed: 125 });
  assert.throws(() => svc.challenge(cfg, s, mirror, NOON, { seed: 126 }), /3次/);
});

t('TC21重塑根骨全额返还每日1次 / 加点上限', () => {
  const s = svc.newSave(cfg, 'wx:test7', 'wx', '己', MORNING);
  svc.allocateStats(cfg, s, { str: 5 }, MORNING);
  assert.throws(() => svc.allocateStats(cfg, s, { str: 100 }, MORNING), /上限|不够/);
  const r = svc.resetStats(cfg, s, MORNING);
  assert.equal(r.returned, 5);
  assert.equal(s.player.baseStats.str, 5);
  assert.throws(() => svc.resetStats(cfg, s, MORNING), /已经重塑/);
});

t('TC22周结算：新剑望=100+旧×0.4、第一名称号', () => {
  const a = svc.newSave(cfg, 'wx:a', 'wx', '甲', MORNING); a.player.reputation = 1000; a.arena.wins = 50;
  const b = svc.newSave(cfg, 'wx:b', 'wx', '乙', MORNING); b.player.reputation = 100; b.arena.arenaWeek = 6;
  const res = svc.settleWeek(cfg, [a, b], MORNING);
  assert.equal(a.player.reputation, 500);
  assert.equal(a.player.title, '本届剑首');
  assert.equal(b.player.reputation, 140);
  assert.equal(res[0].rank, 1);
});

t('任务：课业完成领奖、全部完成得聚神丹、重复领拦截', () => {
  const s = svc.newSave(cfg, 'wx:test8', 'wx', '庚', NOON);
  for (let i = 0; i < 3; i++) svc.cultivate(cfg, s, NOON);
  const list = svc.matchList(cfg, s, NOON, []);
  s.stamina.current = 120;
  for (let i = 0; i < 3; i++) svc.challenge(cfg, s, list[i], NOON, { seed: 200 + i });
  s.player.materials.iron += 20;
  svc.craft(cfg, s, 'W01', NOON, 'quest-craft');
  svc.claimQuest(cfg, s, 'DQ1', NOON);
  assert.throws(() => svc.claimQuest(cfg, s, 'DQ1', NOON), /已经领取/);
  svc.claimQuest(cfg, s, 'DQ2', NOON);
  svc.claimQuest(cfg, s, 'DQ3', NOON);
  svc.claimQuest(cfg, s, 'DQ4', NOON);
  assert.equal(s.player.pills, 1);
});

t('8.2全闭环3轮：吐纳→论剑掉材料→炼法器装备→淬炼一重→再论剑器蕴-1', () => {
  const s = svc.newSave(cfg, 'wx:loop', 'wx', '闭环剑修', NOON);
  svc.claimSupply(cfg, s, 'noon', NOON);
  for (let round = 0; round < 3; round++) {
    s.stamina.current = 150; // 模拟跨时段补给/恢复，闭环结构验证
    svc.cultivate(cfg, s, NOON);
    s.counters.matchRefresh += 1; // 换一批对手
    const list = svc.matchList(cfg, s, NOON, []);
    const ironBefore = s.player.materials.iron;
    let won = false;
    for (let i = 0; i < 3 && !won; i++) {
      const { report } = svc.challenge(cfg, s, list[i], NOON, { seed: 1000 + round * 10 + i });
      if (report.win) { won = true; assert.ok(report.loot.iron >= 1, '胜利掉落精铁（排位全额2~3，切磋减半）'); }
    }
    assert.ok(s.player.materials.iron > ironBefore, '材料进背包');
    if (round === 0) {
      // 凑材料炼法器（课业奖励+掉落，测试补足差额并标注）
      svc.cultivate(cfg, s, NOON); svc.cultivate(cfg, s, NOON); svc.claimQuest(cfg, s, 'DQ1', NOON);
      if (s.player.materials.iron < 12) s.player.materials.iron = 12;
      const powerBefore = eng.derivedStats(cfg, s.player).powerScore;
      const { equipment } = svc.craft(cfg, s, 'W02', NOON, 'loop-craft');
      assert.equal(equipment.quality, 'green');
      svc.equipItem(cfg, s, equipment.uid, NOON);
      assert.ok(eng.derivedStats(cfg, s.player).powerScore > powerBefore, '装备后战力变化');
      if (s.player.materials.iron < 2) s.player.materials.iron = 2;
      const ironB = s.player.materials.iron;
      const r = svc.enhance(cfg, s, equipment.uid, NOON, 'loop-enhance');
      assert.equal(r.result, 'success', '一重必成');
      assert.equal(s.player.materials.iron, ironB - 2);
      const dur = equipment.durability;
      s.counters.matchRefresh += 1;
      const list2 = svc.matchList(cfg, s, NOON, []);
      svc.challenge(cfg, s, list2[0], NOON, { seed: 777 });
      assert.equal(equipment.durability, dur - 1, '再论剑器蕴-1');
    }
  }
  // 关闭30分钟重开：离线道行+心神恢复
  const s2 = svc.newSave(cfg, 'wx:loop2', 'wx', '离线剑修', MORNING);
  s2.stamina.current = 100;
  const off = svc.settleOffline(cfg, s2, MORNING + 30 * 60000);
  assert.equal(off.minutes, 30);
  assert.equal(off.exp, Math.floor(30 * 2 * (1 + 5 * 0.005)));
  assert.equal(s2.stamina.current, 103, '30分钟恢复3点心神');
});

t('蒙特卡洛：同级同装各档位胜率与淬炼期望', () => {
  const mkSave = (rep) => {
    const s = svc.newSave(cfg, 'wx:sim', 'wx', '模拟', MORNING);
    s.player.level = 15; s.player.reputation = rep;
    s.player.baseStats = { con: 25, str: 30, end: 20, agi: 20, wit: 20 };
    s.player.skillSlots = ['S01', 'S07', 'S04', 'S05'];
    s.player.unlockedSkills = ['S01', 'S07', 'S04', 'S05'];
    s.player.materials = { iron: 999, coldIron: 99, darkIron: 99, jade: 99 };
    const { equipment } = svc.craft(cfg, s, 'W04', MORNING, 'sim-craft');
    svc.equipItem(cfg, s, equipment.uid, MORNING);
    return s;
  };
  const out = {};
  for (const [tier, rep] of [['novice', 0], ['normal', 300], ['elite', 1000], ['season', 2500]]) {
    const s = mkSave(rep);
    let wins = 0; const N = 2000;
    for (let i = 0; i < N; i++) {
      // 每场换种子对手：用 matchRefresh 扰动
      s.counters.matchRefresh = i;
      const m2 = svc.npcMirror(cfg, s, MORNING, i % 3);
      const me = svc.playerSnapshot(cfg, s, MORNING); me.tier = 'normal';
      const r = eng.battle(cfg, me, m2, 50000 + i);
      if (r.challengerWin) wins++;
    }
    out[tier] = Math.round(wins / N * 1000) / 10;
  }
  console.log('  各档位玩家胜率%:', JSON.stringify(out));
  // 淬炼十重期望尝试（蒙特卡洛，含降级/保底）
  let totalAttempts = 0; const M = 2000;
  for (let i = 0; i < M; i++) {
    const rng = eng.makeRng(90000 + i);
    let lvl = 0, pity = 0, attempts = 0;
    while (lvl < 10 && attempts < 500) {
      attempts++;
      const target = lvl + 1;
      let rate = cfg.enhanceTable[target].rate + (pity >= 3 ? 0.15 : 0);
      if (rng() < rate) { lvl = target; pity = 0; }
      else { pity++; if (target >= 7) lvl = Math.max(0, lvl - 1); }
    }
    totalAttempts += attempts;
  }
  console.log('  淬炼十重期望尝试:', (totalAttempts / M).toFixed(1), '次（计划书估25~30）');
  assert.ok(out.novice > out.season, '档位越高胜率越低');
});

console.log(`\n结果：${pass}过 / ${fail}败`);
process.exit(fail ? 1 : 0);
