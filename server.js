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

app.use(express.static(path.join(__dirname,'dist')));
app.get('/health',(req,res)=>res.json({ok:true,players:players.size}));
const send=(ws,data)=>{if(ws.readyState===1)ws.send(JSON.stringify(data));};
function broadcast(data,except=null){for(const p of players.values())if(p.ws!==except)send(p.ws,data);}

wss.on('connection',ws=>{
  const id=randomUUID();
  ws.on('message',raw=>{
    let msg;try{msg=JSON.parse(raw.toString());}catch{return;}
    if(msg.type==='join'){
      const name=String(msg.name||'Player').slice(0,16).replace(/[<>]/g,'');
      const existing=[...players.values()].map(p=>({id:p.id,name:p.name,x:p.x,z:p.z,yaw:p.yaw}));
      const player={id,name,x:Math.random()*12-6,z:Math.random()*12-6,yaw:0,health:100,ws};
      players.set(id,player);
      send(ws,{type:'init',id,players:existing});
      broadcast({type:'feed',text:`${name} entrou na partida.`},ws);
    }
    if(msg.type==='move'){
      const p=players.get(id);if(!p)return;
      // Basic server-side bounds validation. Production games need stronger anti-cheat.
      p.x=Math.max(-21,Math.min(21,Number(msg.x)||0));
      p.z=Math.max(-21,Math.min(21,Number(msg.z)||0));
      p.yaw=Number(msg.yaw)||0;
    }
    if(msg.type==='shoot'){
      const shooter=players.get(id);if(!shooter)return;
      const target=players.get(String(msg.target||''));
      if(target && target.id!==id){
        target.health-=34;
        const killed=target.health<=0;
        send(target.ws,{type:'hit',target:target.id,health:target.health});
        send(shooter.ws,{type:'hitConfirm',target:target.id,killed});
        if(killed){
          target.health=100;target.x=Math.random()*12-6;target.z=Math.random()*12-6;
          broadcast({type:'feed',text:`${shooter.name} eliminou ${target.name}.`});
        }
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
