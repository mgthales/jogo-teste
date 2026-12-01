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
const sun = new THREE.DirectionalLight(0xffe2b2, 1.5);
sun.position.set(-8, 15, 6);
scene.add(sun);

const mat = (color) => new THREE.MeshLambertMaterial({ color });
const floor = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), mat(0x77796f));
floor.rotation.x = -Math.PI / 2;
floor.position.y = -0.06;
scene.add(floor);

function box(x, y, z, sx, sy, sz, color) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat(color));
  mesh.position.set(x, y, z);
  scene.add(mesh);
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
let hitmarkerTimeout = null;

const weaponInfo = {
  pistol: { name: 'PISTOLA', fireDelay: 250, magazine: 12 },
  deagle: { name: 'DESERT EAGLE', fireDelay: 450, magazine: 7 },
  ak47: { name: 'AK-47', fireDelay: 105, magazine: 30 },
  m4a1: { name: 'M4A1', fireDelay: 85, magazine: 30 }
};
const weaponPrices = { pistol: 0, deagle: 700, ak47: 2700, m4a1: 3100 };
const keys = {};
const clock = new THREE.Clock();

// Efeitos sonoros sintetizados no navegador: não precisam de arquivos externos.
let audioContext = null;
let noiseBuffer = null;

function initAudio() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return false;
  if (!audioContext) {
    audioContext = new AudioContextClass();
    noiseBuffer = audioContext.createBuffer(1, audioContext.sampleRate, audioContext.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  if (audioContext.state === 'suspended') audioContext.resume();
  return true;
}

function playGunshot(type) {
  if (!initAudio()) return;
  const profiles = {
    pistol: { low: 125, high: 760, duration: .13, volume: .24 },
    deagle: { low: 72, high: 430, duration: .24, volume: .34 },
    ak47: { low: 105, high: 920, duration: .11, volume: .22 },
    m4a1: { low: 145, high: 1150, duration: .085, volume: .19 }
  };
  const sound = profiles[type] || profiles.pistol;
  const now = audioContext.currentTime;

  const noise = audioContext.createBufferSource();
  noise.buffer = noiseBuffer;
  const filter = audioContext.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(sound.high, now);
  filter.frequency.exponentialRampToValueAtTime(100, now + sound.duration);
  const noiseGain = audioContext.createGain();
  noiseGain.gain.setValueAtTime(sound.volume, now);
  noiseGain.gain.exponentialRampToValueAtTime(.001, now + sound.duration);
  noise.connect(filter).connect(noiseGain).connect(audioContext.destination);
  noise.start(now);
  noise.stop(now + sound.duration);

  const punch = audioContext.createOscillator();
  const punchGain = audioContext.createGain();
  punch.type = 'sawtooth';
  punch.frequency.setValueAtTime(sound.low, now);
  punch.frequency.exponentialRampToValueAtTime(38, now + sound.duration * .8);
  punchGain.gain.setValueAtTime(sound.volume * .75, now);
  punchGain.gain.exponentialRampToValueAtTime(.001, now + sound.duration * .8);
  punch.connect(punchGain).connect(audioContext.destination);
  punch.start(now);
  punch.stop(now + sound.duration);
}

function playReloadSound() {
  if (!initAudio()) return;
  const now = audioContext.currentTime;
  [[0, 920], [.16, 560], [.42, 1180]].forEach(([offset, frequency]) => {
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.type = 'square';
    oscillator.frequency.setValueAtTime(frequency, now + offset);
    oscillator.frequency.exponentialRampToValueAtTime(frequency * .55, now + offset + .055);
    gain.gain.setValueAtTime(.0001, now + offset);
    gain.gain.exponentialRampToValueAtTime(.10, now + offset + .008);
    gain.gain.exponentialRampToValueAtTime(.0001, now + offset + .07);
    oscillator.connect(gain).connect(audioContext.destination);
    oscillator.start(now + offset);
    oscillator.stop(now + offset + .075);
  });
}

function playEmptySound() {
  if (!initAudio()) return;
  const now = audioContext.currentTime;
  const oscillator = audioContext.createOscillator();
  const gain = audioContext.createGain();
  oscillator.type = 'square';
  oscillator.frequency.setValueAtTime(180, now);
  gain.gain.setValueAtTime(.08, now);
  gain.gain.exponentialRampToValueAtTime(.001, now + .045);
  oscillator.connect(gain).connect(audioContext.destination);
  oscillator.start(now);
  oscillator.stop(now + .05);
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
  while (weapon.children.length) weapon.remove(weapon.children[0]);
  const rifle = type === 'ak47' || type === 'm4a1';
  const color = type === 'deagle' ? 0x777b80 : type === 'ak47' ? 0x6b4a2d : type === 'm4a1' ? 0x343d43 : 0x252a2d;
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(rifle ? .22 : .18, rifle ? .18 : .16, rifle ? .82 : .65),
    mat(color)
  );
  body.position.set(.34, -.28, rifle ? -.62 : -.55);
  weapon.add(body);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(.035, .035, rifle ? .62 : .45, 6), mat(0x111416));
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(.34, -.25, rifle ? -1.12 : -.98);
  weapon.add(barrel);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(.12, .25, .14), mat(0x493a2b));
  grip.position.set(.34, -.45, -.42);
  weapon.add(grip);
  if (rifle) {
    const stock = new THREE.Mesh(new THREE.BoxGeometry(.16, .16, .28), mat(color));
    stock.position.set(.34, -.27, -.15);
    weapon.add(stock);
  }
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
  yaw -= event.movementX * .0022;
  pitch -= event.movementY * .0022;
  pitch = Math.max(-1.35, Math.min(1.35, pitch));
  camera.rotation.order = 'YXZ';
  camera.rotation.set(pitch, yaw, 0);
});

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
  if (event.code === 'KeyR') {
    const capacity = weaponInfo[currentWeapon]?.magazine || 0;
    if (ammo < capacity && reserve > 0) playReloadSound();
    send({ type: 'reload' });
  }
});
document.addEventListener('keyup', (event) => {
  keys[event.code] = false;
});

document.addEventListener('mousedown', (event) => {
  if (event.button !== 0 || !joined || shopOpen || document.pointerLockElement !== renderer.domElement) return;
  const now = performance.now();
  const delay = weaponInfo[currentWeapon]?.fireDelay || 250;
  if (now - lastShot < delay) return;
  if (ammo <= 0) {
    playEmptySound();
    return;
  }
  lastShot = now;
  playGunshot(currentWeapon);

  raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
  const hits = raycaster.intersectObjects([...remotePlayers.values()], true);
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
});

function update(dt) {
  if (!joined || shopOpen) return;
  const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const move = new THREE.Vector3();
  if (keys.KeyW) move.add(forward);
  if (keys.KeyS) move.sub(forward);
  if (keys.KeyD) move.add(right);
  if (keys.KeyA) move.sub(right);
  if (move.lengthSq()) move.normalize().multiplyScalar(6 * dt);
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
  weapon.position.y = Math.sin(clock.elapsedTime * 10) * (move.lengthSq() ? .012 : 0);
  send({ type: 'move', x: camera.position.x, z: camera.position.z, yaw });
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), .05);
  update(dt);
  renderer.render(scene, camera);
}
animate();

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
