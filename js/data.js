'use strict';
/* Every number that shapes balance lives here. Distances are in tiles, times in seconds.
   Armour classes: flesh (light infantry), plate (heavy infantry), light, heavy (vehicles), struct (buildings). */

/* The eight colours a side can wear, each with its charter. The first four are what everybody starts with. */
const PALETTE = [
  { key: 'Green', name: 'Verdigris Charter', color: '#12b48c', ui: '#58c9ad' },
  { key: 'Red', name: 'Oxblood Charter', color: '#e02a2a', ui: '#e0604c' },
  { key: 'Purple', name: 'Mauveine Charter', color: '#a045ee', ui: '#c08ae6' },
  { key: 'Blue', name: 'Cobalt Charter', color: '#2f74f5', ui: '#7eaaf0' },
  { key: 'Orange', name: 'Copper Charter', color: '#ff7410', ui: '#ff9a4a' },
  { key: 'Yellow', name: 'Brimstone Charter', color: '#f4e21c', ui: '#f6ea62' },
  { key: 'Pink', name: 'Fuchsine Charter', color: '#ff62b8', ui: '#ff93cd' },
  { key: 'White', name: 'Ivory Charter', color: '#eef3f6', ui: '#f2f5f7' },
];
const TEAMS = PALETTE.slice(0, 4).map(t => ({ ...t }));   // what each side of the current battle wears

const WEAPONS = {
  sabre:     { kind: 'melee',  range: .35, dmg: 19,  cd: .8,  arc: .7, mult: { flesh: 1.3,  plate: .95, light: .95,  heavy: .62, struct: 1.1 } },
  flintlock: { kind: 'bullet', range: 5.4, dmg: 26,  cd: 1.7, arc: .3, mult: { flesh: 1.25, plate: .65, light: .75,  heavy: .5, struct: .5 } },
  lance:     { kind: 'rocket', range: 5.0, dmg: 50,  cd: 2.1, arc: .3, speed: 9,  splash: .6, mult: { flesh: .45, plate: .9, light: 1.3, heavy: 1.45, struct: 1.25 } },
  twin:      { kind: 'gat',    range: 4.4, dmg: 7,   cd: .17, arc: .45, mult: { flesh: 1.3, plate: .7, light: .95,  heavy: .5, struct: .42 } },
  cannon:    { kind: 'shell',  range: 6.0, dmg: 100, cd: 2.4, arc: .12, speed: 15, splash: 1, mult: { flesh: .42, plate: .8, light: 1.1, heavy: 1, struct: 1 } },
  broadside: { kind: 'shell',  range: 6.6, dmg: 72,  cd: 1.3, arc: .2, speed: 15, splash: 1.1, mult: { flesh: .5, plate: .85, light: 1.1, heavy: 1.05, struct: 1.3 } },
  scald:     { kind: 'steam',  range: 2.4, dmg: 7,   cd: .15, arc: 9,  mult: { flesh: .85, plate: .7, light: .25, heavy: .12, struct: .1 } },
  tgat:      { kind: 'gat',    range: 6.8, dmg: 8,   cd: .13, arc: .25, mult: { flesh: 1.4, plate: .75, light: .95, heavy: .3, struct: .2 } },
  tcannon:   { kind: 'shell',  range: 7.8, dmg: 115, cd: 2.3, arc: .12, speed: 17, splash: .9, mult: { flesh: .45, plate: .9, light: 1.2, heavy: 1.25, struct: 1 } },
  bomb:      { kind: 'bomb',   range: 0,   dmg: 130, cd: 1,   arc: 9,  splash: 1.6, walls: true, mult: { flesh: .8, plate: 1, light: 1.15, heavy: 1.25, struct: 1 } },
};

/* cls: movement class. foot = open ground and forest; wheel = open ground only; mech = tramples forest. */
const UNITS = {
  swordsman: { name: 'Steam Swordsman', tab: 'infantry', cost: 150, time: 5, hp: 165, armor: 'flesh', speed: 2.4, r: .28, sight: 7, cls: 'foot', weapons: ['sabre'], charge: 1.8, req: ['barracks'],
    desc: 'Boiler-driven blade. Bursts into a charge when an enemy is close.', good: 'Riflemen, undefended buildings', bad: 'Gatlings, assault bikes', key: 'Z' },
  rifleman: { name: 'Flintlock Rifleman', tab: 'infantry', cost: 200, time: 6, hp: 130, armor: 'flesh', speed: 2.1, r: .27, sight: 8, cls: 'foot', weapons: ['flintlock'], req: ['barracks'],
    desc: 'Long-barrelled line infantry. Deadly in numbers, thin-skinned alone.', good: 'Infantry at range', bad: 'Tanks, gatlings', key: 'X' },
  trooper: { name: 'Heavy Steam Trooper', tab: 'infantry', cost: 500, time: 11, hp: 380, armor: 'plate', speed: 1.6, r: .38, sight: 7.5, cls: 'foot', weapons: ['lance'], req: ['barracks', 'factory'],
    desc: 'Riveted brass armour and a shoulder-fired rocket lance.', good: 'Tanks, mechs, buildings', bad: 'Massed riflemen, swordsmen', key: 'C' },
  collector: { name: 'Coal Collector', tab: 'coal', cost: 1000, time: 13, hp: 900, armor: 'heavy', speed: 2.7, r: .62, sight: 6, cls: 'wheel', veh: true, turn: 3.4, acc: 5, weapons: [], harvest: { load: 500, mine: 62, unload: 190 }, req: ['refinery'],
    desc: 'Built at a refinery. Digs coal and hauls it home by itself.', good: 'Income', bad: 'Everything that shoots', key: 'Z' },
  bike: { name: 'Steam Assault Bike', tab: 'vehicles', cost: 550, time: 9, hp: 350, armor: 'light', speed: 5.6, r: .42, sight: 10, cls: 'wheel', veh: true, turn: 6, acc: 9, weapons: ['twin'], mobile: true, req: ['factory'],
    desc: 'The fastest thing on the field. Fires its twin gatlings on the move.', good: 'Infantry, collectors, scouting', bad: 'Tanks, cannon turrets', key: 'X' },
  tank: { name: 'Steam Tank', tab: 'vehicles', cost: 1000, time: 15, hp: 760, armor: 'heavy', speed: 2.6, r: .64, sight: 8, cls: 'wheel', veh: true, turn: 2.6, acc: 4, turret: 2.8, weapons: ['cannon'], mobile: true, crush: true, req: ['factory'],
    desc: 'Armoured backbone. Shells on the move and crushes light infantry.', good: 'Vehicles, buildings', bad: 'Heavy troopers', key: 'C' },
  mech: { name: 'Steam Mech', tab: 'vehicles', cost: 2200, time: 30, hp: 2100, armor: 'heavy', speed: 1.75, r: .74, sight: 9, cls: 'mech', veh: true, turn: 2.4, acc: 3, turret: 2.2, weapons: ['broadside', 'scald'], mobile: true, crush: true, req: ['factory', 'barracks', 'refinery'],
    desc: 'Walking furnace. Broadside cannon, scalding steam vents, tramples forest.', good: 'Nearly everything', bad: 'Massed heavy troopers', key: 'V' },
};

const BUILDINGS = {
  refinery: { name: 'Resource Refinery', short: 'Refinery', tab: 'works', cost: 2000, time: 16, hp: 2400, w: 3, h: 3, sight: 7, reach: 7, req: ['hq'], makes: 'coal',
    desc: 'Turns coal into credits. Arrives with one free Coal Collector and builds more of them.', key: 'Z' },
  crane: { name: 'Construction Crane', short: 'Crane', tab: 'works', cost: 1500, time: 14, hp: 1500, w: 2, h: 2, sight: 7, reach: 7, req: ['hq', 'refinery'], makes: 'works',
    desc: 'Puts up a building at the same time as the headquarters. Every extra crane adds one more.', key: 'M' },
  barracks: { name: 'Infantry Barracks', short: 'Barracks', tab: 'works', cost: 500, time: 9, hp: 1700, w: 3, h: 3, sight: 7, reach: 7, req: ['hq'], makes: 'infantry', heals: 'foot',
    desc: 'Musters infantry. Wounded infantry nearby slowly recover.', key: 'X' },
  factory: { name: 'Vehicle Factory', short: 'Factory', tab: 'works', cost: 1800, time: 20, hp: 2800, w: 4, h: 3, sight: 7, reach: 7, req: ['hq', 'refinery'], makes: 'vehicles', heals: 'veh',
    desc: 'Assembles vehicles. Damaged vehicles nearby are slowly repaired.', key: 'C' },
  gatling: { name: 'Gatling Turret', tab: 'works', cost: 650, time: 9, hp: 950, w: 2, h: 2, sight: 8.5, reach: 4, req: ['hq', 'barracks'], turretB: true, turret: 5, weapons: ['tgat'],
    desc: 'Rotary defensive turret.', good: 'Infantry, bikes', bad: 'Tanks, mechs', key: 'V' },
  bombard: { name: 'Cannon Turret', tab: 'works', cost: 1000, time: 13, hp: 1200, w: 2, h: 2, sight: 9, reach: 4, req: ['hq', 'factory'], turretB: true, turret: 2.2, weapons: ['tcannon'],
    desc: 'Heavy defensive turret with the longest reach on the field.', good: 'Tanks, mechs, bikes', bad: 'Massed infantry', key: 'B' },
  hq: { name: 'Command Headquarters', label: 'Headquarters', short: 'HQ', tab: 'works', cost: 3000, time: 40, hp: 5000, w: 4, h: 4, sight: 10, reach: 11, req: [], max: 1, makes: 'works',
    desc: 'Directs all construction. Lose it and nothing else can be built until it is replaced.', key: 'N' },
};

/* Rules and the computer player speak of roles ("refinery"), never of one faction's own names. */
for (const [k, d] of Object.entries(UNITS)) { d.type = k; d.role = d.role || k; d.fac = d.fac || 'iron'; d.unit = true; d.weapons = d.weapons.map(w => WEAPONS[w]); }
for (const [k, d] of Object.entries(BUILDINGS)) { d.type = k; d.role = d.role || k; d.fac = d.fac || 'iron'; d.bld = true; d.armor = 'struct'; d.weapons = (d.weapons || []).map(w => WEAPONS[w]); }
const DEFS = { ...UNITS, ...BUILDINGS };
const TAB_ROLES = {
  works: ['refinery', 'barracks', 'factory', 'crane', 'gatling', 'bombard', 'hq'],
  infantry: ['swordsman', 'rifleman', 'trooper'],
  vehicles: ['bike', 'tank', 'mech'],
  coal: ['collector'],
};

/* Called in with command points. r is the marked area, time the wait before anything lands. */
const STRATS = {
  drop: { name: 'Reinforcement Drop', short: 'Drop', warn: 'Enemy reinforcements are landing', cost: 1, r: 1.7, time: 2.6, key: 'J', slot: 0, crew: ['swordsman', 'swordsman', 'rifleman', 'rifleman'], hint: 'Click where the soldiers should land',
    desc: 'An airship lets down two swordsmen and two riflemen anywhere you can see.' },
  strike: { name: 'Airstrike', short: 'Airstrike', warn: 'Airstrike incoming. Move your troops', cost: 2, r: 3.1, time: 2.8, key: 'K', slot: 1, bombs: 9, weapon: WEAPONS.bomb, hint: 'Click where the bombs should fall',
    desc: 'An airship bombs an area you can see. It hurts a whole group, buildings included, but will not wipe out an army.' },
};
const FACTIONS = {
  iron: { name: 'The Cinderhall Consortium', kind: {}, tabs: {}, calls: ['drop', 'strike'] },
};
for (const d of Object.values(DEFS)) FACTIONS[d.fac].kind[d.role] = d.type;
for (const f of Object.values(FACTIONS)) for (const t in TAB_ROLES) f.tabs[t] = TAB_ROLES[t].map(r => f.kind[r]);

const RULES = {
  cpHit: 1 / 13000, cpKill: 1 / 13000, cpMake: 1 / 40000,  // command points per credit of damage done, of kills, and of things built
  crush: .34, crushGap: .9,                                 // driving over light infantry takes this share of its health, this often
  credits: 5000, queueMax: 30, dt: 1 / 30,
  coalPerTile: 480, coalRegen: .3, healRate: .018, healRange: 5,
  repairRate: .045, repairCost: .35, sellBack: .5,
};

const LEVELS = {
  apprentice: { name: 'Apprentice', income: .8,  think: 1.6, wave: 5,  waveGrow: 2, firstAttack: 300, gap: 150, turrets: 2, collectors: 2, build: .65, harass: false, cranes: 0, nerve: .3, grow: 0, yards: 1, purse: 0 },
  foreman:    { name: 'Foreman',    income: 1,   think: .8,  wave: 7,  waveGrow: 3, firstAttack: 200, gap: 100, turrets: 4, collectors: 4, build: 1,   harass: true, cranes: 1, nerve: .7, grow: 1, yards: 3, purse: 1500 },
  baron:      { name: 'Baron',      income: 1.3, think: .4,  wave: 9,  waveGrow: 4, firstAttack: 140, gap: 65,  turrets: 6, collectors: 5, build: 1.15, harass: true, cranes: 2, nerve: 1, grow: 1.25, yards: 4, purse: 1300 },
};
