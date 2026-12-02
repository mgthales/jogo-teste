import * as THREE from 'three';
import { createWeaponModel } from './weapons.js';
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
const mat = (color) => new THREE.MeshLambertMaterial({ color });
const floor = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), mat(0x77796f));
floor.rotation.x = -Math.PI / 2;
floor.position.y = -0.06;
scene.add(floor);

function box(x, y, z, sx, sy, sz, color) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat(color));
  mesh.position.set(x, y, z);
  scene.add(mesh);
  if (sy > 1) solids.push(mesh);
  return mesh;
}

box(0, 2, -22, 46, 4, 1, 0x77756a);
box(0, 2, 22, 46, 4, 1, 0x77756a);
box(-23, 2, 0, 1, 4, 44, 0x77756a);
box(23, 2, 0, 1, 4, 44, 0x77756a);
for (const [x, z] of [[-9,-9],[9,-9],[-9,9],[9,9],[0,0],[-16,0],[16,0]]) {
  box(x, 1.1, z, 3.2, 2.2, 3.2, 0x777d78);
}
for (let i = -18; i <= 18; i += 6) box(i, 0.04, 0, 0.12, 0.02, 40, 0x8d8d80);

const weapon = new THREE.Group();
camera.add(weapon);
scene.add(camera);

const remotePlayers = new Map();
const playerGeo = new THREE.BoxGeometry(.7, 1.6, .7);
const playerMat = new THREE.MeshLambertMaterial({ color: 0x397aa0 });

let socket;
let myId = null;
let joined = false;
let health = 100;
let ammo = 12;
let reserve = 48;
let money = 800;
let currentWeapon = 'pistol';
let ownedWeapons = ['pistol'];
let shopOpen = false;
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
let moving = false;
let flashUntil = 0;
let hitmarkerTimeout = null;

const weaponInfo = {
  pistol: { name: 'PISTOLA', fireDelay: 250, magazine: 12, auto: false, aimFov: 60, recoil: .014, spread: .012 },
  deagle: { name: 'DESERT EAGLE', fireDelay: 450, magazine: 7, auto: false, aimFov: 58, recoil: .045, spread: .014 },
  ak47: { name: 'AK-47', fireDelay: 105, magazine: 30, auto: true, aimFov: 48, recoil: .017, spread: .018 },
  m4a1: { name: 'M4A1', fireDelay: 85, magazine: 30, auto: true, aimFov: 45, recoil: .011, spread: .015 }
};
const weaponPrices = { pistol: 0, deagle: 700, ak47: 2700, m4a1: 3100 };
const keys = {};
const clock = new THREE.Clock();

// Sons de armas em MP3 CC0, carregados do SFXMint (hotlink permitido).
// Cada disparo usa uma cópia independente para permitir tiros sobrepostos.
const soundUrls = {
  pistol: 'https://sfxmint.com/dl/impact-gunshot-10.mp3',
  deagle: 'https://sfxmint.com/dl/impact-gunshot-22.mp3',
  ak47: 'https://sfxmint.com/dl/impact-gunshot-26.mp3',
  m4a1: 'https://sfxmint.com/dl/impact-gunshot-30.mp3',
  reload: 'https://sfxmint.com/dl/mechanical-reload-14.mp3',
  dryFirePistol: 'https://sfxmint.com/dl/gun-dry-fire-02.mp3',
  dryFireRifle: 'https://sfxmint.com/dl/gun-dry-fire-05.mp3'
};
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
  audio.volume = options.volume ?? original.volume;
  audio.playbackRate = options.playbackRate ?? 1;
  audio.currentTime = 0;
  audio.play().catch(() => {
    // O navegador pode bloquear áudio até a primeira interação do jogador.
  });
}

function playGunshot(type) {
  const variation = type === 'ak47' || type === 'm4a1'
    ? 0.97 + Math.random() * 0.06
    : 0.99 + Math.random() * 0.025;
  playSound(type, { playbackRate: variation });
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
  const group = new THREE.Group();
  const body = new THREE.Mesh(playerGeo, playerMat.clone());
  body.position.y = .8;
  group.add(body);
  const head = new THREE.Mesh(new THREE.BoxGeometry(.42, .42, .42), mat(0xc39a78));
  head.position.y = 1.85;
  group.add(head);
  group.position.set(player.x, 0, player.z);
  scene.add(group);
  remotePlayers.set(player.id, group);
}

function removeRemote(id) {
  const object = remotePlayers.get(id);
  if (object) {
    scene.remove(object);
    remotePlayers.delete(id);
  }
}

function equipVisualWeapon(type) {
  const model = createWeaponModel(type);
  if (weapon.children[0] === model) return;
  weapon.clear();
  weapon.add(model);
  model.userData.flash.visible = false;
  triggerHeld = false;
  bloom = 0;
  kick = 0;
}

function updateEconomyHud() {
  document.querySelector('#money').textContent = '$' + money.toLocaleString('pt-BR');
  document.querySelector('#shop-balance').textContent = '$' + money.toLocaleString('pt-BR');
  document.querySelector('#ammo').textContent = `${ammo} / ${reserve}`;
  document.querySelector('#weapon-name').textContent = weaponInfo[currentWeapon]?.name || currentWeapon.toUpperCase();
  equipVisualWeapon(currentWeapon);
}

function updateShop() {
  document.querySelectorAll('[data-buy]').forEach((button) => {
    const key = button.dataset.buy;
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

function openShop() {
  if (!joined || shopOpen) return;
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

function connect() {
  const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
  socket = new WebSocket(`${protocol}://${location.hostname}:3001`);
  socket.onopen = () => {
    document.querySelector('#status').textContent = 'ONLINE';
    socket.send(JSON.stringify({
      type: 'join',
      name: document.querySelector('#nickname').value.trim() || 'Player'
    }));
  };
  socket.onclose = () => {
    document.querySelector('#status').textContent = 'OFFLINE';
  };
  socket.onmessage = (event) => {
    const msg = JSON.parse(event.data);

    if (msg.type === 'init') {
      myId = msg.id;
      msg.players.forEach(addRemote);
      document.querySelector('#players').textContent = `JOGADORES: ${msg.players.length + 1}`;
    }
    if (msg.type === 'state') {
      const alive = new Set(msg.players.map((player) => player.id));
      msg.players.forEach((player) => {
        addRemote(player);
        const object = remotePlayers.get(player.id);
        if (object) {
          object.position.set(player.x, 0, player.z);
          object.rotation.y = player.yaw || 0;
        }
      });
      for (const id of remotePlayers.keys()) if (!alive.has(id)) removeRemote(id);
      document.querySelector('#players').textContent = `JOGADORES: ${msg.players.length + 1}`;
    }
    if (msg.type === 'hit' && msg.target === myId) {
      health = Math.max(0, Number(msg.health) || 0);
      document.querySelector('#health').textContent = `${health} HP`;
    }
    if (msg.type === 'economy') {
      money = msg.money;
      currentWeapon = msg.currentWeapon;
      ammo = msg.ammo;
      reserve = msg.reserve;
      ownedWeapons = msg.ownedWeapons || [];
      updateEconomyHud();
      updateShop();
    }
    if (msg.type === 'respawn') {
      camera.position.set(msg.x, 1.7, msg.z);
      velocityY = 0;
      onGround = true;
      health = 100;
      document.querySelector('#health').textContent = `${health} HP`;
    }
    if (msg.type === 'purchase') showShopMessage(msg.message, msg.ok);
    if (msg.type === 'hitConfirm') showHitmarker(!!msg.killed);
    if (msg.type === 'feed') {
      const feed = document.querySelector('#feed');
      feed.textContent = msg.text;
      setTimeout(() => {
        if (feed.textContent === msg.text) feed.textContent = '';
      }, 2500);
    }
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
    else send({ type: 'buy', weapon: key });
  });
});
document.querySelector('#shop').addEventListener('click', (event) => {
  if (event.target.id === 'shop') closeShop();
});

document.addEventListener('mousemove', (event) => {
  if (document.pointerLockElement !== renderer.domElement) return;
  const sensitivity = .0022 * (camera.fov / 75); // mais precisão ao mirar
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
  if (event.code === 'KeyB' && !event.repeat) {
    if (shopOpen) closeShop();
    else openShop();
    return;
  }
  if (shopOpen) {
    if (event.code === 'Escape') closeShop();
    return;
  }
  keys[event.code] = true;
  if (event.code === 'Space' && onGround) {
    velocityY = 5.5;
    onGround = false;
  }
  const slots = { Digit1: 'pistol', Digit2: 'deagle', Digit3: 'ak47', Digit4: 'm4a1' };
  if (slots[event.code] && ownedWeapons.includes(slots[event.code])) {
    send({ type: 'switchWeapon', weapon: slots[event.code] });
  }
  if (event.code === 'KeyR') reload();
});
document.addEventListener('keyup', (event) => {
  keys[event.code] = false;
});

function reload() {
  const capacity = weaponInfo[currentWeapon]?.magazine || 0;
  if (ammo >= capacity || reserve <= 0) return;
  playReloadSound();
  send({ type: 'reload' });
}

function releaseInput() {
  triggerHeld = false;
  aimHeld = false;
  for (const code of Object.keys(keys)) keys[code] = false;
}

function canAct() {
  return joined && !shopOpen && document.pointerLockElement === renderer.domElement;
}

function shoot() {
  const info = weaponInfo[currentWeapon];
  const now = performance.now();
  if (now - lastShot < info.fireDelay) return;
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
  const hits = raycaster.intersectObjects([...solids, ...remotePlayers.values()], true);
  let targetId = null;
  if (hits.length) {
    const group = hits[0].object.parent;
    for (const [id, object] of remotePlayers) {
      if (object === group) {
        targetId = id;
        break;
      }
    }
  }
  send({ type: 'shoot', target: targetId });

  const climb = info.recoil * (1 - aim * .4);
  pitch += climb;
  recoilPitch += climb * .7;
  yaw += (Math.random() - .5) * climb * .5;
  applyLook();
  kick = 1;
  bloom = Math.min(.05, bloom + info.spread * .45);
  flashUntil = now + 45;
}

function currentSpread() {
  const base = weaponInfo[currentWeapon].spread;
  const stance = (moving ? 1.8 : 1) * (onGround ? 1 : 2.2);
  return (base * stance + bloom) * (1 - aim * .85);
}

function updateWeapon(dt) {
  const info = weaponInfo[currentWeapon];
  aim += ((aimHeld && !shopOpen ? 1 : 0) - aim) * Math.min(1, dt * 14);
  kick *= Math.exp(-dt * 16);
  bloom *= Math.exp(-dt * 7);
  const recover = recoilPitch * Math.min(1, dt * 8);
  if (recover > .00001) {
    recoilPitch -= recover;
    pitch -= recover;
    applyLook();
  }

  const fov = THREE.MathUtils.lerp(75, info.aimFov, aim);
  if (Math.abs(camera.fov - fov) > .01) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }

  const model = weapon.children[0];
  const { hip, aim: sights, flash } = model.userData;
  const push = kick * (.05 - aim * .025);
  model.position.set(
    THREE.MathUtils.lerp(hip[0], sights[0], aim),
    THREE.MathUtils.lerp(hip[1], sights[1], aim),
    THREE.MathUtils.lerp(hip[2], sights[2], aim) + push
  );
  model.rotation.set((.03 + kick * .07) * (1 - aim), .24 * (1 - aim), 0);
  flash.visible = performance.now() < flashUntil;
  if (flash.visible) flash.rotation.z = Math.random() * Math.PI;

  const crosshair = document.querySelector('.crosshair');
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
  if (document.pointerLockElement !== renderer.domElement) releaseInput();
});
addEventListener('blur', releaseInput);
renderer.domElement.addEventListener('click', () => {
  if (joined && !shopOpen) renderer.domElement.requestPointerLock?.();
});

// Empurra o jogador para fora de paredes e blocos
function collide(position) {
  const radius = .35;
  for (const solid of solids) {
    const { width, depth } = solid.geometry.parameters;
    const dx = position.x - solid.position.x;
    const dz = position.z - solid.position.z;
    const overlapX = width / 2 + radius - Math.abs(dx);
    const overlapZ = depth / 2 + radius - Math.abs(dz);
    if (overlapX <= 0 || overlapZ <= 0) continue;
    if (overlapX < overlapZ) position.x += Math.sign(dx || 1) * overlapX;
    else position.z += Math.sign(dz || 1) * overlapZ;
  }
}

function update(dt) {
  if (!joined || shopOpen) return;
  const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const move = new THREE.Vector3();
  if (keys.KeyW) move.add(forward);
  if (keys.KeyS) move.sub(forward);
  if (keys.KeyD) move.add(right);
  if (keys.KeyA) move.sub(right);
  moving = move.lengthSq() > 0;
  if (moving) move.normalize().multiplyScalar((6 - aim * 2.8) * dt);
  camera.position.add(move);
  velocityY -= 14 * dt;
  camera.position.y += velocityY * dt;
  if (camera.position.y < 1.7) {
    camera.position.y = 1.7;
    velocityY = 0;
    onGround = true;
  }
  camera.position.x = THREE.MathUtils.clamp(camera.position.x, -21, 21);
  camera.position.z = THREE.MathUtils.clamp(camera.position.z, -21, 21);
  collide(camera.position);
  weapon.position.y = Math.sin(clock.elapsedTime * 10) * (moving ? .012 * (1 - aim * .85) : 0);
  if (triggerHeld && weaponInfo[currentWeapon].auto && canAct()) shoot();
  send({ type: 'move', x: camera.position.x, z: camera.position.z, yaw });
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), .05);
  update(dt);
  updateWeapon(dt);
  renderer.render(scene, camera);
}
equipVisualWeapon('pistol');
animate();

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
