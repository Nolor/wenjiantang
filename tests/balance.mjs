import fs from 'node:fs';
import * as eng from '../shared/engine.mjs';
import * as svc from '../shared/service.mjs';
const cfg = JSON.parse(fs.readFileSync(new URL('../shared/config.json',import.meta.url),'utf8'));
const MORNING = Date.UTC(2026,11,25,1,0);
// 公平模拟：玩家全身装备品质/淬炼与该档位NPC同档
function fairPlayer(tier){
  const t=cfg.arenaTiers[tier];
  const s=svc.newSave(cfg,'wx:sim','wx','模拟',MORNING);
  s.player.level=15; s.player.reputation={novice:0,normal:300,elite:1000,season:2500}[tier];
  s.player.baseStats={con:20,str:25,end:15,agi:15,wit:20};
  s.player.skillSlots=['S01','S07','S04','S05']; s.player.unlockedSkills=['S01','S07','S04','S05'];
  const rng=eng.makeRng('fair-'+tier);
  for(const slot of ['weapon','armor','shoes','accessory']){
    const pool=cfg.equipment.filter(e=>e.slot===slot&&t.qualities.includes(e.quality));
    const tpl=pool[Math.floor(pool.length/2)];
    s.player.inventory.push({uid:'f'+slot,templateId:tpl.id,quality:tpl.quality,slot,enhanceLevel:Math.round((t.enhance[0]+t.enhance[1])/2),durability:tpl.durability,maxDurability:tpl.durability,affixes:eng.rollAffixes(cfg,tpl.quality,rng),pityCounter:0,equipped:true});
  }
  return s;
}
for(const tier of ['novice','normal','elite','season']){
  const s=fairPlayer(tier); let wins=0; const N=2000;
  for(let i=0;i<N;i++){ s.counters.matchRefresh=i; const m=svc.npcMirror(cfg,s,MORNING,i%3);
    const me=svc.playerSnapshot(cfg,s,MORNING); me.tier='normal';
    if(eng.battle(cfg,me,m,50000+i).challengerWin) wins++; }
  console.log(tier,'coef',cfg.arenaTiers[tier].coef,'公平胜率',(wins/N*100).toFixed(1)+'%');
}
// 淬炼期望：原表 vs 上调七~十重
function enhanceSim(rates){ let tot=0; const M=4000;
  for(let i=0;i<M;i++){ const rng=eng.makeRng(90000+i); let lvl=0,pity=0,att=0;
    while(lvl<10&&att<500){ att++; const target=lvl+1; const rate=rates[target]+(pity>=3?0.15:0);
      if(rng()<rate){lvl=target;pity=0;} else {pity++; if(target>=7)lvl=Math.max(0,lvl-1);} }
    tot+=att; }
  return (tot/M).toFixed(1);
}
const orig=[null,...cfg.enhanceTable.slice(1).map(r=>r.rate)];
console.log('淬炼原表期望',enhanceSim(orig));
const v1=[...orig]; v1[7]=0.65;v1[8]=0.55;v1[9]=0.45;v1[10]=0.35;
console.log('七~十重各+5pp期望',enhanceSim(v1));
const v2=[...orig]; v2[7]=0.70;v2[8]=0.60;v2[9]=0.50;v2[10]=0.40;
console.log('七~十重各+10pp期望',enhanceSim(v2));
// 系数扫描
for (const tier of ['novice','normal','elite','season']) {
  const orig = cfg.arenaTiers[tier].coef;
  for (const coef of [orig, orig+0.1, orig+0.2, orig+0.3]) {
    cfg.arenaTiers[tier].coef = Math.round(coef*100)/100;
    const s = fairPlayer(tier); let wins=0; const N=1000;
    for (let i=0;i<N;i++){ s.counters.matchRefresh=i; const m=svc.npcMirror(cfg,s,MORNING,i%3);
      const me=svc.playerSnapshot(cfg,s,MORNING); me.tier='normal';
      if (eng.battle(cfg,me,m,50000+i).challengerWin) wins++; }
    console.log(tier,'coef',cfg.arenaTiers[tier].coef,'胜率',(wins/N*100).toFixed(1)+'%');
  }
  cfg.arenaTiers[tier].coef = orig;
}
