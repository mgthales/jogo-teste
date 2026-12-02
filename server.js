import express from 'express';
import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import { randomUUID } from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import { SPAWNS } from './src/mapdata.js';

const __dirname=path.dirname(fileURLToPath(import.meta.url));
const app=express();
const server=createServer(app);
const wss=new WebSocketServer({server});
const players=new Map();
const PORT=Number(process.env.PORT||3001);
const WEAPONS={
  pistol:{price:0,damage:34,magazine:12,reserve:48,fireDelay:250,reloadTime:1300},
  deagle:{price:700,damage:60,magazine:7,reserve:35,fireDelay:450,reloadTime:1900},
  ak47:{price:2700,damage:34,magazine:30,reserve:90,fireDelay:105,reloadTime:2400},
  m4a1:{price:3100,damage:28,magazine:30,reserve:90,fireDelay:85,reloadTime:2100}
};
const HEADSHOT_MULTIPLIER=2.5;
const RESPAWN_MS=3000;
const KILL_LIMIT=Number(process.env.KILL_LIMIT||10);
const ROUND_MS=Number(process.env.ROUND_MS||5*60*1000);
const INTERMISSION_MS=Number(process.env.INTERMISSION_MS||8000);
const round={number:1,endsAt:Date.now()+ROUND_MS,over:null};

// Sorteia entre os três pontos de renascimento mais distantes dos inimigos vivos
function spawnPoint(self){
  const enemies=[...players.values()].filter(p=>p!==self&&!p.dead);
  const ranked=SPAWNS.map(([x,z])=>({x,z,y:0,safety:Math.min(99,...enemies.map(p=>Math.hypot(p.x-x,p.z-z)))+Math.random()}))
    .sort((a,b)=>b.safety-a.safety);
  const pool=enemies.length?ranked.slice(0,3):ranked;
  const {x,y,z}=pool[Math.floor(Math.random()*pool.length)];
  return{x,y,z};
}

app.use(express.static(path.join(__dirname,'dist')));
app.get('/health',(req,res)=>res.json({ok:true,players:players.size}));
const send=(ws,data)=>{if(ws.readyState===1)ws.send(JSON.stringify(data));};
function sendEconomy(p){send(p.ws,{type:'economy',money:p.money,currentWeapon:p.currentWeapon,ammo:p.weaponAmmo[p.currentWeapon].ammo,reserve:p.weaponAmmo[p.currentWeapon].reserve,ownedWeapons:[...p.ownedWeapons]});}
function broadcast(data,except=null){for(const p of players.values())if(p.ws!==except)send(p.ws,data);}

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
function respawn(p){
  clearTimeout(p.respawnTimer);cancelReload(p);
  for(const key of p.ownedWeapons)p.weaponAmmo[key]={ammo:WEAPONS[key].magazine,reserve:WEAPONS[key].reserve};
  Object.assign(p,spawnPoint(p),{health:100,dead:false});
  send(p.ws,{type:'respawn',x:p.x,z:p.z});sendEconomy(p);
}
function resetPlayer(p){
  Object.assign(p,{kills:0,deaths:0,money:800,currentWeapon:'pistol',ownedWeapons:new Set(['pistol']),weaponAmmo:{}});
  respawn(p);
}
const scores=()=>[...players.values()].map(({id,name,kills,deaths})=>({id,name,kills,deaths}));
function endRound(){
  const ranking=scores().sort((a,b)=>b.kills-a.kills||a.deaths-b.deaths);
  const [first,second]=ranking;
  const tie=!first||first.kills===0||(second&&second.kills===first.kills&&second.deaths===first.deaths);
  round.over={type:'roundEnd',round:round.number,winner:tie?null:first.name,nextAt:Date.now()+INTERMISSION_MS};
  for(const p of players.values()){clearTimeout(p.respawnTimer);cancelReload(p);}
  broadcast({...round.over,nextIn:INTERMISSION_MS});
  setTimeout(()=>{
    round.number++;round.over=null;round.endsAt=Date.now()+ROUND_MS;
    broadcast({type:'roundStart',round:round.number});
    for(const p of players.values())resetPlayer(p);
  },INTERMISSION_MS);
}
function kill(shooter,target,headshot){
  target.dead=true;target.health=0;target.deaths++;shooter.kills++;shooter.money+=300;
  cancelReload(target);sendEconomy(shooter);
  send(target.ws,{type:'death',killer:shooter.name,weapon:shooter.currentWeapon,headshot,respawnIn:RESPAWN_MS});
  broadcast({type:'feed',text:`${shooter.name} eliminou ${target.name}${headshot?' na cabeça':''} (+$300).`});
  target.respawnTimer=setTimeout(()=>respawn(target),RESPAWN_MS);
  if(shooter.kills>=KILL_LIMIT)endRound();
}

wss.on('connection',ws=>{
  const id=randomUUID();
  ws.on('message',raw=>{
    let msg;try{msg=JSON.parse(raw.toString());}catch{return;}
    if(msg.type==='join'){
      const name=String(msg.name||'Player').slice(0,16).replace(/[<>]/g,'');
      const existing=[...players.values()].map(p=>({id:p.id,name:p.name,x:p.x,y:p.y,z:p.z,yaw:p.yaw}));
      const player={id,name,...spawnPoint(),yaw:0,health:100,ws,money:800,currentWeapon:'pistol',ownedWeapons:new Set(['pistol']),weaponAmmo:{pistol:{ammo:12,reserve:48}},lastShot:0,kills:0,deaths:0,dead:false,reloadTimer:null,respawnTimer:null};
      if(players.has(id))return;
      if(players.size===0&&!round.over)round.endsAt=Date.now()+ROUND_MS;
      players.set(id,player);
      send(ws,{type:'init',id,players:existing});
      send(ws,{type:'respawn',x:player.x,z:player.z});
      sendEconomy(player);
      if(round.over)send(ws,{...round.over,nextIn:round.over.nextAt-Date.now()});
      broadcast({type:'feed',text:`${name} entrou na partida.`},ws);
    }
    if(msg.type==='move'){
      const p=players.get(id);if(!p||p.dead||round.over)return;
      // Basic server-side bounds validation. Production games need stronger anti-cheat.
      p.x=Math.max(-21,Math.min(21,Number(msg.x)||0));
      p.z=Math.max(-21,Math.min(21,Number(msg.z)||0));
      p.y=Math.max(0,Math.min(5,Number(msg.y)||0));
      p.yaw=Number(msg.yaw)||0;
    }
    if(msg.type==='buy'){
      const p=players.get(id);if(!p||round.over)return;
      const key=String(msg.weapon||''),weapon=Object.hasOwn(WEAPONS,key)?WEAPONS[key]:null;
      if(!weapon){send(p.ws,{type:'purchase',ok:false,message:'Arma inválida.'});return;}
      if(p.ownedWeapons.has(key)){send(p.ws,{type:'purchase',ok:false,message:'Você já possui essa arma.'});return;}
      if(p.money<weapon.price){send(p.ws,{type:'purchase',ok:false,message:'Dinheiro insuficiente.'});return;}
      cancelReload(p);p.money-=weapon.price;p.ownedWeapons.add(key);p.currentWeapon=key;p.weaponAmmo[key]={ammo:weapon.magazine,reserve:weapon.reserve};
      sendEconomy(p);send(p.ws,{type:'purchase',ok:true,message:'Arma comprada!'});
    }
    if(msg.type==='switchWeapon'){
      const p=players.get(id);if(!p)return;const key=String(msg.weapon||'');
      if(p.ownedWeapons.has(key)&&p.currentWeapon!==key){cancelReload(p);p.currentWeapon=key;sendEconomy(p);}
    }
    if(msg.type==='reload'){
      const p=players.get(id);if(p&&!round.over)startReload(p);
    }
    if(msg.type==='shoot'){
      const shooter=players.get(id);if(!shooter||shooter.dead||round.over)return;const weapon=WEAPONS[shooter.currentWeapon];
      const state=shooter.weaponAmmo[shooter.currentWeapon];const now=Date.now();
      // Folga na cadência: a rede pode entregar dois tiros da rajada mais juntos
      if(shooter.reloadTimer||now-shooter.lastShot<weapon.fireDelay*0.6||state.ammo<=0){sendEconomy(shooter);return;}
      shooter.lastShot=now;state.ammo--;sendEconomy(shooter);
      broadcast({type:'shot',shooter:id},ws);
      const target=players.get(String(msg.target||''));
      if(!target||target.id===id||target.dead)return;
      const headshot=msg.headshot===true;
      target.health-=Math.round(weapon.damage*(headshot?HEADSHOT_MULTIPLIER:1));
      const killed=target.health<=0;
      send(target.ws,{type:'hit',target:target.id,health:Math.max(0,target.health)});
      send(shooter.ws,{type:'hitConfirm',target:target.id,killed,headshot});
      if(killed)kill(shooter,target,headshot);
    }
  });
  ws.on('close',()=>{
    const p=players.get(id);if(p){clearTimeout(p.respawnTimer);cancelReload(p);players.delete(id);broadcast({type:'feed',text:`${p.name} saiu da partida.`});}
  });
});

setInterval(()=>{
  if(!round.over&&players.size&&Date.now()>=round.endsAt)endRound();
  const state=[...players.values()].map(({id,name,x,y,z,yaw,health,kills,deaths,dead,currentWeapon})=>({id,name,x,y,z,yaw,health,kills,deaths,dead,weapon:currentWeapon}));
  broadcast({type:'state',players:state,round:round.number,timeLeft:round.over?0:Math.max(0,round.endsAt-Date.now()),killLimit:KILL_LIMIT});
},50);

server.listen(PORT,'0.0.0.0',()=>console.log(`FPS server on http://localhost:${PORT}`));
