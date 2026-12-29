import * as THREE from 'three';
import { createWeaponModel } from './weapons.js';
import { buildMap } from './map.js';
import { DEFAULT_MAP, MAPS, MAP_BOUNDS } from './mapdata.js';
import { animatePlayer, createPlayerModel, setPlayerTeam, setPlayerWeapon } from './player.js';
import { createEffects } from './effects.js';
import { createGrenades } from './grenades.js';
import { createMinimap } from './minimap.js';
import '../style.css';

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x91a0a4);
scene.fog = new THREE.Fog(0x91a0a4, 24, 75);
const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.1, 120);
camera.position.set(0, 1.7, 7);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = false;
document.body.appendChild(renderer.domElement);

scene.add(new THREE.HemisphereLight(0xdce8ed, 0x51504a, 2));
const sun = new THREE.DirectionalLight(0xffe2b2, 1.5);
sun.position.set(-8, 15, 6);
scene.add(sun);

const solids = []; // paredes e blocos: barram tiros e movimento
const effects = createEffects(scene, solids, camera);
const grenadeView = createGrenades(scene);
const minimap = createMinimap(document.querySelector('#minimap'), solids);
let currentMap = null;
let editorReady = false;
let editorMode = false;
let editorItems = [];
let editorSelected = null;
let editorCameraTarget = new THREE.Vector3(0, 0, 0);
let editorDragging = false;
let editorObjectDragging = false;
let editorDragOffset = new THREE.Vector3();
let editorLastPointer = { x: 0, y: 0 };
let editorYaw = 0;
let editorPitch = .72;
let editorDistance = 38;
const editorRaycaster = new THREE.Raycaster();
const editorPointer = new THREE.Vector2();
const editorGround = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function editorStorageKey() { return 'classicfps-editor-' + (currentMap || 'arena'); }
async function saveEditorItems() {
  const items=editorItems.map(({type,x,y,z,rx,ry,rz,sx,sy,sz,color})=>({type,x,y,z,rx,ry,rz,sx,sy,sz,color}));
  try {
    const response=await fetch('/api/maps/'+encodeURIComponent(currentMap)+'/edit',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({items})});
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||'Falha ao salvar');
    localStorage.setItem(editorStorageKey(),JSON.stringify(items));
    setEditorStatus('Mapa salvo no servidor! As alterações já valem na próxima partida.');
    return true;
  } catch(error) { setEditorStatus('Erro ao salvar no servidor: '+error.message); return false; }
}
function createEditorMesh(item) {
  const materials = {
    wall: 0x858b8d, block: 0x9a8b72, floor: 0xaaa69c,
    pillar: 0x8c8a82, ramp: 0x777d80, tree: 0x416b3c
  };
  let geometry;
  if (item.type === 'wall') geometry = new THREE.BoxGeometry(5, 2.8, .45);
  else if (item.type === 'floor') geometry = new THREE.BoxGeometry(5, .18, 5);
  else if (item.type === 'pillar') geometry = new THREE.CylinderGeometry(.55, .65, 3.2, 8);
  else if (item.type === 'ramp') geometry = new THREE.BoxGeometry(5, .35, 4);
  else if (item.type === 'tree') geometry = new THREE.ConeGeometry(1.8, 5, 7);
  else geometry = new THREE.BoxGeometry(2.2, 1.5, 2.2);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({color:item.color || materials[item.type] || 0x999999}));
  mesh.position.set(item.x,item.y,item.z);
  mesh.rotation.set(item.rx || 0,item.ry || 0,item.rz || 0);
  mesh.scale.set(item.sx || 1,item.sy || 1,item.sz || 1);
  mesh.userData.editorItem = item;
  scene.add(mesh);
  item.mesh = mesh;
  if (item.type !== 'tree') solids.push(mesh);
  return mesh;
}
function removeEditorItems() {
  for (const item of editorItems) {
    if (item.mesh) {
      scene.remove(item.mesh);
      const index = solids.indexOf(item.mesh);
      if (index >= 0) solids.splice(index,1);
      item.mesh.geometry.dispose();
      item.mesh.material.dispose();
    }
  }
  editorItems = [];
  editorSelected = null;
}
async function restoreEditorItems() {
  removeEditorItems();
  try {
    const response=await fetch('/api/maps/'+encodeURIComponent(currentMap)+'/edit');
    if(!response.ok)throw new Error('Servidor indisponível');
    const data=await response.json();
    editorItems=Array.isArray(data.items)?data.items.map(item=>({...item})): [];
    localStorage.setItem(editorStorageKey(),JSON.stringify(editorItems));
  } catch {
    try { const saved=JSON.parse(localStorage.getItem(editorStorageKey())||'[]'); editorItems=Array.isArray(saved)?saved.map(item=>({...item})):[]; }
    catch { editorItems=[]; }
  }
  editorItems.forEach(createEditorMesh);
}
function updateEditorCamera() {
  const horizontal = Math.cos(editorPitch) * editorDistance;
  camera.position.set(
    editorCameraTarget.x + Math.sin(editorYaw) * horizontal,
    editorCameraTarget.y + Math.sin(editorPitch) * editorDistance,
    editorCameraTarget.z + Math.cos(editorYaw) * horizontal
  );
  camera.lookAt(editorCameraTarget);
}
function setEditorStatus(message) { document.querySelector('#editor-status').textContent = message; }
function openMapEditor() {
  if (joined) { setEditorStatus('Saia da partida para editar o mapa.'); return; }
  editorMode = true;
  document.querySelector('#overlay').style.display = 'none';
  document.querySelector('#map-editor').classList.remove('editor-hidden');
  document.body.classList.add('map-editing');
  restoreEditorItems();
  editorCameraTarget.set(0,0,0);
  editorDistance = 38; editorYaw = 0; editorPitch = .72;
  updateEditorCamera();
}
function closeMapEditor() {
  editorMode = false;
  editorDragging = false;
  document.querySelector('#map-editor').classList.add('editor-hidden');
  document.body.classList.remove('map-editing');
  document.querySelector('#overlay').style.display = '';
  camera.position.set(0,1.7,7);
  camera.rotation.set(0,0,0);
}
function editorWorldPoint(event, height = 0) {
  const rect = renderer.domElement.getBoundingClientRect();
  editorPointer.set(((event.clientX-rect.left)/rect.width)*2-1,-((event.clientY-rect.top)/rect.height)*2+1);
  editorRaycaster.setFromCamera(editorPointer,camera);
  const point = new THREE.Vector3();
  const plane = new THREE.Plane(new THREE.Vector3(0,1,0),-height);
  return editorRaycaster.ray.intersectPlane(plane,point) ? point : null;
}
function editorAdd(type, point) {
  const item={type,x:Math.round(point.x*2)/2,y:0,z:Math.round(point.z*2)/2,rx:0,ry:0,rz:0,sx:1,sy:1,sz:1};
  if(type==='ramp') item.rz=-.16;
  editorItems.push(item); createEditorMesh(item); editorSelected=item;
  setEditorStatus('Objeto adicionado. Salve para guardar.');
}
function editorSelectAt(event) {
  const rect=renderer.domElement.getBoundingClientRect();
  editorPointer.set(((event.clientX-rect.left)/rect.width)*2-1,-((event.clientY-rect.top)/rect.height)*2+1);
  editorRaycaster.setFromCamera(editorPointer,camera);
  const hits=editorRaycaster.intersectObjects(editorItems.map(item=>item.mesh).filter(Boolean),false);
  if(hits.length){editorSelected=hits[0].object.userData.editorItem;setEditorStatus('Objeto selecionado. Arraste com o botão esquerdo para mover.');return true;}
  return false;
}
function editorTransform(action) {
  const item=editorSelected;if(!item)return setEditorStatus('Selecione um objeto primeiro.');
  if(action==='left') item.ry-=Math.PI/12;
  if(action==='right') item.ry+=Math.PI/12;
  if(action==='up') item.y+=.5;
  if(action==='down') item.y=Math.max(0,item.y-.5);
  if(action==='bigger'){item.sx*=1.15;item.sy*=1.15;item.sz*=1.15;}
  if(action==='smaller'){item.sx=Math.max(.25,item.sx/1.15);item.sy=Math.max(.25,item.sy/1.15);item.sz=Math.max(.25,item.sz/1.15);}
  if(item.mesh){item.mesh.position.set(item.x,item.y,item.z);item.mesh.rotation.set(item.rx,item.ry,item.rz);item.mesh.scale.set(item.sx,item.sy,item.sz);}
  setEditorStatus('Objeto ajustado. Salve para guardar.');
}
function loadMap(key) {
  if (key === currentMap || !Object.hasOwn(MAPS, key)) return;
  currentMap = key;
  effects.clear(); // marcas de tiro do mapa anterior
  grenadeView.clear();
  buildMap(scene, solids, key);
  if (editorReady) restoreEditorItems();
}

// Seletor de mapa na tela inicial: mostra o escolhido ao fundo e lembra da última escolha
const mapSelect = document.querySelector('#map');
mapSelect.replaceChildren(...Object.entries(MAPS).map(([key, { name }]) => new Option(name, key)));
mapSelect.value = DEFAULT_MAP;
try {
  const saved = localStorage.getItem('classicfps-map');
  if (saved && Object.hasOwn(MAPS, saved)) mapSelect.value = saved;
} catch {
  // armazenamento indisponível: usa o padrão
}
loadMap(mapSelect.value);
mapSelect.addEventListener('change', () => {
  loadMap(mapSelect.value);
  try {
    localStorage.setItem('classicfps-map', mapSelect.value);
  } catch {
    // sem armazenamento: vale só nesta sessão
  }
});

// Editor visual: coloca e transforma objetos sem sair do jogo.
editorReady = true;
// Atalho secreto: Insert abre o editor somente no menu inicial.
document.addEventListener('keydown', (event) => {
  if (event.code !== 'Insert' || editorMode || joined) return;
  const overlay = document.querySelector('#overlay');
  if (!overlay || getComputedStyle(overlay).display === 'none') return;
  event.preventDefault();
  openMapEditor();
});
document.querySelector('#editor-close').addEventListener('click', closeMapEditor);
document.querySelector('#editor-save').addEventListener('click', () => { void saveEditorItems(); });
document.querySelector('#editor-test').addEventListener('click', async () => { if(await saveEditorItems()) { closeMapEditor(); document.querySelector('#play').click(); } });
document.querySelector('#editor-reset').addEventListener('click', () => { if(confirm('Apagar todos os objetos criados neste mapa?')) { removeEditorItems(); void saveEditorItems(); setEditorStatus('Objetos criados removidos.'); } });
document.querySelector('#editor-left').addEventListener('click',()=>editorTransform('left'));
document.querySelector('#editor-right').addEventListener('click',()=>editorTransform('right'));
document.querySelector('#editor-up').addEventListener('click',()=>editorTransform('up'));
document.querySelector('#editor-down').addEventListener('click',()=>editorTransform('down'));
document.querySelector('#editor-bigger').addEventListener('click',()=>editorTransform('bigger'));
document.querySelector('#editor-smaller').addEventListener('click',()=>editorTransform('smaller'));
document.querySelector('#editor-delete').addEventListener('click',()=>{
  if(!editorSelected)return setEditorStatus('Selecione um objeto primeiro.');
  const item=editorSelected;scene.remove(item.mesh);const i=solids.indexOf(item.mesh);if(i>=0)solids.splice(i,1);
  item.mesh.geometry.dispose();item.mesh.material.dispose();editorItems=editorItems.filter(entry=>entry!==item);editorSelected=null;setEditorStatus('Objeto excluído. Salve para guardar.');
});
document.querySelector('#editor-duplicate').addEventListener('click',()=>{
  if(!editorSelected)return setEditorStatus('Selecione um objeto primeiro.');
  const copy={...editorSelected,mesh:undefined,x:editorSelected.x+1,z:editorSelected.z+1};editorItems.push(copy);createEditorMesh(copy);editorSelected=copy;setEditorStatus('Objeto duplicado.');
});
renderer.domElement.addEventListener('pointerdown',(event)=>{
  if(!editorMode)return;
  if(event.button===2){editorDragging=true;editorLastPointer={x:event.clientX,y:event.clientY};return;}
  if(event.button!==0)return;
  if(editorSelectAt(event)){
    editorObjectDragging=true;
    const point=editorWorldPoint(event,editorSelected.y);
    if(point)editorDragOffset.set(editorSelected.x-point.x,0,editorSelected.z-point.z);
    renderer.domElement.setPointerCapture?.(event.pointerId);
    return;
  }
  const point=editorWorldPoint(event);
  if(point)editorAdd(document.querySelector('#editor-type').value,point);
});
renderer.domElement.addEventListener('pointermove',(event)=>{
  if(!editorMode)return;
  if(editorObjectDragging&&editorSelected){
    const point=editorWorldPoint(event,editorSelected.y);
    if(point){
      editorSelected.x=Math.round((point.x+editorDragOffset.x)*2)/2;
      editorSelected.z=Math.round((point.z+editorDragOffset.z)*2)/2;
      editorSelected.mesh.position.set(editorSelected.x,editorSelected.y,editorSelected.z);
      setEditorStatus('Objeto movido. Clique em SALVAR MAPA para guardar.');
    }
    return;
  }
  if(!editorDragging)return;
  editorYaw-=(event.clientX-editorLastPointer.x)*.008;
  editorPitch=Math.max(.18,Math.min(1.35,editorPitch+(event.clientY-editorLastPointer.y)*.006));
  editorLastPointer={x:event.clientX,y:event.clientY};updateEditorCamera();
});
addEventListener('pointerup',()=>{editorDragging=false;editorObjectDragging=false;});
renderer.domElement.addEventListener('wheel',(event)=>{
  if(!editorMode)return;editorDistance=THREE.MathUtils.clamp(editorDistance+event.deltaY*.035,8,85);updateEditorCamera();
},{passive:true});
document.addEventListener('keydown',(event)=>{
  if(!editorMode)return;
  if(editorSelected && ['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.code)){
    const step=event.shiftKey?2:.5;
    if(event.code==='ArrowUp')editorSelected.z-=step;
    if(event.code==='ArrowDown')editorSelected.z+=step;
    if(event.code==='ArrowLeft')editorSelected.x-=step;
    if(event.code==='ArrowRight')editorSelected.x+=step;
    editorSelected.mesh.position.set(editorSelected.x,editorSelected.y,editorSelected.z);
    event.preventDefault();setEditorStatus('Objeto movido. Clique em SALVAR MAPA para guardar.');return;
  }
  const step=event.shiftKey?2:0.8;
  const forward=new THREE.Vector3(-Math.sin(editorYaw),0,-Math.cos(editorYaw));
  const right=new THREE.Vector3(Math.cos(editorYaw),0,-Math.sin(editorYaw));
  if(event.code==='KeyW')editorCameraTarget.addScaledVector(forward,step);
  if(event.code==='KeyS')editorCameraTarget.addScaledVector(forward,-step);
  if(event.code==='KeyA')editorCameraTarget.addScaledVector(right,-step);
  if(event.code==='KeyD')editorCameraTarget.addScaledVector(right,step);
  if(['KeyW','KeyA','KeyS','KeyD'].includes(event.code)){event.preventDefault();updateEditorCamera();}
});
renderer.domElement.addEventListener('contextmenu',(event)=>{if(editorMode)event.preventDefault();});


const weapon = new THREE.Group();
camera.add(weapon);
scene.add(camera);

const remotePlayers = new Map();

let socket;
let myId = null;
let joined = false;
let health = 100;
let ammo = 12;
let reserve = 48;
let money = 800;
let currentWeapon = 'pistol';
let ownedWeapons = ['knife', 'pistol'];
let grenadeCount = 0;
let lastThrow = 0;
let shopOpen = false;
let settingsOpen = false;
let pauseOpen = false;
let myTeam = null;
let gameMode = 'ffa';
const TEAM_NAMES = { A: 'AZUL', B: 'LARANJA' };

// Configurações salvas neste navegador
const settings = { sensitivity: 1, volume: .8 };
try {
  Object.assign(settings, JSON.parse(localStorage.getItem('classicfps-settings') || '{}'));
} catch {
  // armazenamento indisponível: usa o padrão
}
function saveSettings() {
  try {
    localStorage.setItem('classicfps-settings', JSON.stringify(settings));
  } catch {
    // sem armazenamento: vale só nesta sessão
  }
}
let yaw = 0;
let pitch = 0;
let velocityY = 0;
let onGround = true;
let lastShot = 0;
let triggerHeld = false;
let aimHeld = false;
let aim = 0; // 0 = arma na cintura, 1 = mirando
let kick = 0; // coice visual da arma
let bloom = 0; // dispersão acumulada pela rajada
let recoilPitch = 0; // quanto a câmera subiu e ainda vai voltar
let recoilYaw = 0;
let recoilBurst = 0;
let weaponSwap = null;
let moving = false;
let crouching = false;
let eyeHeight = 1.7;
let flashUntil = 0;
let dead = false;
let roundOver = false;
let reloading = null; // { start, duration }
let scoreboardPlayers = [];
let scoreboardSignature = '';
let screenTimer = null;
let hitmarkerTimeout = null;

const weaponInfo = {
  knife: { name: 'FACA', fireDelay: 520, magazine: 0, auto: false, aimFov: 75, recoil: 0, spread: 0 },
  scout: { name: 'SSG 08', fireDelay: 1150, magazine: 10, auto: false, aimFov: 31, recoil: .035, spread: .0007 },
  pistol: { name: 'PISTOLA', fireDelay: 250, magazine: 12, auto: false, aimFov: 60, recoil: .014, spread: .012 },
  deagle: { name: 'DESERT EAGLE', fireDelay: 450, magazine: 7, auto: false, aimFov: 58, recoil: .045, spread: .014 },
  ak47: { name: 'AK-47', fireDelay: 105, magazine: 30, auto: true, aimFov: 48, recoil: .017, spread: .018 },
  m4a1: { name: 'M4A1', fireDelay: 85, magazine: 30, auto: true, aimFov: 45, recoil: .011, spread: .015 }
};
const weaponPrices = { knife: 0, pistol: 0, deagle: 700, ak47: 2700, m4a1: 3100, scout: 0 };
const keys = {};
const clock = new THREE.Clock();
let lastMoveSent = 0;

// Sons gerados por scripts/gerar-sons.mjs e servidos pelo próprio jogo (public/sounds).
const soundUrls = Object.fromEntries(
  ['pistol', 'scout', 'deagle', 'ak47', 'm4a1', 'reload', 'dryFirePistol', 'dryFireRifle', 'explosion', 'throw', 'streak']
    .map((name) => [name, `/sounds/${name}.wav`])
);
const soundCache = new Map();

function initAudio() {
  // Pré-carrega os efeitos após a primeira interação do jogador.
  for (const [name, url] of Object.entries(soundUrls)) {
    if (soundCache.has(name)) continue;
    const audio = new Audio(url);
    audio.preload = 'auto';
    audio.volume = name === 'reload' ? .72 : .88;
    soundCache.set(name, audio);
    audio.load();
  }
}

function playSound(name, options = {}) {
  initAudio();
  const original = soundCache.get(name);
  if (!original) return;
  const audio = original.cloneNode();
  audio.volume = Math.min(1, (options.volume ?? original.volume) * settings.volume);
  audio.playbackRate = options.playbackRate ?? 1;
  audio.currentTime = 0;
  audio.play().catch(() => {
    // O navegador pode bloquear áudio até a primeira interação do jogador.
  });
}

function playGunshot(type) {
  const pitch = { pistol: 1.08, scout: .88, deagle: .76, ak47: 1.02, m4a1: 1.16 };
  const variation = (pitch[type] || 1) * (.985 + Math.random() * .03);
  const volume = { pistol: .78, scout: .95, deagle: 1, ak47: .9, m4a1: .82 };
  playSound(type, { playbackRate: variation, volume: volume[type] ?? .85 });
}

// Confirmação curta e sintética: não depende de baixar outro arquivo de áudio.
let audioContext;
function playHitConfirm(killed = false) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    audioContext ||= new AudioCtx();
    if (audioContext.state === 'suspended') audioContext.resume();
    const now = audioContext.currentTime;
    const osc = audioContext.createOscillator();
    const gain = audioContext.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(killed ? 1120 : 760, now);
    osc.frequency.exponentialRampToValueAtTime(killed ? 620 : 520, now + .075);
    gain.gain.setValueAtTime(.0001, now);
    gain.gain.exponentialRampToValueAtTime(killed ? .12 : .075, now + .008);
    gain.gain.exponentialRampToValueAtTime(.0001, now + .09);
    osc.connect(gain); gain.connect(audioContext.destination);
    osc.start(now); osc.stop(now + .095);
  } catch { /* áudio opcional */ }
}

// Tiro de outro jogador ou bot: mais baixo quanto mais longe
function playRemoteShot({ weapon: type, origin: [x, , z] }) {
  if (!soundUrls[type]) return;
  const distance = Math.hypot(x - camera.position.x, z - camera.position.z);
  const volume = Math.max(.06, .7 * (1 - distance / 50));
  playSound(type, { volume, playbackRate: .97 + Math.random() * .06 });
}

function playReloadSound() {
  playSound('reload', { volume: .68 });
}

function playEmptySound() {
  playSound(currentWeapon === 'ak47' || currentWeapon === 'm4a1' ? 'dryFireRifle' : 'dryFirePistol', { volume: .7 });
}
const raycaster = new THREE.Raycaster();

function send(data) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(data));
}

function addRemote(player) {
  if (player.id === myId || remotePlayers.has(player.id)) return;
  const model = createPlayerModel(player.id);
  model.position.set(player.x, player.y || 0, player.z);
  model.userData.target = { x: player.x, y: player.y || 0, z: player.z, yaw: player.yaw || 0 };
  scene.add(model);
  remotePlayers.set(player.id, model);
}

function removeRemote(id) {
  const object = remotePlayers.get(id);
  if (object) {
    scene.remove(object);
    remotePlayers.delete(id);
  }
}

let shownWeapon = null;
function attachWeaponModel(type) {
  shownWeapon = type;
  const model = createWeaponModel(type);
  weapon.clear();
  weapon.add(model);
  model.userData.flash.visible = false;
  model.position.set(...model.userData.hip);
  model.rotation.set(.03, .24, 0);
}

function equipVisualWeapon(type) {
  // Compara com a arma que vai ficar na mão: mensagens repetidas não reiniciam a animação
  const incoming = weaponSwap && !weaponSwap.switched ? weaponSwap.nextType : shownWeapon;
  if (type === incoming) return;
  triggerHeld = false;
  aimHeld = false;
  reloading = null;
  bloom = 0;
  kick = 0;
  recoilBurst = 0;
  if (!weapon.children.length) {
    attachWeaponModel(type);
    return;
  }
  // Abaixa a arma atual antes de trocar; a nova entra de baixo para cima.
  weaponSwap = { start: performance.now(), duration: 300, nextType: type, switched: false };
}

function updateEconomyHud() {
  document.querySelector('#money').style.display = gameMode === 'mata-pombo' ? 'none' : '';
  document.querySelector('#money').textContent = '$' + money.toLocaleString('pt-BR');
  document.querySelector('#shop-balance').textContent = '$' + money.toLocaleString('pt-BR');
  document.querySelector('#ammo').textContent = currentWeapon === 'knife' ? 'CORPO A CORPO' : `${ammo} / ${reserve}`;
  document.querySelector('#weapon-name').textContent = weaponInfo[currentWeapon]?.name || currentWeapon.toUpperCase();
  equipVisualWeapon(currentWeapon);
  const grenadeHud = document.querySelector('#grenades');
  grenadeHud.style.display = gameMode === 'mata-pombo' ? 'none' : '';
  grenadeHud.textContent = `G · ${grenadeCount}`;
}

function updateShop() {
  document.querySelectorAll('[data-buy]').forEach((button) => {
    const key = button.dataset.buy;
    if (key === 'grenade') {
      button.textContent = grenadeCount >= 2 ? 'NO MÁXIMO' : `COMPRAR (${grenadeCount}/2)`;
      button.disabled = grenadeCount >= 2 || money < 300;
      return;
    }
    const owned = ownedWeapons.includes(key);
    const active = currentWeapon === key;
    button.textContent = active ? 'EQUIPADA' : owned ? 'EQUIPAR' : 'COMPRAR';
    button.disabled = active || (!owned && money < (weaponPrices[key] || 0));
  });
}

function showShopMessage(message, ok) {
  const element = document.querySelector('#shop-message');
  element.textContent = message;
  element.style.color = ok ? '#9bd18b' : '#f08b7d';
}

// Menu de pausa (ESC): continuar, configurações ou sair da partida
function openPause() {
  if (!joined || pauseOpen || shopOpen || settingsOpen) return;
  pauseOpen = true;
  releaseInput();
  document.querySelector('#pause').classList.remove('shop-hidden');
  document.exitPointerLock?.(); // garante o cursor livre para clicar nos botões
}

function closePause() {
  if (!pauseOpen) return;
  pauseOpen = false;
  document.querySelector('#pause').classList.add('shop-hidden');
  renderer.domElement.requestPointerLock?.();
}

let leaving = false;
// Ctrl+W (agachar andando) fecha a aba: pede confirmação durante a partida
addEventListener('beforeunload', (event) => {
  if (joined && !leaving) event.preventDefault();
});

function leaveMatch() {
  leaving = true;
  // Recarregar derruba a conexão (o servidor tira você da partida) e volta à tela inicial.
  // As configurações ficam salvas no navegador.
  try {
    socket?.close();
  } finally {
    location.reload();
  }
}

function openSettings() {
  if (settingsOpen) return;
  if (shopOpen) closeShop();
  settingsOpen = true;
  releaseInput();
  document.querySelector('#pause').classList.add('shop-hidden'); // volta para ele ao fechar
  document.querySelector('#settings').classList.remove('shop-hidden');
  document.exitPointerLock?.();
}

function closeSettings() {
  if (!settingsOpen) return;
  settingsOpen = false;
  document.querySelector('#settings').classList.add('shop-hidden');
  if (pauseOpen) document.querySelector('#pause').classList.remove('shop-hidden');
  else if (joined && !shopOpen) renderer.domElement.requestPointerLock?.();
}

function bindSetting(id, key, format, toValue) {
  const input = document.querySelector(id);
  const label = document.querySelector(`${id}-value`);
  input.value = key === 'volume' ? Math.round(settings.volume * 100) : settings[key];
  label.textContent = format(settings[key]);
  input.addEventListener('input', () => {
    settings[key] = toValue(Number(input.value));
    label.textContent = format(settings[key]);
    saveSettings();
  });
}
bindSetting('#sensitivity', 'sensitivity', (v) => `${v.toFixed(2)}x`, (v) => v);
bindSetting('#volume', 'volume', (v) => `${Math.round(v * 100)}%`, (v) => v / 100);
document.querySelector('#volume').addEventListener('change', () => playSound('pistol', { volume: .6 }));
document.querySelector('#open-settings').addEventListener('click', openSettings);
document.querySelector('#pause-resume').addEventListener('click', closePause);
document.querySelector('#pause-settings').addEventListener('click', openSettings);
document.querySelector('#pause-leave').addEventListener('click', leaveMatch);
document.querySelector('#close-settings').addEventListener('click', closeSettings);
document.querySelector('#settings').addEventListener('click', (event) => {
  if (event.target.id === 'settings') closeSettings();
});

function openShop() {
  if (!joined || shopOpen || roundOver || settingsOpen || gameMode === 'mata-pombo') return;
  shopOpen = true;
  releaseInput();
  document.querySelector('#shop').classList.remove('shop-hidden');
  updateShop();
  document.exitPointerLock?.();
}

function closeShop() {
  if (!shopOpen) return;
  shopOpen = false;
  document.querySelector('#shop').classList.add('shop-hidden');
  renderer.domElement.requestPointerLock?.();
}

function showHitmarker(killed) {
  const crosshair = document.querySelector('.crosshair');
  if (!crosshair) return;
  clearTimeout(hitmarkerTimeout);
  crosshair.classList.remove('hit', 'kill');
  void crosshair.offsetWidth;
  crosshair.classList.add('hit');
  if (killed) crosshair.classList.add('kill');
  hitmarkerTimeout = setTimeout(() => crosshair.classList.remove('hit', 'kill'), killed ? 320 : 180);
}

function showHeadshot() {
  const label = document.querySelector('#headshot');
  label.classList.remove('show');
  void label.offsetWidth;
  label.classList.add('show');
}

function showScreen(title, detail, countdownLabel, duration) {
  clearInterval(screenTimer);
  document.querySelector('#screen-title').textContent = title;
  document.querySelector('#screen-detail').textContent = detail;
  const end = performance.now() + duration;
  const tick = () => {
    const left = Math.max(0, Math.ceil((end - performance.now()) / 1000));
    document.querySelector('#screen-count').textContent = `${countdownLabel} ${left}s`;
  };
  tick();
  screenTimer = setInterval(tick, 200);
  document.querySelector('#screen').classList.add('show');
}

function hideScreen() {
  clearInterval(screenTimer);
  document.querySelector('#screen').classList.remove('show');
}

function setScoreboard(visible) {
  document.querySelector('#scoreboard').classList.toggle('show', visible);
  renderScoreboard();
}

function scoreRow(player) {
  const row = document.createElement('tr');
  if (player.id === myId) row.className = 'me';
  if (player.team) row.classList.add(`team-${player.team}`);
  for (const value of [player.name, player.kills, player.deaths]) {
    const cell = document.createElement('td');
    cell.textContent = value;
    row.appendChild(cell);
  }
  return row;
}

function renderScoreboard() {
  const ranking = [...scoreboardPlayers].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
  let rows;
  if (gameMode === 'tdm') {
    rows = [];
    for (const team of ['A', 'B']) {
      const members = ranking.filter((player) => player.team === team);
      const header = document.createElement('tr');
      header.className = `team-header team-${team}`;
      const cell = document.createElement('td');
      cell.colSpan = 3;
      cell.textContent = `EQUIPE ${TEAM_NAMES[team]}${team === myTeam ? ' (você)' : ''} — ${members.reduce((sum, p) => sum + p.kills, 0)} abates`;
      header.appendChild(cell);
      rows.push(header, ...members.map(scoreRow));
    }
  } else {
    rows = ranking.map(scoreRow);
  }
  document.querySelector('#score-rows').replaceChildren(...rows);
}

// Placar dos times no topo da tela
function updateTeamScore(teamKills, limit) {
  const element = document.querySelector('#teamscore');
  element.classList.toggle('show', gameMode === 'tdm');
  if (gameMode !== 'tdm' || !teamKills) return;
  document.querySelector('#score-a').textContent = teamKills.A;
  document.querySelector('#score-b').textContent = teamKills.B;
  document.querySelector('#score-limit').textContent = `META ${limit}`;
  element.dataset.team = myTeam || '';
}

function connect() {
  const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
  socket = new WebSocket(`${protocol}://${location.host}/ws`);
  socket.onopen = () => {
    document.querySelector('#status').textContent = 'ONLINE';
    socket.send(JSON.stringify({
      type: 'join',
      name: document.querySelector('#nickname').value.trim() || 'Player',
      bots: Number(document.querySelector('#bots').value),
      difficulty: document.querySelector('#difficulty').value,
      mode: document.querySelector('#mode').value,
      map: mapSelect.value
    }));
  };
  socket.onclose = () => {
    document.querySelector('#status').textContent = 'OFFLINE';
    if (leaving) return;
    leaving = true;
    roundOver = true; // congela o jogo
    closeShop();
    releaseInput();
    document.exitPointerLock?.();
    showScreen('CONEXÃO PERDIDA', 'O servidor não respondeu.', 'Voltando ao menu em', 5000);
    setTimeout(() => location.reload(), 5000);
  };
  socket.onmessage = (event) => {
    const msg = JSON.parse(event.data);

    if (msg.type === 'init') {
      myId = msg.id;
      loadMap(msg.map);
      msg.players.forEach(addRemote);
      document.querySelector('#players').textContent = `JOGADORES: ${msg.players.length + 1}`;
    }
    if (msg.type === 'map') loadMap(msg.map);
    if (msg.type === 'mapEdits' && msg.map === currentMap) {
      removeEditorItems();
      editorItems = Array.isArray(msg.items) ? msg.items.map(item=>({...item})) : [];
      editorItems.forEach(createEditorMesh);
      try { localStorage.setItem(editorStorageKey(),JSON.stringify(msg.items||[])); } catch {}
    }
    if (msg.type === 'state') {
      loadMap(msg.map);
      const alive = new Set(msg.players.map((player) => player.id));
      gameMode = msg.mode || 'ffa';
      myTeam = msg.players.find((player) => player.id === myId)?.team || null;
      msg.players.forEach((player) => {
        addRemote(player);
        const object = remotePlayers.get(player.id);
        if (object) {
          object.userData.target = { x: player.x, y: player.y || 0, z: player.z, yaw: player.yaw || 0 };
          setPlayerWeapon(object, player.weapon || 'pistol');
          setPlayerTeam(object, player.team || null, player.name, !!player.team && player.team === myTeam);
          object.visible = !player.dead;
        }
      });
      updateTeamScore(msg.teamKills, msg.killLimit);
      for (const id of remotePlayers.keys()) if (!alive.has(id)) removeRemote(id);
      document.querySelector('#players').textContent = `JOGADORES: ${msg.players.length}`;
      scoreboardPlayers = msg.players;
      grenadeView.sync(msg.grenades || []);
      const nextScoreboardSignature = `${gameMode}|${myTeam}|${msg.players.map(p => `${p.id}:${p.name}:${p.kills}:${p.deaths}:${p.team}`).sort().join('|')}`;
      const scoreboardChanged = nextScoreboardSignature !== scoreboardSignature;
      if (scoreboardChanged) scoreboardSignature = nextScoreboardSignature;
      const seconds = Math.ceil(msg.timeLeft / 1000);
      document.querySelector('#round').textContent =
        `${gameMode === 'mata-pombo' ? 'MATA-POMBO' : `ROUND ${msg.round}`} · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} · META ${msg.killLimit}${gameMode === 'tdm' ? ' (EQUIPE)' : ''}`;
      if (scoreboardChanged) renderScoreboard();
    }
    if (msg.type === 'hit' && msg.target === myId) {
      showDamageFrom(msg.from);
      health = Math.max(0, Number(msg.health) || 0);
      document.querySelector('#health').textContent = `${health} HP`;
    }
    if (msg.type === 'economy') {
      money = msg.money;
      currentWeapon = msg.currentWeapon;
      ammo = msg.ammo;
      reserve = msg.reserve;
      ownedWeapons = msg.ownedWeapons || [];
      grenadeCount = msg.grenades || 0;
      updateEconomyHud();
      updateShop();
    }
    if (msg.type === 'respawn') {
      camera.position.set(msg.x, 1.7, msg.z);
      yaw = Math.atan2(msg.x, msg.z); // renasce olhando para o centro
      pitch = 0;
      recoilPitch = 0;
      recoilYaw = 0;
      recoilBurst = 0;
      weaponSwap = null;
      applyLook();
      velocityY = 0;
      onGround = true;
      dead = false;
      crouching = false;
      eyeHeight = EYE;
      reloading = null;
      health = 100;
      document.querySelector('#health').textContent = `${health} HP`;
      if (!roundOver) hideScreen();
    }
    if (msg.type === 'death') {
      dead = true;
      reloading = null;
      health = 0;
      document.querySelector('#health').textContent = '0 HP';
      releaseInput();
      const gun = msg.weapon === 'grenade' ? 'GRANADA' : weaponInfo[msg.weapon]?.name || msg.weapon;
      showScreen('VOCÊ MORREU', `${msg.killer} · ${gun}${msg.headshot ? ' · TIRO NA CABEÇA' : ''}`, 'Renascendo em', msg.respawnIn);
    }
    if (msg.type === 'roundEnd') {
      roundOver = true;
      reloading = null;
      closeShop();
      releaseInput();
      showScreen(`FIM DO ROUND ${msg.round}`, msg.winner ? `Vencedor: ${msg.winner}` : 'Empate', 'Próximo round em', msg.nextIn);
      setScoreboard(true);
    }
    if (msg.type === 'roundStart') {
      roundOver = false;
      effects.clear();
      grenadeView.clear();
      hideScreen();
      setScoreboard(false);
    }
    if (msg.type === 'reloading') {
      reloading = { start: performance.now(), duration: msg.duration };
      playReloadSound();
    }
    if (msg.type === 'ping') send({ type: 'pong', t: msg.t });
    if (msg.type === 'shot') {
      playRemoteShot(msg);
      minimap.shot(msg);
      drawRemoteShot(msg);
    }
    if (msg.type === 'purchase') showShopMessage(msg.message, msg.ok);
    if (msg.type === 'hitConfirm') {
      showHitmarker(!!msg.killed);
      playHitConfirm(!!msg.killed);
      if (msg.headshot) showHeadshot();
    }
    if (msg.type === 'feed') addFeed(msg);
    if (msg.type === 'explosion') {
      const [x, y, z] = msg.pos;
      grenadeView.explode(x, y, z);
      const distance = Math.hypot(x - camera.position.x, z - camera.position.z);
      playSound('explosion', { volume: Math.max(.12, 1 - distance / 60) });
    }
    if (msg.type === 'streak') showStreak(msg);
  };
}

document.querySelector('#play').addEventListener('click', () => {
  if (joined) return;
  joined = true;
  initAudio(); // O primeiro clique libera o áudio nos navegadores.
  document.querySelector('#overlay').style.display = 'none';
  connect();
  renderer.domElement.requestPointerLock?.();
});

document.querySelectorAll('[data-buy]').forEach((button) => {
  button.addEventListener('click', () => {
    const key = button.dataset.buy;
    if (ownedWeapons.includes(key)) send({ type: 'switchWeapon', weapon: key });
    // 'grenade' nunca entra em ownedWeapons: sempre compra
    else send({ type: 'buy', weapon: key });
  });
});
document.querySelector('#shop').addEventListener('click', (event) => {
  if (event.target.id === 'shop') closeShop();
});

document.addEventListener('mousemove', (event) => {
  if (document.pointerLockElement !== renderer.domElement) return;
  const sensitivity = .0022 * (camera.fov / 75) * settings.sensitivity; // mais precisão ao mirar
  yaw -= event.movementX * sensitivity;
  pitch -= event.movementY * sensitivity;
  applyLook();
});

function applyLook() {
  pitch = Math.max(-1.35, Math.min(1.35, pitch));
  camera.rotation.order = 'YXZ';
  camera.rotation.set(pitch, yaw, 0);
}

document.addEventListener('keydown', (event) => {
  if (event.code === 'Tab' && joined) {
    event.preventDefault();
    setScoreboard(true);
    return;
  }
  if (event.code === 'KeyO' && !event.repeat && joined && !pauseOpen) {
    if (settingsOpen) closeSettings();
    else openSettings();
    return;
  }
  if (settingsOpen) {
    if (event.code === 'Escape') closeSettings();
    return;
  }
  if (event.code === 'KeyB' && !event.repeat && !pauseOpen) {
    if (shopOpen) closeShop();
    else openShop();
    return;
  }
  if (shopOpen) {
    if (event.code === 'Escape') closeShop();
    return;
  }
  if (pauseOpen) {
    if (event.code === 'Escape') closePause();
    return;
  }
  if (event.code === 'Escape' && joined) {
    openPause();
    return;
  }
  if (['ControlLeft', 'ControlRight', 'KeyC'].includes(event.code)) {
    event.preventDefault();
    crouching = true;
  }
  keys[event.code] = true;
  if (event.code === 'Space' && onGround) {
    velocityY = gameMode === 'mata-pombo' ? 7.4 : 5.5;
    onGround = false;
  }
  const primary = gameMode === 'mata-pombo' ? 'scout' : ['m4a1', 'ak47'].find((key) => ownedWeapons.includes(key));
  const slots = gameMode === 'mata-pombo' ? { Digit1: 'scout', Digit2: 'knife' } : { Digit1: primary, Digit2: 'pistol', Digit3: 'knife', Digit4: 'deagle' };
  if (slots[event.code] && ownedWeapons.includes(slots[event.code])) {
    send({ type: 'switchWeapon', weapon: slots[event.code] });
  }
  if (event.code === 'KeyR') reload();
  if (event.code === 'KeyG' && !event.repeat) throwGrenade();
  if (event.code === 'KeyM' && !event.repeat) document.querySelector('#minimap').classList.toggle('hidden');
});
document.addEventListener('keyup', (event) => {
  keys[event.code] = false;
  if (['ControlLeft', 'ControlRight', 'KeyC'].includes(event.code)) crouching = false;
  if (event.code === 'Tab' && !roundOver) setScoreboard(false);
});

function reload() {
  const capacity = weaponInfo[currentWeapon]?.magazine || 0;
  if (dead || roundOver || reloading || weaponSwap || ammo >= capacity || reserve <= 0) return;
  send({ type: 'reload' }); // o servidor responde com a duração
}

function releaseInput() {
  triggerHeld = false;
  aimHeld = false;
  for (const code of Object.keys(keys)) keys[code] = false;
  crouching = false;
  if (!roundOver) setScoreboard(false);
}

function canAct() {
  return joined && !shopOpen && !settingsOpen && !pauseOpen && !dead && !roundOver && document.pointerLockElement === renderer.domElement;
}

function shoot() {
  if (currentWeapon === 'knife') {
    const now = performance.now();
    if (now - lastShot < weaponInfo.knife.fireDelay) return;
    lastShot = now;
    send({ type: 'melee' });
    kick = 1;
    return;
  }
  const info = weaponInfo[currentWeapon];
  const now = performance.now();
  if (reloading || weaponSwap || now - lastShot < info.fireDelay) return;
  if (ammo <= 0) {
    triggerHeld = false;
    playEmptySound();
    reload();
    return;
  }
  // Mantém a cadência estável na rajada, sem depender da taxa de quadros
  lastShot = now - lastShot < info.fireDelay * 2 ? lastShot + info.fireDelay : now;
  ammo--;
  document.querySelector('#ammo').textContent = `${ammo} / ${reserve}`;
  playGunshot(currentWeapon);

  const spread = currentSpread();
  const angle = Math.random() * Math.PI * 2;
  const radius = Math.random() * spread;
  camera.updateMatrixWorld();
  raycaster.setFromCamera(new THREE.Vector2(Math.cos(angle) * radius / camera.aspect, Math.sin(angle) * radius), camera);
  // Quem foi atingido é decidido pelo servidor; aqui só vai a direção do tiro
  const { direction } = raycaster.ray;
  send({ type: 'shoot', dx: direction.x, dy: direction.y, dz: direction.z });
  drawOwnShot(raycaster.ray);

  // Padrão de recuo por arma: rajadas sobem e alternam levemente para os lados.
  const patterns = {
    pistol: [.9, 1.05, .92, 1.12], deagle: [1.25, .9, 1.15],
    ak47: [1, 1.12, 1.2, 1.28, 1.18, 1.32],
    m4a1: [.82, .9, .98, 1.04, 1.1, 1.14],
    scout: [1.35]
  };
  const pattern = patterns[currentWeapon] || [1];
  const step = recoilBurst++ % pattern.length;
  const adsControl = aim > .5 ? .58 : 1;
  const climb = info.recoil * pattern[step] * adsControl;
  const sidePattern = (step % 2 === 0 ? 1 : -1) * (currentWeapon === 'ak47' ? .72 : .42);
  const side = sidePattern * climb + (Math.random() - .5) * climb * .18;
  pitch += climb;
  recoilPitch += climb * .72;
  yaw += side;
  recoilYaw += side * .58;
  applyLook();
  kick = 1;
  bloom = Math.min(.05, bloom + info.spread * .45);
  flashUntil = now + 45;
}

function throwGrenade() {
  const now = performance.now();
  if (!canAct() || grenadeCount <= 0 || now - lastThrow < 900) return;
  lastThrow = now;
  const direction = camera.getWorldDirection(new THREE.Vector3());
  send({ type: 'grenade', dx: direction.x, dy: direction.y, dz: direction.z });
  playSound('throw', { volume: .7 });
}

function showStreak({ id, name, count, title }) {
  const element = document.querySelector('#streak');
  element.textContent = id === myId ? `${title} · ${count} ABATES · +$200` : `${name}: ${title} (${count})`;
  element.classList.remove('show');
  void element.offsetWidth;
  element.classList.add('show');
  if (id === myId) playSound('streak', { volume: .5 });
}

// Traçante e marca do próprio tiro, desenhados na hora (o acerto oficial vem do servidor)
const muzzle = new THREE.Vector3();
function drawOwnShot(ray) {
  const targets = [...remotePlayers.values()].filter((object) => object.visible);
  raycaster.far = 110;
  const hit = raycaster.intersectObjects(targets, true).find(({ object }) => {
    for (let node = object; node; node = node.parent) if (!node.visible) return false;
    return true;
  });
  const wall = effects.surface(ray.origin, ray.direction, 110);
  let end;
  if (hit && (!wall || hit.distance < wall.distance)) {
    end = hit.point;
    effects.blood(end, ray.direction);
  } else if (wall) {
    end = wall.point;
    effects.impact(wall.point, wall.normal);
  } else {
    end = ray.origin.clone().addScaledVector(ray.direction, 110);
  }
  weapon.children[0].userData.flash.getWorldPosition(muzzle);
  effects.tracer(muzzle, end, true);
}

// Tiro de outro jogador ou bot: traçante saindo da altura da arma dele
function drawRemoteShot({ origin, dir, distance, player }) {
  const start = new THREE.Vector3(...origin);
  const direction = new THREE.Vector3(...dir).normalize();
  const end = start.clone().addScaledVector(direction, distance);
  if (player) effects.blood(end, direction);
  else {
    const wall = effects.surface(start, direction, distance + .3);
    if (wall) effects.impact(wall.point, wall.normal);
  }
  const gun = start.clone().addScaledVector(direction, .7);
  gun.y -= .3;
  effects.tracer(gun, end);
}

// Indicador de dano: um arco na direção de quem atirou, que acompanha o giro da câmera
const damageMarks = [];
function showDamageFrom(from) {
  if (!from) return;
  const element = document.createElement('div');
  element.className = 'damage-mark';
  element.appendChild(document.createElement('i'));
  document.querySelector('#damage').appendChild(element);
  damageMarks.push({ element, from, born: performance.now() });
  if (damageMarks.length > 6) damageMarks.shift().element.remove();
}

function updateDamageMarks() {
  const now = performance.now();
  for (let i = damageMarks.length - 1; i >= 0; i--) {
    const mark = damageMarks[i];
    const age = (now - mark.born) / 1300;
    if (age >= 1 || dead) {
      mark.element.remove();
      damageMarks.splice(i, 1);
      continue;
    }
    const dx = mark.from.x - camera.position.x;
    const dz = mark.from.z - camera.position.z;
    const relative = Math.atan2(-dx, -dz) - yaw; // positivo = à esquerda
    mark.element.style.transform = `rotate(${-relative}rad)`;
    mark.element.style.opacity = String(Math.min(1, (1 - age) * 2.2));
  }
}

// Kill feed com várias linhas
function addFeed(msg) {
  const entry = document.createElement('div');
  entry.className = 'feed-entry';
  if (msg.kill) {
    const { killer, killerId, killerTeam, victim, victimId, victimTeam, weapon: gun, headshot } = msg.kill;
    if (killerId === myId || victimId === myId) entry.classList.add('me');
    const name = (text, cls) => {
      const span = document.createElement('span');
      span.className = cls;
      span.textContent = text;
      return span;
    };
    entry.append(
      name(killer, `killer ${killerTeam ? `team-${killerTeam}` : ''}`),
      name(gun === 'grenade' ? 'GRANADA' : weaponInfo[gun]?.name || gun, 'gun'),
      ...(headshot ? [name('CABEÇA', 'hs')] : []),
      name(victim, `victim ${victimTeam ? `team-${victimTeam}` : ''}`)
    );
  } else {
    entry.classList.add('info');
    entry.textContent = msg.text;
  }
  const feed = document.querySelector('#feed');
  feed.appendChild(entry);
  while (feed.children.length > 6) feed.firstChild.remove();
  setTimeout(() => entry.classList.add('out'), msg.kill ? 6000 : 3500);
  setTimeout(() => entry.remove(), msg.kill ? 6500 : 4000);
}

function currentSpread() {
  const base = weaponInfo[currentWeapon].spread;
  const stance = (moving ? 1.8 : 1) * (onGround ? 1 : 2.2);
  return (base * stance + bloom) * (1 - aim * .85);
}

function updateWeapon(dt) {
  const info = weaponInfo[currentWeapon];
  aim += ((aimHeld && !shopOpen && !reloading ? 1 : 0) - aim) * Math.min(1, dt * 14);
  kick *= Math.exp(-dt * 16);
  bloom *= Math.exp(-dt * 7);
  const recover = recoilPitch * Math.min(1, dt * 7.5);
  const recoverSide = recoilYaw * Math.min(1, dt * 5.5);
  if (Math.abs(recover) > .00001 || Math.abs(recoverSide) > .00001) {
    recoilPitch -= recover;
    recoilYaw -= recoverSide;
    pitch -= recover;
    yaw -= recoverSide;
    applyLook();
  }

  const fov = THREE.MathUtils.lerp(75, info.aimFov, aim);
  if (Math.abs(camera.fov - fov) > .01) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }

  // Troca em duas etapas: recua a arma antiga, troca no ponto baixo e apresenta a nova.
  if (weaponSwap) {
    const elapsed = performance.now() - weaponSwap.start;
    const progress = Math.min(1, elapsed / weaponSwap.duration);
    if (progress >= .5 && !weaponSwap.switched) {
      attachWeaponModel(weaponSwap.nextType);
      weaponSwap.switched = true;
    }
    const modelSwap = weapon.children[0];
    if (modelSwap) {
      const phase = progress < .5 ? progress * 2 : (1 - progress) * 2;
      const eased = phase * phase * (3 - 2 * phase);
      const base = modelSwap.userData.hip;
      modelSwap.position.set(base[0] + .08 * eased, base[1] - .34 * eased, base[2] + .12 * eased);
      modelSwap.rotation.set(.03 + .55 * eased, .24 * (1 - eased), .42 * eased);
    }
    if (progress >= 1) weaponSwap = null;
    if (weaponSwap) {
      document.querySelector('#reload').classList.remove('show');
      return;
    }
  }

  const model = weapon.children[0];
  if (!model) return;
  const { hip, aim: sights, flash } = model.userData;
  const push = kick * (.05 - aim * .025);
  model.position.set(
    THREE.MathUtils.lerp(hip[0], sights[0], aim),
    THREE.MathUtils.lerp(hip[1], sights[1], aim),
    THREE.MathUtils.lerp(hip[2], sights[2], aim) + push
  );
  model.rotation.set((.03 + kick * .07) * (1 - aim), .24 * (1 - aim), 0);

  // Recarga com sequência visual: abaixa, manipula o carregador, arma o ferrolho e retorna.
  const progress = reloading ? Math.min(1, (performance.now() - reloading.start) / reloading.duration) : 0;
  if (reloading) {
    const dip = Math.sin(Math.min(1, progress * 1.35) * Math.PI / 2);
    const seat = Math.max(0, Math.min(1, (progress - .48) * 7));
    const bolt = Math.max(0, Math.min(1, (progress - .76) * 8));
    const settle = Math.max(0, Math.min(1, (1 - progress) * 7));
    const handMotion = Math.sin(progress * Math.PI * 10) * .012;
    model.position.y -= .19 * dip * settle + handMotion;
    model.position.x += .055 * dip * settle;
    model.rotation.x -= .58 * dip * settle;
    model.rotation.z = .72 * dip * settle;
    // Pequeno tranco no fim simula o ferrolho voltando à posição.
    model.position.z += bolt * (1 - bolt) * .045;
    if (progress >= 1) {
      reloading = null;
      kick = Math.max(kick, .22);
    }
  }
  document.querySelector('#reload').classList.toggle('show', !!reloading);
  document.querySelector('#reload-fill').style.width = `${progress * 100}%`;
  // SSG 08: com a luneta aberta, esconde o modelo 3D e mostra o retículo
  const scoped = currentWeapon === 'scout' && aim > .9 && !dead;
  document.querySelector('#scope').classList.toggle('on', scoped);
  weapon.visible = !dead && !scoped;
  flash.visible = performance.now() < flashUntil;
  if (flash.visible) flash.rotation.z = Math.random() * Math.PI;

  const crosshair = document.querySelector('.crosshair');
  // No Mata-Pombo, a mira central só aparece quando o jogador está mirando.
  crosshair.style.display = gameMode === 'mata-pombo' && aim <= .5 ? 'none' : '';
  crosshair.classList.toggle('aiming', aim > .5);
  crosshair.style.setProperty('--spread', 1 + currentSpread() * 18);
}

document.addEventListener('mousedown', (event) => {
  if (!canAct()) return;
  if (event.button === 2) aimHeld = true;
  if (event.button === 0) {
    triggerHeld = true;
    shoot();
  }
});
document.addEventListener('mouseup', (event) => {
  if (event.button === 0) triggerHeld = false;
  if (event.button === 2) aimHeld = false;
});
document.addEventListener('contextmenu', (event) => event.preventDefault());
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement === renderer.domElement) return;
  releaseInput();
  // O navegador consome o ESC enquanto o mouse está preso: perder o mouse sem loja/configurações abertas = pausa
  openPause();
});
addEventListener('blur', releaseInput);
renderer.domElement.addEventListener('click', () => {
  if (joined && !shopOpen && !settingsOpen && !pauseOpen) renderer.domElement.requestPointerLock?.();
});

const RADIUS = .35;
const STEP = .15; // desnível que se vence sem pular
const EYE = 1.7;

function overlap(solid, position) {
  const geometry = solid.geometry;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  const w = (max.x - min.x) * solid.scale.x;
  const d = (max.z - min.z) * solid.scale.z;
  const height = (max.y - min.y) * solid.scale.y;
  const cos = Math.abs(Math.cos(solid.rotation.y));
  const sin = Math.abs(Math.sin(solid.rotation.y));
  const width = cos * w + sin * d;
  const depth = sin * w + cos * d;
  const dx = position.x - solid.position.x;
  const dz = position.z - solid.position.z;
  const x = width / 2 + RADIUS - Math.abs(dx);
  const z = depth / 2 + RADIUS - Math.abs(dz);
  return x > 0 && z > 0 ? { x, z, dx, dz, top: solid.position.y + height / 2 } : null;
}

// Empurra o jogador para fora de paredes e blocos mais altos que os pés
function collide(position, playerEyeHeight = EYE) {
  for (const solid of solids) {
    const o = overlap(solid, position);
    if (!o || position.y - playerEyeHeight >= o.top - STEP) continue;
    if (o.x < o.z) position.x += Math.sign(o.dx || 1) * o.x;
    else position.z += Math.sign(o.dz || 1) * o.z;
  }
}

// Altura da superfície curva do half-pipe na posição do jogador.
function skateRampHeight(position) {
  if (currentMap !== 'pracinha') return null;
  const scale = 1.35;
  const cx = -17.2 * scale, cz = -7.0 * scale;
  const halfWidth = (8.4 - .5) / 2;
  const halfLength = (9.4 - .5) / 2;
  const flatHalf = 1.35;
  const radius = halfLength / 2 - flatHalf;
  const dx = Math.abs(position.x - cx);
  const dz = Math.abs(position.z - cz);
  if (dx > halfWidth - .12 || dz > halfLength) return null;
  const t = Math.max(0, Math.min(radius, dz - flatHalf));
  return .12 + .16 + 1.65 * (1 - Math.sqrt(Math.max(0, 1 - (t / radius) ** 2)));
}

// Altura do chão ou do topo de bloco sob os pés
function groundAt(position, feet) {
  let ground = 0;
  for (const solid of solids) {
    const o = overlap(solid, position);
    if (o && o.top <= feet + STEP) ground = Math.max(ground, o.top);
  }
  const ramp = skateRampHeight(position);
  if (ramp !== null) ground = Math.max(ground, ramp);
  return ground;
}

function update(dt) {
  if (!joined || shopOpen || settingsOpen || dead || roundOver) return;
  const targetEyeHeight = crouching ? 1.05 : EYE;
  const feetBeforeHeightChange = camera.position.y - eyeHeight;
  eyeHeight = THREE.MathUtils.damp(eyeHeight, targetEyeHeight, 14, dt);
  camera.position.y = feetBeforeHeightChange + eyeHeight;
  const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const move = new THREE.Vector3();
  if (keys.KeyW) move.add(forward);
  if (keys.KeyS) move.sub(forward);
  if (keys.KeyD) move.add(right);
  if (keys.KeyA) move.sub(right);
  moving = move.lengthSq() > 0;
  if (moving) move.normalize().multiplyScalar(((gameMode === 'mata-pombo' ? 7.2 : 6) - aim * (gameMode === 'mata-pombo' ? 1.2 : 2.8)) * (crouching ? .48 : 1) * dt);
  const wasGrounded = onGround;
  camera.position.add(move);
  const mapBound = (MAP_BOUNDS[currentMap] ?? 21) - 1.5;
  camera.position.x = THREE.MathUtils.clamp(camera.position.x, -mapBound, mapBound);
  camera.position.z = THREE.MathUtils.clamp(camera.position.z, -mapBound, mapBound);
  collide(camera.position, eyeHeight);
  const feet = camera.position.y - eyeHeight;
  const ground = groundAt(camera.position, feet);
  if (wasGrounded && ground > 0) {
    camera.position.y = ground + eyeHeight;
    velocityY = 0;
  } else {
    velocityY -= (gameMode === 'mata-pombo' ? 5.2 : 14) * dt;
    camera.position.y += velocityY * dt;
  }
  onGround = camera.position.y - eyeHeight <= ground + .015;
  if (onGround) {
    camera.position.y = ground + eyeHeight;
    velocityY = 0;
  }
  weapon.position.y = Math.sin(clock.elapsedTime * 10) * (moving ? .012 * (1 - aim * .85) : 0);
  if (triggerHeld && weaponInfo[currentWeapon].auto && canAct()) shoot();
  const now = performance.now();
  if (now - lastMoveSent >= 50) {
    lastMoveSent = now;
    send({ type: 'move', x: camera.position.x, y: camera.position.y - eyeHeight, z: camera.position.z, yaw, crouching });
  }
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), .05);
  update(dt);
  updateWeapon(dt);
  effects.update(dt);
  updateDamageMarks();
  grenadeView.update(dt);
  if (joined) minimap.draw({ x: camera.position.x, z: camera.position.z, yaw, myId, myTeam, players: scoreboardPlayers, grenades: grenadeView.positions() });
  for (const model of remotePlayers.values()) animatePlayer(model, model.userData.target, dt);
  renderer.render(scene, camera);
}
equipVisualWeapon('pistol');
animate();

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
