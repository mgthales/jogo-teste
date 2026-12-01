import * as THREE from 'three';
import '../style.css';

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x91a0a4);
scene.fog = new THREE.Fog(0x91a0a4, 24, 75);
const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.1, 120);
camera.position.set(0, 1.7, 7);
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'low-power' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = false;
document.body.appendChild(renderer.domElement);

scene.add(new THREE.HemisphereLight(0xdce8ed, 0x51504a, 2));
const sun = new THREE.DirectionalLight(0xffe2b2, 1.5); sun.position.set(-8, 15, 6); scene.add(sun);

const mat = (color) => new THREE.MeshLambertMaterial({ color });
const floor = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), mat(0x77796f));
floor.rotation.x = -Math.PI / 2; floor.position.y = -0.06; scene.add(floor);

function box(x,y,z,sx,sy,sz,color) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(sx,sy,sz), mat(color));
  m.position.set(x,y,z); scene.add(m); return m;
}
// Arena: simple, readable, low-poly layout
box(0,2,-22,46,4,1,0x77756a); box(0,2,22,46,4,1,0x77756a);
box(-23,2,0,1,4,44,0x77756a); box(23,2,0,1,4,44,0x77756a);
for (const [x,z] of [[-9,-9],[9,-9],[-9,9],[9,9],[0,0],[-16,0],[16,0]]) {
  box(x,1.1,z,3.2,2.2,3.2,0x777d78);
}
for(let i=-18;i<=18;i+=6) box(i,0.04,0,0.12,0.02,40,0x8d8d80);

const weapon = new THREE.Group();
const gunBody = new THREE.Mesh(new THREE.BoxGeometry(.18,.16,.65), mat(0x252a2d));
gunBody.position.set(.34,-.28,-.55); weapon.add(gunBody);
const barrel = new THREE.Mesh(new THREE.CylinderGeometry(.035,.035,.45,6), mat(0x111416));
barrel.rotation.x=Math.PI/2; barrel.position.set(.34,-.25,-.98); weapon.add(barrel);
const grip = new THREE.Mesh(new THREE.BoxGeometry(.12,.25,.14),mat(0x493a2b)); grip.position.set(.34,-.45,-.42); weapon.add(grip);
camera.add(weapon); scene.add(camera);

const remotePlayers = new Map();
const playerGeo = new THREE.BoxGeometry(.7,1.6,.7);
const playerMat = new THREE.MeshLambertMaterial({color:0x397aa0});
let socket, myId=null, joined=false, health=100, ammo=12, reserve=48;
let money=800,currentWeapon='pistol',ownedWeapons=['pistol'],shopOpen=false;
const weaponInfo={pistol:{name:'PISTOLA',fireDelay:250},deagle:{name:'DESERT EAGLE',fireDelay:450},ak47:{name:'AK-47',fireDelay:105},m4a1:{name:'M4A1',fireDelay:85}};
let yaw=0, pitch=0, velocityY=0, onGround=true;
const keys={};
const clock=new THREE.Clock();
const raycaster=new THREE.Raycaster();
let lastShot=0, hitmarkerTimeout=null;

function addRemote(p) {
  if(p.id===myId || remotePlayers.has(p.id)) return;
  const group=new THREE.Group();
  const body=new THREE.Mesh(playerGeo, playerMat.clone());
  body.position.y=.8; group.add(body);
  const head=new THREE.Mesh(new THREE.BoxGeometry(.42,.42,.42),mat(0xc39a78)); head.position.y=1.85; group.add(head);
  group.position.set(p.x,0,p.z); scene.add(group); remotePlayers.set(p.id,group);
}
function removeRemote(id){ const obj=remotePlayers.get(id); if(obj){scene.remove(obj);remotePlayers.delete(id);} }
function connect() {
  const protocol=location.protocol==='https:'?'wss':'ws';
  socket=new WebSocket(`${protocol}://${location.hostname}:3001`);
  socket.onopen=()=>{document.querySelector('#status').textContent='ONLINE';socket.send(JSON.stringify({type:'join',name:document.querySelector('#nickname').value.trim()||'Player'}));};
  socket.onclose=()=>document.querySelector('#status').textContent='OFFLINE';
  socket.onmessage=(ev)=>{
    const msg=JSON.parse(ev.data);
    if(msg.type==='init'){myId=msg.id;msg.players.forEach(addRemote);document.querySelector('#players').textContent=`JOGADORES: ${msg.players.length+1}`;}
    if(msg.type==='state'){
      const alive=new Set(msg.players.map(p=>p.id));
      msg.players.forEach(p=>{addRemote(p);const o=remotePlayers.get(p.id);if(o){o.position.set(p.x,0,p.z);o.rotation.y=p.yaw||0;}});
      for(const id of remotePlayers.keys()) if(!alive.has(id)) removeRemote(id);
      document.querySelector('#players').textContent=`JOGADORES: ${msg.players.length+1}`;
    }
    if(msg.type==='hit' && msg.target===myId){health=Math.max(0,health-20);document.querySelector('#health').textContent=`${health} HP`;}
    if(msg.type==='economy'){money=msg.money;currentWeapon=msg.currentWeapon;ammo=msg.ammo;reserve=msg.reserve;ownedWeapons=msg.ownedWeapons||[];updateEconomyHud();updateShop();}
    if(msg.type==='purchase')showShopMessage(msg.message,msg.ok);
    if(msg.type==='hitConfirm')showHitmarker(!!msg.killed);
    if(msg.type==='shot' && msg.shooter!==myId){ /* visual feedback hook */ }
    if(msg.type==='feed'){const f=document.querySelector('#feed');f.textContent=msg.text;setTimeout(()=>{if(f.textContent===msg.text)f.textContent='';},2500);}
  };
}
function showHitmarker(killed){
  const crosshair=document.querySelector('.crosshair');
  if(!crosshair)return;
  clearTimeout(hitmarkerTimeout);
  crosshair.classList.remove('hit','kill');
  void crosshair.offsetWidth;
  crosshair.classList.add('hit');
  if(killed)crosshair.classList.add('kill');
  hitmarkerTimeout=setTimeout(()=>crosshair.classList.remove('hit','kill'),killed?320:180);
}
function equipVisualWeapon(type){
  while(weapon.children.length){const child=weapon.children[0];weapon.remove(child);}
  const rifle=type==='ak47'||type==='m4a1';
  const color=type==='deagle'?0x777b80:type==='ak47'?0x6b4a2d:type==='m4a1'?0x343d43:0x252a2d;
  const body=new THREE.Mesh(new THREE.BoxGeometry(rifle?0.22:0.18,rifle?0.18:0.16,rifle?0.82:0.65),mat(color));
  body.position.set(0.34,-0.28,rifle?-0.62:-0.55);weapon.add(body);
  const barrel=new THREE.Mesh(new THREE.CylinderGeometry(0.035,0.035,rifle?0.62:0.45,6),mat(0x111416));
  barrel.rotation.x=Math.PI/2;barrel.position.set(0.34,-0.25,rifle?-1.12:-0.98);weapon.add(barrel);
  const grip=new THREE.Mesh(new THREE.BoxGeometry(0.12,0.25,0.14),mat(0x493a2b));grip.position.set(0.34,-0.45,-0.42);weapon.add(grip);
  if(rifle){const stock=new THREE.Mesh(new THREE.BoxGeometry(0.16,0.16,0.28),mat(color));stock.position.set(0.34,-0.27,-0.15);weapon.add(stock);}
}
function updateEconomyHud(){document.querySelector('#money').textContent='

document.querySelector('#play').addEventListener('click',()=>{
  if(joined)return; joined=true; document.querySelector('#overlay').style.display='none'; connect();
  renderer.domElement.requestPointerLock?.();
});
document.addEventListener('pointerlockchange',()=>{});
document.querySelectorAll('[data-buy]').forEach(button=>button.addEventListener('click',()=>{const key=button.dataset.buy;if(ownedWeapons.includes(key))send({type:'switchWeapon',weapon:key});else send({type:'buy',weapon:key});}));
document.querySelector('#shop').addEventListener('click',e=>{if(e.target.id==='shop')closeShop();});
document.addEventListener('mousemove',e=>{
  if(document.pointerLockElement!==renderer.domElement)return;
  yaw-=e.movementX*.0022; pitch-=e.movementY*.0022;
  pitch=Math.max(-1.35,Math.min(1.35,pitch));
  camera.rotation.order='YXZ'; camera.rotation.set(pitch,yaw,0);
});
document.addEventListener('keydown',e=>{
  if(e.code==='KeyB'&&!e.repeat){if(shopOpen)closeShop();else openShop();return;}
  if(shopOpen){if(e.code==='Escape')closeShop();return;}
  keys[e.code]=true;
  if(e.code==='Space'&&onGround){velocityY=5.5;onGround=false;}
  const slots={Digit1:'pistol',Digit2:'deagle',Digit3:'ak47',Digit4:'m4a1'};
  if(slots[e.code]&&ownedWeapons.includes(slots[e.code]))send({type:'switchWeapon',weapon:slots[e.code]});
  if(e.code==='KeyR')send({type:'reload'});
});
document.addEventListener('keyup',e=>keys[e.code]=false);
document.addEventListener('mousedown',e=>{
  if(e.button!==0 || !joined || document.pointerLockElement!==renderer.domElement)return;
  const now=performance.now(),delay=weaponInfo[currentWeapon]?.fireDelay||250;if(now-lastShot<delay)return;lastShot=now;
  if(ammo<=0)return;
  raycaster.setFromCamera(new THREE.Vector2(0,0),camera);
  const targets=[...remotePlayers.values()];
  const hits=raycaster.intersectObjects(targets,true);
  let targetId=null;
  if(hits.length){const group=hits[0].object.parent;for(const [id,obj] of remotePlayers)if(obj===group){targetId=id;break;}}
  send({type:'shoot',target:targetId});
});
document.addEventListener('keydown',e=>{if(e.code==='KeyR'&&ammo<30&&reserve>0){const take=Math.min(30-ammo,reserve);ammo+=take;reserve-=take;document.querySelector('#ammo').textContent=`${ammo} / ${reserve}`;}});
document.addEventListener('pointerlockerror',()=>{});

function update(dt){
  if(joined){
    const forward=new THREE.Vector3(-Math.sin(yaw),0,-Math.cos(yaw));
    const right=new THREE.Vector3(Math.cos(yaw),0,-Math.sin(yaw));
    const move=new THREE.Vector3();
    if(keys.KeyW)move.add(forward);if(keys.KeyS)move.sub(forward);
    if(keys.KeyD)move.add(right);if(keys.KeyA)move.sub(right);
    if(move.lengthSq())move.normalize().multiplyScalar(6*dt);
    camera.position.add(move);
    velocityY-=14*dt;camera.position.y+=velocityY*dt;
    if(camera.position.y<1.7){camera.position.y=1.7;velocityY=0;onGround=true;}
    camera.position.x=THREE.MathUtils.clamp(camera.position.x,-21,21);
    camera.position.z=THREE.MathUtils.clamp(camera.position.z,-21,21);
    weapon.position.y=Math.sin(clock.elapsedTime*10)*(move.lengthSq()?0.012:0);
    send({type:'move',x:camera.position.x,z:camera.position.z,yaw});
  }
}
function animate(){requestAnimationFrame(animate);const dt=Math.min(clock.getDelta(),.05);update(dt);renderer.render(scene,camera);}
animate();
addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);});
+money.toLocaleString('pt-BR');document.querySelector('#shop-balance').textContent='

document.querySelector('#play').addEventListener('click',()=>{
  if(joined)return; joined=true; document.querySelector('#overlay').style.display='none'; connect();
  renderer.domElement.requestPointerLock?.();
});
document.addEventListener('pointerlockchange',()=>{});
document.addEventListener('mousemove',e=>{
  if(document.pointerLockElement!==renderer.domElement)return;
  yaw-=e.movementX*.0022; pitch-=e.movementY*.0022;
  pitch=Math.max(-1.35,Math.min(1.35,pitch));
  camera.rotation.order='YXZ'; camera.rotation.set(pitch,yaw,0);
});
document.addEventListener('keydown',e=>{keys[e.code]=true;if(e.code==='Space'&&onGround){velocityY=5.5;onGround=false;}});
document.addEventListener('keyup',e=>keys[e.code]=false);
document.addEventListener('mousedown',e=>{
  if(e.button!==0 || !joined || document.pointerLockElement!==renderer.domElement)return;
  const now=performance.now();if(now-lastShot<160)return;lastShot=now;
  if(ammo<=0){if(reserve>0){ammo=30;reserve-=30;document.querySelector('#ammo').textContent=`${ammo} / ${reserve}`;}return;}
  ammo--;document.querySelector('#ammo').textContent=`${ammo} / ${reserve}`;
  raycaster.setFromCamera(new THREE.Vector2(0,0),camera);
  const targets=[...remotePlayers.values()];
  const hits=raycaster.intersectObjects(targets,true);
  let targetId=null;
  if(hits.length){const group=hits[0].object.parent;for(const [id,obj] of remotePlayers)if(obj===group){targetId=id;break;}}
  send({type:'shoot',target:targetId});
});
document.addEventListener('keydown',e=>{if(e.code==='KeyR'&&ammo<30&&reserve>0){const take=Math.min(30-ammo,reserve);ammo+=take;reserve-=take;document.querySelector('#ammo').textContent=`${ammo} / ${reserve}`;}});
document.addEventListener('pointerlockerror',()=>{});

function update(dt){
  if(joined){
    const forward=new THREE.Vector3(-Math.sin(yaw),0,-Math.cos(yaw));
    const right=new THREE.Vector3(Math.cos(yaw),0,-Math.sin(yaw));
    const move=new THREE.Vector3();
    if(keys.KeyW)move.add(forward);if(keys.KeyS)move.sub(forward);
    if(keys.KeyD)move.add(right);if(keys.KeyA)move.sub(right);
    if(move.lengthSq())move.normalize().multiplyScalar(6*dt);
    camera.position.add(move);
    velocityY-=14*dt;camera.position.y+=velocityY*dt;
    if(camera.position.y<1.7){camera.position.y=1.7;velocityY=0;onGround=true;}
    camera.position.x=THREE.MathUtils.clamp(camera.position.x,-21,21);
    camera.position.z=THREE.MathUtils.clamp(camera.position.z,-21,21);
    weapon.position.y=Math.sin(clock.elapsedTime*10)*(move.lengthSq()?0.012:0);
    send({type:'move',x:camera.position.x,z:camera.position.z,yaw});
  }
}
function animate(){requestAnimationFrame(animate);const dt=Math.min(clock.getDelta(),.05);update(dt);renderer.render(scene,camera);}
animate();
addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);});
+money.toLocaleString('pt-BR');document.querySelector('#ammo').textContent=`${ammo} / ${reserve}`;document.querySelector('#weapon-name').textContent=weaponInfo[currentWeapon]?.name||currentWeapon.toUpperCase();equipVisualWeapon(currentWeapon);}
function updateShop(){document.querySelectorAll('[data-buy]').forEach(button=>{const key=button.dataset.buy,owned=ownedWeapons.includes(key),active=currentWeapon===key;button.textContent=active?'EQUIPADA':owned?'EQUIPAR':key==='pistol'?'EQUIPAR':'COMPRAR';button.disabled=active||(!owned&&money<({deagle:700,ak47:2700,m4a1:3100}[key]||0));});}
function showShopMessage(message,ok){const el=document.querySelector('#shop-message');el.textContent=message;el.style.color=ok?'#9bd18b':'#f08b7d';}
function openShop(){if(!joined||shopOpen)return;shopOpen=true;document.querySelector('#shop').classList.remove('shop-hidden');updateShop();document.exitPointerLock?.();}
function closeShop(){if(!shopOpen)return;shopOpen=false;document.querySelector('#shop').classList.add('shop-hidden');renderer.domElement.requestPointerLock?.();}
function send(data){if(socket?.readyState===WebSocket.OPEN)socket.send(JSON.stringify(data));}

document.querySelector('#play').addEventListener('click',()=>{
  if(joined)return; joined=true; document.querySelector('#overlay').style.display='none'; connect();
  renderer.domElement.requestPointerLock?.();
});
document.addEventListener('pointerlockchange',()=>{});
document.addEventListener('mousemove',e=>{
  if(document.pointerLockElement!==renderer.domElement)return;
  yaw-=e.movementX*.0022; pitch-=e.movementY*.0022;
  pitch=Math.max(-1.35,Math.min(1.35,pitch));
  camera.rotation.order='YXZ'; camera.rotation.set(pitch,yaw,0);
});
document.addEventListener('keydown',e=>{keys[e.code]=true;if(e.code==='Space'&&onGround){velocityY=5.5;onGround=false;}});
document.addEventListener('keyup',e=>keys[e.code]=false);
document.addEventListener('mousedown',e=>{
  if(e.button!==0 || !joined || document.pointerLockElement!==renderer.domElement)return;
  const now=performance.now();if(now-lastShot<160)return;lastShot=now;
  if(ammo<=0){if(reserve>0){ammo=30;reserve-=30;document.querySelector('#ammo').textContent=`${ammo} / ${reserve}`;}return;}
  ammo--;document.querySelector('#ammo').textContent=`${ammo} / ${reserve}`;
  raycaster.setFromCamera(new THREE.Vector2(0,0),camera);
  const targets=[...remotePlayers.values()];
  const hits=raycaster.intersectObjects(targets,true);
  let targetId=null;
  if(hits.length){const group=hits[0].object.parent;for(const [id,obj] of remotePlayers)if(obj===group){targetId=id;break;}}
  send({type:'shoot',target:targetId});
});
document.addEventListener('keydown',e=>{if(e.code==='KeyR'&&ammo<30&&reserve>0){const take=Math.min(30-ammo,reserve);ammo+=take;reserve-=take;document.querySelector('#ammo').textContent=`${ammo} / ${reserve}`;}});
document.addEventListener('pointerlockerror',()=>{});

function update(dt){
  if(joined){
    const forward=new THREE.Vector3(-Math.sin(yaw),0,-Math.cos(yaw));
    const right=new THREE.Vector3(Math.cos(yaw),0,-Math.sin(yaw));
    const move=new THREE.Vector3();
    if(keys.KeyW)move.add(forward);if(keys.KeyS)move.sub(forward);
    if(keys.KeyD)move.add(right);if(keys.KeyA)move.sub(right);
    if(move.lengthSq())move.normalize().multiplyScalar(6*dt);
    camera.position.add(move);
    velocityY-=14*dt;camera.position.y+=velocityY*dt;
    if(camera.position.y<1.7){camera.position.y=1.7;velocityY=0;onGround=true;}
    camera.position.x=THREE.MathUtils.clamp(camera.position.x,-21,21);
    camera.position.z=THREE.MathUtils.clamp(camera.position.z,-21,21);
    weapon.position.y=Math.sin(clock.elapsedTime*10)*(move.lengthSq()?0.012:0);
    send({type:'move',x:camera.position.x,z:camera.position.z,yaw});
  }
}
function animate(){requestAnimationFrame(animate);const dt=Math.min(clock.getDelta(),.05);update(dt);renderer.render(scene,camera);}
animate();
addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);});
