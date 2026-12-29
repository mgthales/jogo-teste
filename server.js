import express from 'express';
import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import { randomUUID } from 'crypto';
import path from 'path';
import { readFile, writeFile } from 'fs/promises';
import { fileURLToPath } from 'url';
import { DEFAULT_MAP, MAPS, MAP_BOUNDS, MAP_LAYOUT_SCALE } from './src/mapdata.js';
import { EYE, lineOfSight, nearestFree, setWorldMap, traceShot, stepGrenade } from './server/world.js';
import { BOT_NAMES, DIFFICULTIES, createBotState, onBotDamaged, onShotHeard, resetBotState, updateBot } from './server/bots.js';

const __dirname=path.dirname(fileURLToPath(import.meta.url));
const app=express();
app.use(express.json({limit:'1mb'}));
const mapEditsFile=path.join(path.dirname(fileURLToPath(import.meta.url)),'map-edits.json');
let customMapEdits={};
try { customMapEdits=JSON.parse(await readFile(mapEditsFile,'utf8')); } catch { customMapEdits={}; }
app.get('/api/maps/:map/edit', (req,res)=>{
  const key=req.params.map;
  if(!Object.hasOwn(MAPS,key))return res.status(404).json({error:'Mapa não encontrado.'});
  res.json({map:key,items:customMapEdits[key]||[]});
});
app.put('/api/maps/:map/edit', async (req,res)=>{
  const key=req.params.map;
  if(!Object.hasOwn(MAPS,key))return res.status(404).json({error:'Mapa não encontrado.'});
  const items=req.body?.items;
  if(!Array.isArray(items)||items.length>500)return res.status(400).json({error:'Lista de objetos inválida (máximo 500).'});
  const allowed=new Set(['wall','block','floor','pillar','ramp','tree']);
  const clean=[];
  for(const item of items){
    if(!item||!allowed.has(item.type))return res.status(400).json({error:'Tipo de objeto inválido.'});
    const values=['x','y','z','rx','ry','rz','sx','sy','sz'];
    if(values.some(k=>!Number.isFinite(Number(item[k]??0))))return res.status(400).json({error:'Transformação inválida.'});
    const entry={type:item.type};
    for(const k of values)entry[k]=Number(item[k]??(k.startsWith('s')?1:0));
    if(item.color!==undefined)entry.color=Math.max(0,Math.min(0xffffff,Number(item.color)||0));
    clean.push(entry);
  }
  customMapEdits[key]=clean;
  try { await writeFile(mapEditsFile,JSON.stringify(customMapEdits,null,2)); }
  catch { return res.status(500).json({error:'Não foi possível gravar o mapa no servidor.'}); }
  if(game.map===key)setWorldMap(key,clean);
  broadcast({type:'mapEdits',map:key,items:clean});
  res.json({ok:true,map:key,count:clean.length});
});
const server=createServer(app);
const wss=new WebSocketServer({server,maxPayload:4096});
const players=new Map();
const PORT=Number(process.env.PORT||3001);
const WEAPONS={
  knife:{price:0,damage:55,magazine:0,reserve:0,fireDelay:520,reloadTime:0},
  scout:{price:0,damage:72,magazine:10,reserve:30,fireDelay:1150,reloadTime:2300},
  pistol:{price:0,damage:34,magazine:12,reserve:48,fireDelay:250,reloadTime:1300},
  deagle:{price:700,damage:60,magazine:7,reserve:35,fireDelay:450,reloadTime:1900},
  ak47:{price:2700,damage:34,magazine:30,reserve:90,fireDelay:105,reloadTime:2400},
  m4a1:{price:3100,damage:28,magazine:30,reserve:90,fireDelay:85,reloadTime:2100}
};
const HEADSHOT_MULTIPLIER=2.5;
const GRENADE={price:300,max:2,fuse:2200,speed:17,lift:3,radius:7,damage:110,delay:900};
const STREAKS={3:'EM SEQUÊNCIA',5:'IMPARÁVEL',7:'DOMINANDO',10:'LENDÁRIO'};
const STREAK_BONUS=200;
let grenades=[];
const RESPAWN_MS=3000;
const KILL_LIMIT=Number(process.env.KILL_LIMIT||10);
const TEAM_KILL_LIMIT=Number(process.env.TEAM_KILL_LIMIT||50);
const TEAM_NAMES={A:'AZUL',B:'LARANJA'};
const ROUND_MS=Number(process.env.ROUND_MS||5*60*1000);
const INTERMISSION_MS=Number(process.env.INTERMISSION_MS||8000);
const MAX_BOTS=7;
// Compensação de latência: o atirador vê os outros um pouco no passado (meia ida e volta
// da rede + suavização do cliente). O servidor volta no tempo esse tanto para conferir o tiro.
const INTERP_MS=90;
const MAX_REWIND_MS=300;
const HISTORY_MS=1000;
setWorldMap(DEFAULT_MAP,customMapEdits[DEFAULT_MAP]||[]);
const round={number:1,endsAt:Date.now()+ROUND_MS,over:null,timer:null};
// mode: 'ffa' (todos contra todos) ou 'tdm' (equipes)
const game={mode:'ffa',map:DEFAULT_MAP,teamKills:{A:0,B:0}};
const teamMode=()=>game.mode==='tdm';
const mataPomboMode=()=>game.mode==='mata-pombo';
const allowedWeapons=()=>mataPomboMode()?new Set(['knife','scout']):new Set(Object.keys(WEAPONS).filter(key=>key!=='scout'));
const enemies=(a,b)=>a!==b&&(!teamMode()||a.team!==b.team);
const killLimit=()=>teamMode()?TEAM_KILL_LIMIT:KILL_LIMIT;
const bots={difficulty:'normal'};

const humans=()=>[...players.values()].filter(p=>!p.bot);
const botList=()=>[...players.values()].filter(p=>p.bot);

// Sorteia entre os três pontos de renascimento mais distantes dos inimigos vivos
// Em equipes, cada time nasce do seu lado do mapa (azul em z<0, laranja em z>0)
function spawnPoint(self){
  const foes=[...players.values()].filter(p=>p!==self&&!p.dead&&(!self||enemies(self,p)));
  const scale=MAP_LAYOUT_SCALE[game.map] ?? 1;
  const spawns=MAPS[game.map].spawns.map(([x,z])=>[x*scale,z*scale]);
  const side=teamMode()&&self?.team?spawns.filter(([,z])=>self.team==='A'?z<0:z>0):spawns;
  const ranked=side.map(([x,z])=>({x,z,y:0,safety:Math.min(99,...foes.map(p=>Math.hypot(p.x-x,p.z-z)))+Math.random()}))
    .sort((a,b)=>b.safety-a.safety);
  const pool=foes.length?ranked.slice(0,3):ranked;
  const {x,y,z}=pool[Math.floor(Math.random()*pool.length)];
  return{...nearestFree(x,z),y};
}

app.use(express.static(path.join(__dirname,'dist')));
app.get('/health',(req,res)=>res.json({ok:true,players:humans().length,bots:botList().length}));
const send=(ws,data)=>{if(ws&&ws.readyState===1)ws.send(JSON.stringify(data));};
function sendEconomy(p){const state=p.weaponAmmo[p.currentWeapon]||{ammo:0,reserve:0};send(p.ws,{type:'economy',money:p.money,currentWeapon:p.currentWeapon,ammo:state.ammo,reserve:state.reserve,ownedWeapons:[...p.ownedWeapons],grenades:p.grenades});}
function broadcast(data,except=null){for(const p of players.values())if(p.ws&&p.ws!==except)send(p.ws,data);}
const feed=(text,except)=>broadcast({type:'feed',text},except);

function cancelReload(p){clearTimeout(p.reloadTimer);p.reloadTimer=null;}
function startReload(p){
  const weapon=WEAPONS[p.currentWeapon],state=p.weaponAmmo[p.currentWeapon];
  if(p.dead||p.reloadTimer||state.ammo>=weapon.magazine||state.reserve<=0)return;
  send(p.ws,{type:'reloading',duration:weapon.reloadTime});
  p.reloadTimer=setTimeout(()=>{
    p.reloadTimer=null;
    const amount=Math.min(weapon.magazine-state.ammo,state.reserve);state.ammo+=amount;state.reserve-=amount;sendEconomy(p);
  },weapon.reloadTime);
}
function buyWeapon(p,key){
  if(mataPomboMode())return'Neste modo, use apenas a SSG 08 e a faca.';
  if(key==='scout')return'A SSG 08 só está disponível no modo Mata-Pombo.';
  if(key==='grenade'){
    if(p.grenades>=GRENADE.max)return'Você já leva o máximo de granadas.';
    if(p.money<GRENADE.price)return'Dinheiro insuficiente.';
    p.money-=GRENADE.price;p.grenades++;sendEconomy(p);return null;
  }
  const weapon=Object.hasOwn(WEAPONS,key)?WEAPONS[key]:null;
  if(!weapon)return'Arma inválida.';
  if(p.ownedWeapons.has(key))return'Você já possui essa arma.';
  if(p.money<weapon.price)return'Dinheiro insuficiente.';
  cancelReload(p);p.money-=weapon.price;p.ownedWeapons.add(key);p.currentWeapon=key;p.weaponAmmo[key]={ammo:weapon.magazine,reserve:weapon.reserve};
  sendEconomy(p);return null;
}
// Bots compram o melhor fuzil que der; às vezes gastam na Desert Eagle
function botShop(p){
  if(mataPomboMode()){
    cancelReload(p);p.ownedWeapons=new Set(['knife','scout']);p.currentWeapon='scout';
    p.weaponAmmo.scout={ammo:WEAPONS.scout.magazine,reserve:WEAPONS.scout.reserve};
    return;
  }
  for(const key of ['m4a1','ak47'])if(!p.ownedWeapons.has(key)&&p.money>=WEAPONS[key].price){buyWeapon(p,key);return;}
  if(!p.ownedWeapons.has('deagle')&&p.money>=WEAPONS.deagle.price&&Math.random()<.4)buyWeapon(p,'deagle');
  const best=['m4a1','ak47','deagle','pistol'].find(k=>p.ownedWeapons.has(k));
  if(best!==p.currentWeapon){cancelReload(p);p.currentWeapon=best;}
}
function respawn(p){
  clearTimeout(p.respawnTimer);cancelReload(p);
  for(const key of p.ownedWeapons)p.weaponAmmo[key]={ammo:WEAPONS[key].magazine,reserve:WEAPONS[key].reserve};
  Object.assign(p,spawnPoint(p),{health:100,dead:false,crouching:false});
  if(p.bot){p.yaw=Math.atan2(p.x,p.z);resetBotState(p);botShop(p);}
  send(p.ws,{type:'respawn',x:p.x,z:p.z});sendEconomy(p);
}
function resetPlayer(p){
  const loadout=mataPomboMode()?['knife','scout']:['knife','pistol'];
  Object.assign(p,{kills:0,deaths:0,money:800,currentWeapon:mataPomboMode()?'scout':'pistol',grenades:0,streak:0,ownedWeapons:new Set(loadout),weaponAmmo:{}});
  respawn(p);
}
function makePlayer(id,name,ws,bot=false){
  const p={id,name,team:null,x:0,y:0,z:0,yaw:0,health:100,ws,bot:bot?createBotState():null,rtt:0,history:[],
    money:800,currentWeapon:'pistol',ownedWeapons:new Set(['knife','pistol']),weaponAmmo:{},lastShot:0,lastThrow:0,grenades:0,streak:0,kills:0,deaths:0,dead:false,crouching:false,reloadTimer:null,respawnTimer:null};
  return p;
}
const scores=()=>[...players.values()].map(({id,name,kills,deaths,team})=>({id,name,kills,deaths,team}));
function endRound(){
  let winner=null;
  if(teamMode()){
    const {A,B}=game.teamKills;
    winner=A===B?null:`Equipe ${TEAM_NAMES[A>B?'A':'B']} (${Math.max(A,B)} × ${Math.min(A,B)})`;
  }else{
    const ranking=scores().sort((a,b)=>b.kills-a.kills||a.deaths-b.deaths);
    const [first,second]=ranking;
    const tie=!first||first.kills===0||(second&&second.kills===first.kills&&second.deaths===first.deaths);
    winner=tie?null:first.name;
  }
  grenades=[];
  round.over={type:'roundEnd',round:round.number,winner,nextAt:Date.now()+INTERMISSION_MS};
  for(const p of players.values()){clearTimeout(p.respawnTimer);cancelReload(p);}
  broadcast({...round.over,nextIn:INTERMISSION_MS});
  round.timer=setTimeout(startRound,INTERMISSION_MS);
}
function startRound(){
  clearTimeout(round.timer);round.timer=null;
  grenades=[];
  round.number++;round.over=null;round.endsAt=Date.now()+ROUND_MS;game.teamKills={A:0,B:0};
  broadcast({type:'roundStart',round:round.number});
  for(const p of players.values())resetPlayer(p);
}
function kill(shooter,target,headshot,weaponUsed=shooter.currentWeapon){
  const suicide=shooter===target,ended=target.streak;
  target.dead=true;target.health=0;target.deaths++;target.streak=0;target.grenades=0;
  if(!suicide){shooter.kills++;if(!shooter.dead)shooter.streak++;shooter.money+=headshot?600:300;}
  const title=!suicide&&!shooter.dead&&STREAKS[shooter.streak];
  if(title)shooter.money+=STREAK_BONUS;
  cancelReload(target);sendEconomy(shooter);sendEconomy(target);
  send(target.ws,{type:'death',killer:shooter.name,weapon:weaponUsed,headshot,respawnIn:RESPAWN_MS});
  broadcast({type:'feed',text:`${shooter.name} eliminou ${target.name}${headshot?' na cabeça':''}.`,
    kill:{killer:shooter.name,killerId:shooter.id,killerTeam:shooter.team,victim:target.name,victimId:target.id,victimTeam:target.team,weapon:weaponUsed,headshot}});
  if(title)broadcast({type:'streak',id:shooter.id,name:shooter.name,count:shooter.streak,title});
  if(!suicide&&ended>=3)feed(`${shooter.name} acabou com a sequência de ${target.name} (${ended}).`);
  target.respawnTimer=setTimeout(()=>respawn(target),RESPAWN_MS);
  if(suicide)return;
  if(teamMode()){if(++game.teamKills[shooter.team]>=TEAM_KILL_LIMIT)endRound();}
  else if(shooter.kills>=KILL_LIMIT)endRound();
}

// ---------- Histórico de posições para conferir tiros no passado ----------
function record(now){
  for(const p of players.values()){
    p.history.push({t:now,x:p.x,y:p.y,z:p.z,dead:p.dead,crouching:!!p.crouching});
    while(p.history.length&&p.history[0].t<now-HISTORY_MS)p.history.shift();
  }
}
function positionAt(p,t,now){
  const h=p.history;
  const points=[...h,{t:now,x:p.x,y:p.y,z:p.z,dead:p.dead,crouching:!!p.crouching}];
  if(t<=points[0].t)return points[0];
  for(let i=points.length-1;i>0;i--){
    const a=points[i-1],b=points[i];
    if(a.t>t)continue;
    if(a.dead||b.dead)return{dead:true};
    if(b.t===a.t||Math.hypot(b.x-a.x,b.z-a.z)>4)return t-a.t<b.t-t?a:b; // renasceu: não interpola
    const k=(t-a.t)/(b.t-a.t);
    return{x:a.x+(b.x-a.x)*k,y:a.y+(b.y-a.y)*k,z:a.z+(b.z-a.z)*k,dead:false,crouching:k<.5?!!a.crouching:!!b.crouching};
  }
  return points[points.length-1];
}
const rewindFor=p=>p.bot?0:Math.min(MAX_REWIND_MS,p.rtt/2+INTERP_MS);

// Dispara a arma atual na direção dada e resolve o acerto aqui no servidor.
function fireWeapon(shooter,dir){
  const now=Date.now();
  const state=shooter.weaponAmmo[shooter.currentWeapon];
  shooter.lastShot=now;state.ammo--;sendEconomy(shooter);
  onShotHeard(botList(),shooter,now);
  const at=now-rewindFor(shooter);
  const targets=[];
  for(const p of players.values()){
    if(p.dead||!enemies(shooter,p))continue; // sem fogo amigo: a bala atravessa aliados
    const pos=positionAt(p,at,now);
    if(!pos.dead)targets.push({player:p,pos});
  }
  const origin=[shooter.x,shooter.y+(shooter.crouching?1.05:EYE),shooter.z];
  const hit=traceShot(origin,dir,targets);
  // Todos (menos o atirador, que já desenhou o próprio tiro) recebem a linha do tiro para o traçante e a marca
  const r=v=>Math.round(v*1000)/1000;
  broadcast({type:'shot',shooter:shooter.id,weapon:shooter.currentWeapon,origin:origin.map(r),dir:dir.map(r),distance:r(hit.distance),player:!!hit.player},shooter.ws);
  if(!hit.player)return;
  const target=hit.player,headshot=hit.headshot,weapon=WEAPONS[shooter.currentWeapon];
  target.health-=Math.round(weapon.damage*(headshot?HEADSHOT_MULTIPLIER:1));
  const killed=target.health<=0;
  send(target.ws,{type:'hit',target:target.id,health:Math.max(0,target.health),from:{x:r(shooter.x),z:r(shooter.z)}});
  send(shooter.ws,{type:'hitConfirm',target:target.id,killed,headshot});
  if(target.bot)onBotDamaged(target,shooter,now);
  if(killed)kill(shooter,target,headshot);
}

// ---------- Granadas ----------
function throwGrenade(p,dir){
  const now=Date.now();
  if(p.grenades<=0||now-p.lastThrow<GRENADE.delay)return;
  p.grenades--;p.lastThrow=now;sendEconomy(p);
  const v=dir.map(n=>n*GRENADE.speed);v[1]+=GRENADE.lift;
  grenades.push({id:randomUUID(),owner:p,p:[p.x,p.y+(p.crouching?1.05:EYE),p.z],v,explodeAt:now+GRENADE.fuse});
}
function explode(g){
  const owner=g.owner,origin=[g.p[0],g.p[1]+.2,g.p[2]];
  const r=v=>Math.round(v*1000)/1000;
  broadcast({type:'explosion',pos:g.p.map(r)});
  for(const target of [...players.values()]){
    // fere inimigos e o próprio dono; aliados não
    if(round.over||target.dead||(target!==owner&&!enemies(owner,target)))continue;
    const chest=[target.x,target.y+(target.crouching?.7:1.2),target.z];
    const head=[target.x,target.y+(target.crouching?1.1:1.75),target.z];
    const dist=Math.hypot(chest[0]-g.p[0],chest[1]-g.p[1],chest[2]-g.p[2]);
    if(dist>=GRENADE.radius||(!lineOfSight(origin,chest)&&!lineOfSight(origin,head)))continue;
    target.health-=Math.round(GRENADE.damage*Math.min(1,1.2*(1-dist/GRENADE.radius)));
    const killed=target.health<=0;
    send(target.ws,{type:'hit',target:target.id,health:Math.max(0,target.health),from:{x:r(g.p[0]),z:r(g.p[2])}});
    if(target!==owner){
      send(owner.ws,{type:'hitConfirm',target:target.id,killed,headshot:false});
      if(target.bot)onBotDamaged(target,owner,Date.now());
    }
    if(killed)kill(owner,target,false,'grenade');
  }
}
function updateGrenades(now,dt){
  for(const g of [...grenades]){
    if(!players.has(g.owner.id)){grenades=grenades.filter(o=>o!==g);continue;}
    stepGrenade(g,dt);
    if(now>=g.explodeAt){grenades=grenades.filter(o=>o!==g);explode(g);}
  }
}

// ---------- Equipes ----------
// Humanos ficam no time em que entraram; os bots são redistribuídos para equilibrar
function rebalance(){
  if(!teamMode()){for(const p of players.values())p.team=null;return;}
  const count={A:0,B:0};
  for(const p of humans())if(p.team)count[p.team]++;
  for(const p of humans())if(!p.team){p.team=count.A<=count.B?'A':'B';count[p.team]++;}
  for(const bot of botList()){
    const team=count.A<=count.B?'A':'B';count[team]++;
    if(bot.team!==team){const had=bot.team;bot.team=team;if(had&&!bot.dead&&!round.over)respawn(bot);}
  }
}
// Modo e mapa escolhidos por quem entra valem para a partida inteira
function setMatch(mode,map,by){
  const newMode=(mode==='ffa'||mode==='tdm'||mode==='mata-pombo')&&mode!==game.mode;
  const newMap=Object.hasOwn(MAPS,map)&&map!==game.map;
  if(!newMode&&!newMap)return false;
  if(newMap){
    game.map=map;setWorldMap(map,customMapEdits[map]||[]);
    broadcast({type:'map',map});
    if(by)feed(`${by} mudou o mapa para ${MAPS[map].name}. Novo round!`);
  }
  if(newMode){
    game.mode=mode;
    for(const p of players.values())p.team=null;
    rebalance();
    if(by)feed(`${by} mudou o modo para ${mode==='tdm'?'equipes':mode==='mata-pombo'?'Mata-Pombo':'todos contra todos'}. Novo round!`);
  }
  round.number--;startRound(); // começa do zero com o novo modo/mapa
  return true;
}

// ---------- Bots ----------
function setBots(count,difficulty,by){
  count=Math.max(0,Math.min(MAX_BOTS,Math.floor(count)));
  if(Object.hasOwn(DIFFICULTIES,difficulty))bots.difficulty=difficulty;
  const current=botList();
  for(const bot of current.slice(count)){clearTimeout(bot.respawnTimer);cancelReload(bot);players.delete(bot.id);}
  const used=new Set(current.map(b=>b.name));
  for(let i=current.length;i<count;i++){
    const name='BOT '+BOT_NAMES.find(n=>!used.has('BOT '+n));used.add(name);
    const bot=makePlayer('bot-'+randomUUID(),name,null,true);
    players.set(bot.id,bot);rebalance();resetPlayer(bot);
  }
  rebalance();
  if(by)feed(count?`${by} colocou ${count} bot${count>1?'s':''} (${DIFFICULTIES[bots.difficulty].label}).`:`${by} tirou os bots.`);
}
const botApi={
  players:null,difficulty:null,enemies,
  fire(p,dir,factor){
    const weapon=WEAPONS[p.currentWeapon],state=p.weaponAmmo[p.currentWeapon];
    if(p.reloadTimer||Date.now()-p.lastShot<weapon.fireDelay*factor)return false;
    if(state.ammo<=0){startReload(p);return false;}
    fireWeapon(p,dir);return true;
  },
  reload:startReload,
  ammo:p=>({ammo:p.weaponAmmo[p.currentWeapon].ammo,magazine:WEAPONS[p.currentWeapon].magazine})
};
let lastBotTick=Date.now();
setInterval(()=>{
  const now=Date.now(),dt=Math.min(.1,(now-lastBotTick)/1000);lastBotTick=now;
  if(round.over)return;
  botApi.players=[...players.values()];botApi.difficulty=bots.difficulty;botApi.mataPombo=mataPomboMode();
  for(const bot of botList())if(!bot.dead)updateBot(bot,botApi,now,dt);
},60);

wss.on('connection',ws=>{
  const id=randomUUID();
  ws.on('error',()=>{}); // sem isso, um quadro inválido ou grande demais encerra o processo
  const handle=raw=>{
    let msg;try{msg=JSON.parse(raw.toString());}catch{return;}
    if(!msg||typeof msg!=='object')return;
    if(msg.type==='join'){
      if(players.has(id))return;
      const name=String(msg.name||'Player').slice(0,16).replace(/[<>]/g,'');
      const existing=[...players.values()].map(p=>({id:p.id,name:p.name,x:p.x,y:p.y,z:p.z,yaw:p.yaw}));
      if(humans().length===0&&!round.over)round.endsAt=Date.now()+ROUND_MS;
      const player=makePlayer(id,name,ws);
      players.set(id,player);
      send(ws,{type:'init',id,players:existing,map:game.map});
      feed(`${name} entrou na partida.`,ws);
      const reset=setMatch(String(msg.mode||''),String(msg.map||''),name);
      rebalance();
      const count=Number(msg.bots);
      if(Number.isFinite(count)&&count>=0&&(count!==botList().length||msg.difficulty!==bots.difficulty))setBots(count,String(msg.difficulty||''),name);
      if(!reset)resetPlayer(player);
      if(mataPomboMode())botShop(player);
      if(round.over)send(ws,{...round.over,nextIn:round.over.nextAt-Date.now()});
    }
    if(msg.type==='pong'){
      const p=players.get(id),sample=Date.now()-Number(msg.t);
      if(p&&sample>=0&&sample<2000)p.rtt=p.rtt?p.rtt*.7+sample*.3:sample;
    }
    if(msg.type==='move'){
      const p=players.get(id);if(!p||p.dead||round.over)return;
      // Basic server-side bounds validation. Production games need stronger anti-cheat.
      const bound=MAP_BOUNDS[game.map]??21;
      p.x=Math.max(-bound,Math.min(bound,Number(msg.x)||0));
      p.z=Math.max(-bound,Math.min(bound,Number(msg.z)||0));
      p.y=Math.max(0,Math.min(mataPomboMode()?9:5,Number(msg.y)||0));
      p.yaw=Number(msg.yaw)||0;
      p.crouching=msg.crouching===true;
    }
    if(msg.type==='buy'){
      const p=players.get(id);if(!p||round.over)return;
      const error=buyWeapon(p,String(msg.weapon||''));
      send(p.ws,{type:'purchase',ok:!error,message:error||'Arma comprada!'});
    }
    if(msg.type==='switchWeapon'){
      const p=players.get(id);if(!p)return;const key=String(msg.weapon||'');
      if(allowedWeapons().has(key)&&p.ownedWeapons.has(key)&&p.currentWeapon!==key){cancelReload(p);p.currentWeapon=key;sendEconomy(p);}
    }
    if(msg.type==='melee'){
      const p=players.get(id);const now=Date.now();
      if(!p||p.dead||round.over||p.currentWeapon!=='knife'||now-p.lastShot<WEAPONS.knife.fireDelay*0.6)return;
      p.lastShot=now;
      const fx=-Math.sin(p.yaw),fz=-Math.cos(p.yaw);
      let target=null,best=2.15;
      for(const other of players.values()){
        if(other.dead||!enemies(p,other))continue;
        const dx=other.x-p.x,dz=other.z-p.z,dist=Math.hypot(dx,dz);
        if(dist>best||dist<0.01)continue;
        if((dx*fx+dz*fz)/dist<0.55)continue;
        const eyeY=p.y+(p.crouching?1.05:EYE),chestY=other.y+(other.crouching?.7:1.2);
        if(!lineOfSight([p.x,eyeY,p.z],[other.x,chestY,other.z]))continue; // parede no caminho
        best=dist;target=other;
      }
      if(target){
        target.health-=WEAPONS.knife.damage;
        send(target.ws,{type:'hit',target:target.id,health:Math.max(0,target.health),from:{x:p.x,z:p.z}});
        send(p.ws,{type:'hitConfirm',target:target.id,killed:target.health<=0,headshot:false});
        if(target.bot)onBotDamaged(target,p,now);
        if(target.health<=0)kill(p,target,false);
      }
    }
    if(msg.type==='grenade'){
      const p=players.get(id);if(!p||p.dead||round.over||mataPomboMode())return;
      const dir=[Number(msg.dx),Number(msg.dy),Number(msg.dz)];const length=Math.hypot(...dir);
      if(!Number.isFinite(length)||length<.5)return;
      throwGrenade(p,dir.map(v=>v/length));
    }
    if(msg.type==='reload'){
      const p=players.get(id);if(p&&!round.over)startReload(p);
    }
    if(msg.type==='shoot'){
      const shooter=players.get(id);if(!shooter||shooter.dead||round.over)return;const weapon=WEAPONS[shooter.currentWeapon];
      const state=shooter.weaponAmmo[shooter.currentWeapon];const now=Date.now();
      // O cliente só informa para onde apontou; quem foi atingido é calculado aqui
      const dir=[Number(msg.dx),Number(msg.dy),Number(msg.dz)];const length=Math.hypot(...dir);
      if(!Number.isFinite(length)||length<.5)return;
      // Folga na cadência: a rede pode entregar dois tiros da rajada mais juntos
      if(shooter.reloadTimer||now-shooter.lastShot<weapon.fireDelay*0.6||state.ammo<=0){sendEconomy(shooter);return;}
      fireWeapon(shooter,dir.map(v=>v/length));
    }
  };
  ws.on('message',raw=>{
    try{handle(raw);}catch(error){console.error('Mensagem inválida ignorada:',error.message);}
  });
  ws.on('close',()=>{
    const p=players.get(id);if(!p)return;
    clearTimeout(p.respawnTimer);cancelReload(p);players.delete(id);feed(`${p.name} saiu da partida.`);
    if(!humans().length)setBots(0); // ninguém jogando: bots saem também
    else rebalance();
  });
});

let tick=0,lastTick=Date.now();
setInterval(()=>{
  const now=Date.now();
  if(!round.over)updateGrenades(now,Math.min(.1,(now-lastTick)/1000));
  lastTick=now;
  record(now);
  if(!round.over&&humans().length&&now>=round.endsAt)endRound();
  if(tick++%40===0)broadcast({type:'ping',t:now});
  const state=[...players.values()].map(({id,name,team,x,y,z,yaw,health,kills,deaths,dead,crouching,currentWeapon,bot})=>({id,name,team,x,y,z,yaw,health,kills,deaths,dead,crouching:!!crouching,weapon:currentWeapon,bot:!!bot}));
  broadcast({type:'state',players:state,round:round.number,timeLeft:round.over?0:Math.max(0,round.endsAt-now),killLimit:killLimit(),mode:game.mode,map:game.map,teamKills:game.teamKills,
    grenades:grenades.map(g=>({id:g.id,x:g.p[0],y:g.p[1],z:g.p[2]}))});
},50);

server.listen(PORT,'0.0.0.0',()=>console.log(`FPS server on http://localhost:${PORT}`));
