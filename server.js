import express from 'express';
import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import { randomUUID } from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname=path.dirname(fileURLToPath(import.meta.url));
const app=express();
const server=createServer(app);
const wss=new WebSocketServer({server});
const players=new Map();
const PORT=Number(process.env.PORT||3001);
const WEAPONS={
  pistol:{price:0,damage:34,magazine:12,reserve:48,fireDelay:250},
  deagle:{price:700,damage:60,magazine:7,reserve:35,fireDelay:450},
  ak47:{price:2700,damage:34,magazine:30,reserve:90,fireDelay:105},
  m4a1:{price:3100,damage:28,magazine:30,reserve:90,fireDelay:85}
};

const BLOCKS=[[-9,-9],[9,-9],[-9,9],[9,9],[0,0],[-16,0],[16,0]];
function spawnPoint(){let x,z;do{x=Math.random()*12-6;z=Math.random()*12-6;}while(BLOCKS.some(([bx,bz])=>Math.abs(x-bx)<2.2&&Math.abs(z-bz)<2.2));return{x,z};}

app.use(express.static(path.join(__dirname,'dist')));
app.get('/health',(req,res)=>res.json({ok:true,players:players.size}));
const send=(ws,data)=>{if(ws.readyState===1)ws.send(JSON.stringify(data));};
function sendEconomy(p){send(p.ws,{type:'economy',money:p.money,currentWeapon:p.currentWeapon,ammo:p.weaponAmmo[p.currentWeapon].ammo,reserve:p.weaponAmmo[p.currentWeapon].reserve,ownedWeapons:[...p.ownedWeapons]});}
function broadcast(data,except=null){for(const p of players.values())if(p.ws!==except)send(p.ws,data);}

wss.on('connection',ws=>{
  const id=randomUUID();
  ws.on('message',raw=>{
    let msg;try{msg=JSON.parse(raw.toString());}catch{return;}
    if(msg.type==='join'){
      const name=String(msg.name||'Player').slice(0,16).replace(/[<>]/g,'');
      const existing=[...players.values()].map(p=>({id:p.id,name:p.name,x:p.x,z:p.z,yaw:p.yaw}));
      const player={id,name,...spawnPoint(),yaw:0,health:100,ws,money:800,currentWeapon:'pistol',ownedWeapons:new Set(['pistol']),weaponAmmo:{pistol:{ammo:12,reserve:48}},lastShot:0};
      players.set(id,player);
      send(ws,{type:'init',id,players:existing});
      sendEconomy(player);
      broadcast({type:'feed',text:`${name} entrou na partida.`},ws);
    }
    if(msg.type==='move'){
      const p=players.get(id);if(!p)return;
      // Basic server-side bounds validation. Production games need stronger anti-cheat.
      p.x=Math.max(-21,Math.min(21,Number(msg.x)||0));
      p.z=Math.max(-21,Math.min(21,Number(msg.z)||0));
      p.yaw=Number(msg.yaw)||0;
    }
    if(msg.type==='buy'){
      const p=players.get(id);if(!p)return;
      const key=String(msg.weapon||''),weapon=WEAPONS[key];
      if(!weapon){send(p.ws,{type:'purchase',ok:false,message:'Arma inválida.'});return;}
      if(p.ownedWeapons.has(key)){send(p.ws,{type:'purchase',ok:false,message:'Você já possui essa arma.'});return;}
      if(p.money<weapon.price){send(p.ws,{type:'purchase',ok:false,message:'Dinheiro insuficiente.'});return;}
      p.money-=weapon.price;p.ownedWeapons.add(key);p.currentWeapon=key;p.weaponAmmo[key]={ammo:weapon.magazine,reserve:weapon.reserve};
      sendEconomy(p);send(p.ws,{type:'purchase',ok:true,message:'Arma comprada!'});
    }
    if(msg.type==='switchWeapon'){
      const p=players.get(id);if(!p)return;const key=String(msg.weapon||'');
      if(p.ownedWeapons.has(key)&&WEAPONS[key]){p.currentWeapon=key;sendEconomy(p);}
    }
    if(msg.type==='reload'){
      const p=players.get(id);if(!p)return;const weapon=WEAPONS[p.currentWeapon];
      const state=p.weaponAmmo[p.currentWeapon];if(!weapon||!state||state.ammo>=weapon.magazine||state.reserve<=0)return;
      const amount=Math.min(weapon.magazine-state.ammo,state.reserve);state.ammo+=amount;state.reserve-=amount;sendEconomy(p);
    }
    if(msg.type==='shoot'){
      const shooter=players.get(id);if(!shooter)return;const weapon=WEAPONS[shooter.currentWeapon];if(!weapon)return;
      const state=shooter.weaponAmmo[shooter.currentWeapon];const now=Date.now();
      // Folga na cadência: a rede pode entregar dois tiros da rajada mais juntos
      if(!state)return;if(now-shooter.lastShot<weapon.fireDelay*0.6||state.ammo<=0){sendEconomy(shooter);return;}
      shooter.lastShot=now;state.ammo--;sendEconomy(shooter);
      const target=players.get(String(msg.target||''));
      if(target&&target.id!==id){
        target.health-=weapon.damage;const killed=target.health<=0;
        send(target.ws,{type:'hit',target:target.id,health:target.health});
        send(shooter.ws,{type:'hitConfirm',target:target.id,killed});
        if(killed){shooter.money+=300;sendEconomy(shooter);target.health=100;Object.assign(target,spawnPoint());send(target.ws,{type:'respawn',x:target.x,z:target.z});broadcast({type:'feed',text:shooter.name+' eliminou '+target.name+' (+$300).'});}
      }
      broadcast({type:'shot',shooter:id},ws);
    }
  });
  ws.on('close',()=>{
    const p=players.get(id);if(p){players.delete(id);broadcast({type:'feed',text:`${p.name} saiu da partida.`});}
  });
});

setInterval(()=>{
  const state=[...players.values()].map(({id,name,x,z,yaw,health})=>({id,name,x,z,yaw,health}));
  broadcast({type:'state',players:state});
},50);

server.listen(PORT,'0.0.0.0',()=>console.log(`FPS server on http://localhost:${PORT}`));
