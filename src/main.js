import * as THREE from 'three';
import { createWeaponModel } from './weapons.js';
import { buildMap } from './map.js';
import { DEFAULT_MAP, MAPS } from './mapdata.js';
import { animatePlayer, createPlayerModel, setPlayerTeam, setPlayerWeapon } from './player.js';
import { createEffects } from './effects.js';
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
let currentMap = null;
function loadMap(key) {
  if (key === currentMap || !Object.hasOwn(MAPS, key)) return;
  currentMap = key;
  effects.clear(); // marcas de tiro do mapa anterior
  buildMap(scene, solids, key);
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
let moving = false;
let flashUntil = 0;
let dead = false;
let roundOver = false;
let reloading = null; // { start, duration }
let scoreboardPlayers = [];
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

// Sons de armas em MP3 CC0, carregados do SFXMint (hotlink permitido).
// Cada disparo usa uma cópia independente para permitir tiros sobrepostos.
const soundUrls = {
  pistol: 'https://sfxmint.com/dl/impact-gunshot-10.mp3',
  scout: 'https://sfxmint.com/dl/impact-gunshot-22.mp3',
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
  audio.volume = Math.min(1, (options.volume ?? original.volume) * settings.volume);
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

function equipVisualWeapon(type) {
  const model = createWeaponModel(type);
  if (weapon.children[0] === model) return;
  weapon.clear();
  weapon.add(model);
  model.userData.flash.visible = false;
  triggerHeld = false;
  reloading = null;
  bloom = 0;
  kick = 0;
}

function updateEconomyHud() {
  document.querySelector('#money').style.display = gameMode === 'mata-pombo' ? 'none' : '';
  document.querySelector('#money').textContent = '$' + money.toLocaleString('pt-BR');
  document.querySelector('#shop-balance').textContent = '$' + money.toLocaleString('pt-BR');
  document.querySelector('#ammo').textContent = currentWeapon === 'knife' ? 'CORPO A CORPO' : `${ammo} / ${reserve}`;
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

function leaveMatch() {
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
  socket = new WebSocket(`${protocol}://${location.host}`);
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
    if (msg.type === 'state') {
      loadMap(msg.map);
      const alive = new Set(msg.players.map((player) => player.id));
      gameMode = msg.mode || 'ffa';
      document.querySelector('#money').style.display = gameMode === 'mata-pombo' ? 'none' : '';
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
      const seconds = Math.ceil(msg.timeLeft / 1000);
      document.querySelector('#round').textContent =
        `${gameMode === 'mata-pombo' ? 'MATA-POMBO' : `ROUND ${msg.round}`} · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} · META ${msg.killLimit}${gameMode === 'tdm' ? ' (EQUIPE)' : ''}`;
      renderScoreboard();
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
      updateEconomyHud();
      updateShop();
    }
    if (msg.type === 'respawn') {
      camera.position.set(msg.x, 1.7, msg.z);
      yaw = Math.atan2(msg.x, msg.z); // renasce olhando para o centro
      pitch = 0;
      recoilPitch = 0;
      applyLook();
      velocityY = 0;
      onGround = true;
      dead = false;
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
      const gun = weaponInfo[msg.weapon]?.name || msg.weapon;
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
      drawRemoteShot(msg);
    }
    if (msg.type === 'purchase') showShopMessage(msg.message, msg.ok);
    if (msg.type === 'hitConfirm') {
      showHitmarker(!!msg.killed);
      if (msg.headshot) showHeadshot();
    }
    if (msg.type === 'feed') addFeed(msg);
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
});
document.addEventListener('keyup', (event) => {
  keys[event.code] = false;
  if (event.code === 'Tab' && !roundOver) setScoreboard(false);
});

function reload() {
  const capacity = weaponInfo[currentWeapon]?.magazine || 0;
  if (dead || roundOver || reloading || ammo >= capacity || reserve <= 0) return;
  send({ type: 'reload' }); // o servidor responde com a duração
}

function releaseInput() {
  triggerHeld = false;
  aimHeld = false;
  for (const code of Object.keys(keys)) keys[code] = false;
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
  if (reloading || now - lastShot < info.fireDelay) return;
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

  const climb = info.recoil * (1 - aim * .4);
  pitch += climb;
  recoilPitch += climb * .7;
  yaw += (Math.random() - .5) * climb * .5;
  applyLook();
  kick = 1;
  bloom = Math.min(.05, bloom + info.spread * .45);
  flashUntil = now + 45;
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
      name(weaponInfo[gun]?.name || gun, 'gun'),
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

  // Recarga: a arma abaixa e gira, depois volta
  const progress = reloading ? Math.min(1, (performance.now() - reloading.start) / reloading.duration) : 0;
  if (reloading) {
    const lowered = Math.max(0, Math.min(1, progress * 5, (1 - progress) * 5));
    const shake = Math.sin(progress * Math.PI * 6) * .012 * lowered;
    model.position.y -= .07 * lowered - shake;
    model.rotation.x -= .35 * lowered;
    model.rotation.z = .6 * lowered;
    if (progress >= 1) reloading = null;
  }
  document.querySelector('#reload').classList.toggle('show', !!reloading);
  document.querySelector('#reload-fill').style.width = `${progress * 100}%`;
  weapon.visible = !dead;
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
  const { width, depth, height } = solid.geometry.parameters;
  const dx = position.x - solid.position.x;
  const dz = position.z - solid.position.z;
  const x = width / 2 + RADIUS - Math.abs(dx);
  const z = depth / 2 + RADIUS - Math.abs(dz);
  return x > 0 && z > 0 ? { x, z, dx, dz, top: solid.position.y + height / 2 } : null;
}

// Empurra o jogador para fora de paredes e blocos mais altos que os pés
function collide(position) {
  for (const solid of solids) {
    const o = overlap(solid, position);
    if (!o || position.y - EYE >= o.top - STEP) continue;
    if (o.x < o.z) position.x += Math.sign(o.dx || 1) * o.x;
    else position.z += Math.sign(o.dz || 1) * o.z;
  }
}

// Altura do chão ou do topo de bloco sob os pés
function groundAt(position, feet) {
  let ground = 0;
  for (const solid of solids) {
    const o = overlap(solid, position);
    if (o && o.top <= feet + STEP) ground = Math.max(ground, o.top);
  }
  return ground;
}

function update(dt) {
  if (!joined || shopOpen || settingsOpen || dead || roundOver) return;
  const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const move = new THREE.Vector3();
  if (keys.KeyW) move.add(forward);
  if (keys.KeyS) move.sub(forward);
  if (keys.KeyD) move.add(right);
  if (keys.KeyA) move.sub(right);
  moving = move.lengthSq() > 0;
  if (moving) move.normalize().multiplyScalar(((gameMode === 'mata-pombo' ? 7.2 : 6) - aim * (gameMode === 'mata-pombo' ? 1.2 : 2.8)) * dt);
  camera.position.add(move);
  camera.position.x = THREE.MathUtils.clamp(camera.position.x, -21, 21);
  camera.position.z = THREE.MathUtils.clamp(camera.position.z, -21, 21);
  collide(camera.position);
  const feet = camera.position.y - EYE;
  const ground = groundAt(camera.position, feet);
  velocityY -= (gameMode === 'mata-pombo' ? 5.2 : 14) * dt;
  camera.position.y += velocityY * dt;
  onGround = camera.position.y - EYE <= ground;
  if (onGround) {
    camera.position.y = ground + EYE;
    velocityY = 0;
  }
  weapon.position.y = Math.sin(clock.elapsedTime * 10) * (moving ? .012 * (1 - aim * .85) : 0);
  if (triggerHeld && weaponInfo[currentWeapon].auto && canAct()) shoot();
  send({ type: 'move', x: camera.position.x, y: camera.position.y - EYE, z: camera.position.z, yaw });
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), .05);
  update(dt);
  updateWeapon(dt);
  effects.update(dt);
  updateDamageMarks();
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
 + money.toLocaleString('pt-BR');
  document.querySelector('#shop-balance').textContent = '$' + money.toLocaleString('pt-BR');
  document.querySelector('#ammo').textContent = currentWeapon === 'knife' ? 'CORPO A CORPO' : `${ammo} / ${reserve}`;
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

function leaveMatch() {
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
  socket = new WebSocket(`${protocol}://${location.host}`);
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
      const seconds = Math.ceil(msg.timeLeft / 1000);
      document.querySelector('#round').textContent =
        `${gameMode === 'mata-pombo' ? 'MATA-POMBO' : `ROUND ${msg.round}`} · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} · META ${msg.killLimit}${gameMode === 'tdm' ? ' (EQUIPE)' : ''}`;
      renderScoreboard();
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
      updateEconomyHud();
      updateShop();
    }
    if (msg.type === 'respawn') {
      camera.position.set(msg.x, 1.7, msg.z);
      yaw = Math.atan2(msg.x, msg.z); // renasce olhando para o centro
      pitch = 0;
      recoilPitch = 0;
      applyLook();
      velocityY = 0;
      onGround = true;
      dead = false;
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
      const gun = weaponInfo[msg.weapon]?.name || msg.weapon;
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
      drawRemoteShot(msg);
    }
    if (msg.type === 'purchase') showShopMessage(msg.message, msg.ok);
    if (msg.type === 'hitConfirm') {
      showHitmarker(!!msg.killed);
      if (msg.headshot) showHeadshot();
    }
    if (msg.type === 'feed') addFeed(msg);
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
});
document.addEventListener('keyup', (event) => {
  keys[event.code] = false;
  if (event.code === 'Tab' && !roundOver) setScoreboard(false);
});

function reload() {
  const capacity = weaponInfo[currentWeapon]?.magazine || 0;
  if (dead || roundOver || reloading || ammo >= capacity || reserve <= 0) return;
  send({ type: 'reload' }); // o servidor responde com a duração
}

function releaseInput() {
  triggerHeld = false;
  aimHeld = false;
  for (const code of Object.keys(keys)) keys[code] = false;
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
  if (reloading || now - lastShot < info.fireDelay) return;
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

  const climb = info.recoil * (1 - aim * .4);
  pitch += climb;
  recoilPitch += climb * .7;
  yaw += (Math.random() - .5) * climb * .5;
  applyLook();
  kick = 1;
  bloom = Math.min(.05, bloom + info.spread * .45);
  flashUntil = now + 45;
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
      name(weaponInfo[gun]?.name || gun, 'gun'),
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

  // Recarga: a arma abaixa e gira, depois volta
  const progress = reloading ? Math.min(1, (performance.now() - reloading.start) / reloading.duration) : 0;
  if (reloading) {
    const lowered = Math.max(0, Math.min(1, progress * 5, (1 - progress) * 5));
    const shake = Math.sin(progress * Math.PI * 6) * .012 * lowered;
    model.position.y -= .07 * lowered - shake;
    model.rotation.x -= .35 * lowered;
    model.rotation.z = .6 * lowered;
    if (progress >= 1) reloading = null;
  }
  document.querySelector('#reload').classList.toggle('show', !!reloading);
  document.querySelector('#reload-fill').style.width = `${progress * 100}%`;
  weapon.visible = !dead;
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
  const { width, depth, height } = solid.geometry.parameters;
  const dx = position.x - solid.position.x;
  const dz = position.z - solid.position.z;
  const x = width / 2 + RADIUS - Math.abs(dx);
  const z = depth / 2 + RADIUS - Math.abs(dz);
  return x > 0 && z > 0 ? { x, z, dx, dz, top: solid.position.y + height / 2 } : null;
}

// Empurra o jogador para fora de paredes e blocos mais altos que os pés
function collide(position) {
  for (const solid of solids) {
    const o = overlap(solid, position);
    if (!o || position.y - EYE >= o.top - STEP) continue;
    if (o.x < o.z) position.x += Math.sign(o.dx || 1) * o.x;
    else position.z += Math.sign(o.dz || 1) * o.z;
  }
}

// Altura do chão ou do topo de bloco sob os pés
function groundAt(position, feet) {
  let ground = 0;
  for (const solid of solids) {
    const o = overlap(solid, position);
    if (o && o.top <= feet + STEP) ground = Math.max(ground, o.top);
  }
  return ground;
}

function update(dt) {
  if (!joined || shopOpen || settingsOpen || dead || roundOver) return;
  const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const move = new THREE.Vector3();
  if (keys.KeyW) move.add(forward);
  if (keys.KeyS) move.sub(forward);
  if (keys.KeyD) move.add(right);
  if (keys.KeyA) move.sub(right);
  moving = move.lengthSq() > 0;
  if (moving) move.normalize().multiplyScalar(((gameMode === 'mata-pombo' ? 7.2 : 6) - aim * (gameMode === 'mata-pombo' ? 1.2 : 2.8)) * dt);
  camera.position.add(move);
  camera.position.x = THREE.MathUtils.clamp(camera.position.x, -21, 21);
  camera.position.z = THREE.MathUtils.clamp(camera.position.z, -21, 21);
  collide(camera.position);
  const feet = camera.position.y - EYE;
  const ground = groundAt(camera.position, feet);
  velocityY -= (gameMode === 'mata-pombo' ? 5.2 : 14) * dt;
  camera.position.y += velocityY * dt;
  onGround = camera.position.y - EYE <= ground;
  if (onGround) {
    camera.position.y = ground + EYE;
    velocityY = 0;
  }
  weapon.position.y = Math.sin(clock.elapsedTime * 10) * (moving ? .012 * (1 - aim * .85) : 0);
  if (triggerHeld && weaponInfo[currentWeapon].auto && canAct()) shoot();
  send({ type: 'move', x: camera.position.x, y: camera.position.y - EYE, z: camera.position.z, yaw });
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), .05);
  update(dt);
  updateWeapon(dt);
  effects.update(dt);
  updateDamageMarks();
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
 + money.toLocaleString('pt-BR');
  document.querySelector('#shop-balance').textContent = '$' + money.toLocaleString('pt-BR');
  document.querySelector('#ammo').textContent = currentWeapon === 'knife' ? 'CORPO A CORPO' : `${ammo} / ${reserve}`;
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

function leaveMatch() {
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
  socket = new WebSocket(`${protocol}://${location.host}`);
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
    if (msg.type === 'state') {
      loadMap(msg.map);
      const alive = new Set(msg.players.map((player) => player.id));
      gameMode = msg.mode || 'ffa';
      document.querySelector('#money').style.display = gameMode === 'mata-pombo' ? 'none' : '';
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
      const seconds = Math.ceil(msg.timeLeft / 1000);
      document.querySelector('#round').textContent =
        `${gameMode === 'mata-pombo' ? 'MATA-POMBO' : `ROUND ${msg.round}`} · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} · META ${msg.killLimit}${gameMode === 'tdm' ? ' (EQUIPE)' : ''}`;
      renderScoreboard();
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
      updateEconomyHud();
      updateShop();
    }
    if (msg.type === 'respawn') {
      camera.position.set(msg.x, 1.7, msg.z);
      yaw = Math.atan2(msg.x, msg.z); // renasce olhando para o centro
      pitch = 0;
      recoilPitch = 0;
      applyLook();
      velocityY = 0;
      onGround = true;
      dead = false;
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
      const gun = weaponInfo[msg.weapon]?.name || msg.weapon;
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
      drawRemoteShot(msg);
    }
    if (msg.type === 'purchase') showShopMessage(msg.message, msg.ok);
    if (msg.type === 'hitConfirm') {
      showHitmarker(!!msg.killed);
      if (msg.headshot) showHeadshot();
    }
    if (msg.type === 'feed') addFeed(msg);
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
});
document.addEventListener('keyup', (event) => {
  keys[event.code] = false;
  if (event.code === 'Tab' && !roundOver) setScoreboard(false);
});

function reload() {
  const capacity = weaponInfo[currentWeapon]?.magazine || 0;
  if (dead || roundOver || reloading || ammo >= capacity || reserve <= 0) return;
  send({ type: 'reload' }); // o servidor responde com a duração
}

function releaseInput() {
  triggerHeld = false;
  aimHeld = false;
  for (const code of Object.keys(keys)) keys[code] = false;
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
  if (reloading || now - lastShot < info.fireDelay) return;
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

  const climb = info.recoil * (1 - aim * .4);
  pitch += climb;
  recoilPitch += climb * .7;
  yaw += (Math.random() - .5) * climb * .5;
  applyLook();
  kick = 1;
  bloom = Math.min(.05, bloom + info.spread * .45);
  flashUntil = now + 45;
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
      name(weaponInfo[gun]?.name || gun, 'gun'),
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

  // Recarga: a arma abaixa e gira, depois volta
  const progress = reloading ? Math.min(1, (performance.now() - reloading.start) / reloading.duration) : 0;
  if (reloading) {
    const lowered = Math.max(0, Math.min(1, progress * 5, (1 - progress) * 5));
    const shake = Math.sin(progress * Math.PI * 6) * .012 * lowered;
    model.position.y -= .07 * lowered - shake;
    model.rotation.x -= .35 * lowered;
    model.rotation.z = .6 * lowered;
    if (progress >= 1) reloading = null;
  }
  document.querySelector('#reload').classList.toggle('show', !!reloading);
  document.querySelector('#reload-fill').style.width = `${progress * 100}%`;
  weapon.visible = !dead;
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
  const { width, depth, height } = solid.geometry.parameters;
  const dx = position.x - solid.position.x;
  const dz = position.z - solid.position.z;
  const x = width / 2 + RADIUS - Math.abs(dx);
  const z = depth / 2 + RADIUS - Math.abs(dz);
  return x > 0 && z > 0 ? { x, z, dx, dz, top: solid.position.y + height / 2 } : null;
}

// Empurra o jogador para fora de paredes e blocos mais altos que os pés
function collide(position) {
  for (const solid of solids) {
    const o = overlap(solid, position);
    if (!o || position.y - EYE >= o.top - STEP) continue;
    if (o.x < o.z) position.x += Math.sign(o.dx || 1) * o.x;
    else position.z += Math.sign(o.dz || 1) * o.z;
  }
}

// Altura do chão ou do topo de bloco sob os pés
function groundAt(position, feet) {
  let ground = 0;
  for (const solid of solids) {
    const o = overlap(solid, position);
    if (o && o.top <= feet + STEP) ground = Math.max(ground, o.top);
  }
  return ground;
}

function update(dt) {
  if (!joined || shopOpen || settingsOpen || dead || roundOver) return;
  const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const move = new THREE.Vector3();
  if (keys.KeyW) move.add(forward);
  if (keys.KeyS) move.sub(forward);
  if (keys.KeyD) move.add(right);
  if (keys.KeyA) move.sub(right);
  moving = move.lengthSq() > 0;
  if (moving) move.normalize().multiplyScalar(((gameMode === 'mata-pombo' ? 7.2 : 6) - aim * (gameMode === 'mata-pombo' ? 1.2 : 2.8)) * dt);
  camera.position.add(move);
  camera.position.x = THREE.MathUtils.clamp(camera.position.x, -21, 21);
  camera.position.z = THREE.MathUtils.clamp(camera.position.z, -21, 21);
  collide(camera.position);
  const feet = camera.position.y - EYE;
  const ground = groundAt(camera.position, feet);
  velocityY -= (gameMode === 'mata-pombo' ? 5.2 : 14) * dt;
  camera.position.y += velocityY * dt;
  onGround = camera.position.y - EYE <= ground;
  if (onGround) {
    camera.position.y = ground + EYE;
    velocityY = 0;
  }
  weapon.position.y = Math.sin(clock.elapsedTime * 10) * (moving ? .012 * (1 - aim * .85) : 0);
  if (triggerHeld && weaponInfo[currentWeapon].auto && canAct()) shoot();
  send({ type: 'move', x: camera.position.x, y: camera.position.y - EYE, z: camera.position.z, yaw });
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), .05);
  update(dt);
  updateWeapon(dt);
  effects.update(dt);
  updateDamageMarks();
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
 + money.toLocaleString('pt-BR');
  document.querySelector('#shop-balance').textContent = '$' + money.toLocaleString('pt-BR');
  document.querySelector('#ammo').textContent = currentWeapon === 'knife' ? 'CORPO A CORPO' : `${ammo} / ${reserve}`;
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

function leaveMatch() {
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
  socket = new WebSocket(`${protocol}://${location.host}`);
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
      const seconds = Math.ceil(msg.timeLeft / 1000);
      document.querySelector('#round').textContent =
        `${gameMode === 'mata-pombo' ? 'MATA-POMBO' : `ROUND ${msg.round}`} · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} · META ${msg.killLimit}${gameMode === 'tdm' ? ' (EQUIPE)' : ''}`;
      renderScoreboard();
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
      updateEconomyHud();
      updateShop();
    }
    if (msg.type === 'respawn') {
      camera.position.set(msg.x, 1.7, msg.z);
      yaw = Math.atan2(msg.x, msg.z); // renasce olhando para o centro
      pitch = 0;
      recoilPitch = 0;
      applyLook();
      velocityY = 0;
      onGround = true;
      dead = false;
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
      const gun = weaponInfo[msg.weapon]?.name || msg.weapon;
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
      drawRemoteShot(msg);
    }
    if (msg.type === 'purchase') showShopMessage(msg.message, msg.ok);
    if (msg.type === 'hitConfirm') {
      showHitmarker(!!msg.killed);
      if (msg.headshot) showHeadshot();
    }
    if (msg.type === 'feed') addFeed(msg);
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
});
document.addEventListener('keyup', (event) => {
  keys[event.code] = false;
  if (event.code === 'Tab' && !roundOver) setScoreboard(false);
});

function reload() {
  const capacity = weaponInfo[currentWeapon]?.magazine || 0;
  if (dead || roundOver || reloading || ammo >= capacity || reserve <= 0) return;
  send({ type: 'reload' }); // o servidor responde com a duração
}

function releaseInput() {
  triggerHeld = false;
  aimHeld = false;
  for (const code of Object.keys(keys)) keys[code] = false;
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
  if (reloading || now - lastShot < info.fireDelay) return;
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

  const climb = info.recoil * (1 - aim * .4);
  pitch += climb;
  recoilPitch += climb * .7;
  yaw += (Math.random() - .5) * climb * .5;
  applyLook();
  kick = 1;
  bloom = Math.min(.05, bloom + info.spread * .45);
  flashUntil = now + 45;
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
      name(weaponInfo[gun]?.name || gun, 'gun'),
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

  // Recarga: a arma abaixa e gira, depois volta
  const progress = reloading ? Math.min(1, (performance.now() - reloading.start) / reloading.duration) : 0;
  if (reloading) {
    const lowered = Math.max(0, Math.min(1, progress * 5, (1 - progress) * 5));
    const shake = Math.sin(progress * Math.PI * 6) * .012 * lowered;
    model.position.y -= .07 * lowered - shake;
    model.rotation.x -= .35 * lowered;
    model.rotation.z = .6 * lowered;
    if (progress >= 1) reloading = null;
  }
  document.querySelector('#reload').classList.toggle('show', !!reloading);
  document.querySelector('#reload-fill').style.width = `${progress * 100}%`;
  weapon.visible = !dead;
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
  const { width, depth, height } = solid.geometry.parameters;
  const dx = position.x - solid.position.x;
  const dz = position.z - solid.position.z;
  const x = width / 2 + RADIUS - Math.abs(dx);
  const z = depth / 2 + RADIUS - Math.abs(dz);
  return x > 0 && z > 0 ? { x, z, dx, dz, top: solid.position.y + height / 2 } : null;
}

// Empurra o jogador para fora de paredes e blocos mais altos que os pés
function collide(position) {
  for (const solid of solids) {
    const o = overlap(solid, position);
    if (!o || position.y - EYE >= o.top - STEP) continue;
    if (o.x < o.z) position.x += Math.sign(o.dx || 1) * o.x;
    else position.z += Math.sign(o.dz || 1) * o.z;
  }
}

// Altura do chão ou do topo de bloco sob os pés
function groundAt(position, feet) {
  let ground = 0;
  for (const solid of solids) {
    const o = overlap(solid, position);
    if (o && o.top <= feet + STEP) ground = Math.max(ground, o.top);
  }
  return ground;
}

function update(dt) {
  if (!joined || shopOpen || settingsOpen || dead || roundOver) return;
  const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const move = new THREE.Vector3();
  if (keys.KeyW) move.add(forward);
  if (keys.KeyS) move.sub(forward);
  if (keys.KeyD) move.add(right);
  if (keys.KeyA) move.sub(right);
  moving = move.lengthSq() > 0;
  if (moving) move.normalize().multiplyScalar(((gameMode === 'mata-pombo' ? 7.2 : 6) - aim * (gameMode === 'mata-pombo' ? 1.2 : 2.8)) * dt);
  camera.position.add(move);
  camera.position.x = THREE.MathUtils.clamp(camera.position.x, -21, 21);
  camera.position.z = THREE.MathUtils.clamp(camera.position.z, -21, 21);
  collide(camera.position);
  const feet = camera.position.y - EYE;
  const ground = groundAt(camera.position, feet);
  velocityY -= (gameMode === 'mata-pombo' ? 5.2 : 14) * dt;
  camera.position.y += velocityY * dt;
  onGround = camera.position.y - EYE <= ground;
  if (onGround) {
    camera.position.y = ground + EYE;
    velocityY = 0;
  }
  weapon.position.y = Math.sin(clock.elapsedTime * 10) * (moving ? .012 * (1 - aim * .85) : 0);
  if (triggerHeld && weaponInfo[currentWeapon].auto && canAct()) shoot();
  send({ type: 'move', x: camera.position.x, y: camera.position.y - EYE, z: camera.position.z, yaw });
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), .05);
  update(dt);
  updateWeapon(dt);
  effects.update(dt);
  updateDamageMarks();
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
 + money.toLocaleString('pt-BR');
  document.querySelector('#shop-balance').textContent = '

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

function leaveMatch() {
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
  socket = new WebSocket(`${protocol}://${location.host}`);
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
    if (msg.type === 'state') {
      loadMap(msg.map);
      const alive = new Set(msg.players.map((player) => player.id));
      gameMode = msg.mode || 'ffa';
      document.querySelector('#money').style.display = gameMode === 'mata-pombo' ? 'none' : '';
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
      const seconds = Math.ceil(msg.timeLeft / 1000);
      document.querySelector('#round').textContent =
        `${gameMode === 'mata-pombo' ? 'MATA-POMBO' : `ROUND ${msg.round}`} · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} · META ${msg.killLimit}${gameMode === 'tdm' ? ' (EQUIPE)' : ''}`;
      renderScoreboard();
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
      updateEconomyHud();
      updateShop();
    }
    if (msg.type === 'respawn') {
      camera.position.set(msg.x, 1.7, msg.z);
      yaw = Math.atan2(msg.x, msg.z); // renasce olhando para o centro
      pitch = 0;
      recoilPitch = 0;
      applyLook();
      velocityY = 0;
      onGround = true;
      dead = false;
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
      const gun = weaponInfo[msg.weapon]?.name || msg.weapon;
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
      drawRemoteShot(msg);
    }
    if (msg.type === 'purchase') showShopMessage(msg.message, msg.ok);
    if (msg.type === 'hitConfirm') {
      showHitmarker(!!msg.killed);
      if (msg.headshot) showHeadshot();
    }
    if (msg.type === 'feed') addFeed(msg);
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
});
document.addEventListener('keyup', (event) => {
  keys[event.code] = false;
  if (event.code === 'Tab' && !roundOver) setScoreboard(false);
});

function reload() {
  const capacity = weaponInfo[currentWeapon]?.magazine || 0;
  if (dead || roundOver || reloading || ammo >= capacity || reserve <= 0) return;
  send({ type: 'reload' }); // o servidor responde com a duração
}

function releaseInput() {
  triggerHeld = false;
  aimHeld = false;
  for (const code of Object.keys(keys)) keys[code] = false;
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
  if (reloading || now - lastShot < info.fireDelay) return;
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

  const climb = info.recoil * (1 - aim * .4);
  pitch += climb;
  recoilPitch += climb * .7;
  yaw += (Math.random() - .5) * climb * .5;
  applyLook();
  kick = 1;
  bloom = Math.min(.05, bloom + info.spread * .45);
  flashUntil = now + 45;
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
      name(weaponInfo[gun]?.name || gun, 'gun'),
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

  // Recarga: a arma abaixa e gira, depois volta
  const progress = reloading ? Math.min(1, (performance.now() - reloading.start) / reloading.duration) : 0;
  if (reloading) {
    const lowered = Math.max(0, Math.min(1, progress * 5, (1 - progress) * 5));
    const shake = Math.sin(progress * Math.PI * 6) * .012 * lowered;
    model.position.y -= .07 * lowered - shake;
    model.rotation.x -= .35 * lowered;
    model.rotation.z = .6 * lowered;
    if (progress >= 1) reloading = null;
  }
  document.querySelector('#reload').classList.toggle('show', !!reloading);
  document.querySelector('#reload-fill').style.width = `${progress * 100}%`;
  weapon.visible = !dead;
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
  const { width, depth, height } = solid.geometry.parameters;
  const dx = position.x - solid.position.x;
  const dz = position.z - solid.position.z;
  const x = width / 2 + RADIUS - Math.abs(dx);
  const z = depth / 2 + RADIUS - Math.abs(dz);
  return x > 0 && z > 0 ? { x, z, dx, dz, top: solid.position.y + height / 2 } : null;
}

// Empurra o jogador para fora de paredes e blocos mais altos que os pés
function collide(position) {
  for (const solid of solids) {
    const o = overlap(solid, position);
    if (!o || position.y - EYE >= o.top - STEP) continue;
    if (o.x < o.z) position.x += Math.sign(o.dx || 1) * o.x;
    else position.z += Math.sign(o.dz || 1) * o.z;
  }
}

// Altura do chão ou do topo de bloco sob os pés
function groundAt(position, feet) {
  let ground = 0;
  for (const solid of solids) {
    const o = overlap(solid, position);
    if (o && o.top <= feet + STEP) ground = Math.max(ground, o.top);
  }
  return ground;
}

function update(dt) {
  if (!joined || shopOpen || settingsOpen || dead || roundOver) return;
  const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const move = new THREE.Vector3();
  if (keys.KeyW) move.add(forward);
  if (keys.KeyS) move.sub(forward);
  if (keys.KeyD) move.add(right);
  if (keys.KeyA) move.sub(right);
  moving = move.lengthSq() > 0;
  if (moving) move.normalize().multiplyScalar(((gameMode === 'mata-pombo' ? 7.2 : 6) - aim * (gameMode === 'mata-pombo' ? 1.2 : 2.8)) * dt);
  camera.position.add(move);
  camera.position.x = THREE.MathUtils.clamp(camera.position.x, -21, 21);
  camera.position.z = THREE.MathUtils.clamp(camera.position.z, -21, 21);
  collide(camera.position);
  const feet = camera.position.y - EYE;
  const ground = groundAt(camera.position, feet);
  velocityY -= (gameMode === 'mata-pombo' ? 5.2 : 14) * dt;
  camera.position.y += velocityY * dt;
  onGround = camera.position.y - EYE <= ground;
  if (onGround) {
    camera.position.y = ground + EYE;
    velocityY = 0;
  }
  weapon.position.y = Math.sin(clock.elapsedTime * 10) * (moving ? .012 * (1 - aim * .85) : 0);
  if (triggerHeld && weaponInfo[currentWeapon].auto && canAct()) shoot();
  send({ type: 'move', x: camera.position.x, y: camera.position.y - EYE, z: camera.position.z, yaw });
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), .05);
  update(dt);
  updateWeapon(dt);
  effects.update(dt);
  updateDamageMarks();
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
 + money.toLocaleString('pt-BR');
  document.querySelector('#shop-balance').textContent = '$' + money.toLocaleString('pt-BR');
  document.querySelector('#ammo').textContent = currentWeapon === 'knife' ? 'CORPO A CORPO' : `${ammo} / ${reserve}`;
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

function leaveMatch() {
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
  socket = new WebSocket(`${protocol}://${location.host}`);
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
      const seconds = Math.ceil(msg.timeLeft / 1000);
      document.querySelector('#round').textContent =
        `${gameMode === 'mata-pombo' ? 'MATA-POMBO' : `ROUND ${msg.round}`} · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} · META ${msg.killLimit}${gameMode === 'tdm' ? ' (EQUIPE)' : ''}`;
      renderScoreboard();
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
      updateEconomyHud();
      updateShop();
    }
    if (msg.type === 'respawn') {
      camera.position.set(msg.x, 1.7, msg.z);
      yaw = Math.atan2(msg.x, msg.z); // renasce olhando para o centro
      pitch = 0;
      recoilPitch = 0;
      applyLook();
      velocityY = 0;
      onGround = true;
      dead = false;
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
      const gun = weaponInfo[msg.weapon]?.name || msg.weapon;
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
      drawRemoteShot(msg);
    }
    if (msg.type === 'purchase') showShopMessage(msg.message, msg.ok);
    if (msg.type === 'hitConfirm') {
      showHitmarker(!!msg.killed);
      if (msg.headshot) showHeadshot();
    }
    if (msg.type === 'feed') addFeed(msg);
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
});
document.addEventListener('keyup', (event) => {
  keys[event.code] = false;
  if (event.code === 'Tab' && !roundOver) setScoreboard(false);
});

function reload() {
  const capacity = weaponInfo[currentWeapon]?.magazine || 0;
  if (dead || roundOver || reloading || ammo >= capacity || reserve <= 0) return;
  send({ type: 'reload' }); // o servidor responde com a duração
}

function releaseInput() {
  triggerHeld = false;
  aimHeld = false;
  for (const code of Object.keys(keys)) keys[code] = false;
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
  if (reloading || now - lastShot < info.fireDelay) return;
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

  const climb = info.recoil * (1 - aim * .4);
  pitch += climb;
  recoilPitch += climb * .7;
  yaw += (Math.random() - .5) * climb * .5;
  applyLook();
  kick = 1;
  bloom = Math.min(.05, bloom + info.spread * .45);
  flashUntil = now + 45;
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
      name(weaponInfo[gun]?.name || gun, 'gun'),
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

  // Recarga: a arma abaixa e gira, depois volta
  const progress = reloading ? Math.min(1, (performance.now() - reloading.start) / reloading.duration) : 0;
  if (reloading) {
    const lowered = Math.max(0, Math.min(1, progress * 5, (1 - progress) * 5));
    const shake = Math.sin(progress * Math.PI * 6) * .012 * lowered;
    model.position.y -= .07 * lowered - shake;
    model.rotation.x -= .35 * lowered;
    model.rotation.z = .6 * lowered;
    if (progress >= 1) reloading = null;
  }
  document.querySelector('#reload').classList.toggle('show', !!reloading);
  document.querySelector('#reload-fill').style.width = `${progress * 100}%`;
  weapon.visible = !dead;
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
  const { width, depth, height } = solid.geometry.parameters;
  const dx = position.x - solid.position.x;
  const dz = position.z - solid.position.z;
  const x = width / 2 + RADIUS - Math.abs(dx);
  const z = depth / 2 + RADIUS - Math.abs(dz);
  return x > 0 && z > 0 ? { x, z, dx, dz, top: solid.position.y + height / 2 } : null;
}

// Empurra o jogador para fora de paredes e blocos mais altos que os pés
function collide(position) {
  for (const solid of solids) {
    const o = overlap(solid, position);
    if (!o || position.y - EYE >= o.top - STEP) continue;
    if (o.x < o.z) position.x += Math.sign(o.dx || 1) * o.x;
    else position.z += Math.sign(o.dz || 1) * o.z;
  }
}

// Altura do chão ou do topo de bloco sob os pés
function groundAt(position, feet) {
  let ground = 0;
  for (const solid of solids) {
    const o = overlap(solid, position);
    if (o && o.top <= feet + STEP) ground = Math.max(ground, o.top);
  }
  return ground;
}

function update(dt) {
  if (!joined || shopOpen || settingsOpen || dead || roundOver) return;
  const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const move = new THREE.Vector3();
  if (keys.KeyW) move.add(forward);
  if (keys.KeyS) move.sub(forward);
  if (keys.KeyD) move.add(right);
  if (keys.KeyA) move.sub(right);
  moving = move.lengthSq() > 0;
  if (moving) move.normalize().multiplyScalar(((gameMode === 'mata-pombo' ? 7.2 : 6) - aim * (gameMode === 'mata-pombo' ? 1.2 : 2.8)) * dt);
  camera.position.add(move);
  camera.position.x = THREE.MathUtils.clamp(camera.position.x, -21, 21);
  camera.position.z = THREE.MathUtils.clamp(camera.position.z, -21, 21);
  collide(camera.position);
  const feet = camera.position.y - EYE;
  const ground = groundAt(camera.position, feet);
  velocityY -= (gameMode === 'mata-pombo' ? 5.2 : 14) * dt;
  camera.position.y += velocityY * dt;
  onGround = camera.position.y - EYE <= ground;
  if (onGround) {
    camera.position.y = ground + EYE;
    velocityY = 0;
  }
  weapon.position.y = Math.sin(clock.elapsedTime * 10) * (moving ? .012 * (1 - aim * .85) : 0);
  if (triggerHeld && weaponInfo[currentWeapon].auto && canAct()) shoot();
  send({ type: 'move', x: camera.position.x, y: camera.position.y - EYE, z: camera.position.z, yaw });
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), .05);
  update(dt);
  updateWeapon(dt);
  effects.update(dt);
  updateDamageMarks();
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
 + money.toLocaleString('pt-BR');
  document.querySelector('#shop-balance').textContent = '$' + money.toLocaleString('pt-BR');
  document.querySelector('#ammo').textContent = currentWeapon === 'knife' ? 'CORPO A CORPO' : `${ammo} / ${reserve}`;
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

function leaveMatch() {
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
  socket = new WebSocket(`${protocol}://${location.host}`);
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
    if (msg.type === 'state') {
      loadMap(msg.map);
      const alive = new Set(msg.players.map((player) => player.id));
      gameMode = msg.mode || 'ffa';
      document.querySelector('#money').style.display = gameMode === 'mata-pombo' ? 'none' : '';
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
      const seconds = Math.ceil(msg.timeLeft / 1000);
      document.querySelector('#round').textContent =
        `${gameMode === 'mata-pombo' ? 'MATA-POMBO' : `ROUND ${msg.round}`} · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} · META ${msg.killLimit}${gameMode === 'tdm' ? ' (EQUIPE)' : ''}`;
      renderScoreboard();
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
      updateEconomyHud();
      updateShop();
    }
    if (msg.type === 'respawn') {
      camera.position.set(msg.x, 1.7, msg.z);
      yaw = Math.atan2(msg.x, msg.z); // renasce olhando para o centro
      pitch = 0;
      recoilPitch = 0;
      applyLook();
      velocityY = 0;
      onGround = true;
      dead = false;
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
      const gun = weaponInfo[msg.weapon]?.name || msg.weapon;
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
      drawRemoteShot(msg);
    }
    if (msg.type === 'purchase') showShopMessage(msg.message, msg.ok);
    if (msg.type === 'hitConfirm') {
      showHitmarker(!!msg.killed);
      if (msg.headshot) showHeadshot();
    }
    if (msg.type === 'feed') addFeed(msg);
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
});
document.addEventListener('keyup', (event) => {
  keys[event.code] = false;
  if (event.code === 'Tab' && !roundOver) setScoreboard(false);
});

function reload() {
  const capacity = weaponInfo[currentWeapon]?.magazine || 0;
  if (dead || roundOver || reloading || ammo >= capacity || reserve <= 0) return;
  send({ type: 'reload' }); // o servidor responde com a duração
}

function releaseInput() {
  triggerHeld = false;
  aimHeld = false;
  for (const code of Object.keys(keys)) keys[code] = false;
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
  if (reloading || now - lastShot < info.fireDelay) return;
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

  const climb = info.recoil * (1 - aim * .4);
  pitch += climb;
  recoilPitch += climb * .7;
  yaw += (Math.random() - .5) * climb * .5;
  applyLook();
  kick = 1;
  bloom = Math.min(.05, bloom + info.spread * .45);
  flashUntil = now + 45;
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
      name(weaponInfo[gun]?.name || gun, 'gun'),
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

  // Recarga: a arma abaixa e gira, depois volta
  const progress = reloading ? Math.min(1, (performance.now() - reloading.start) / reloading.duration) : 0;
  if (reloading) {
    const lowered = Math.max(0, Math.min(1, progress * 5, (1 - progress) * 5));
    const shake = Math.sin(progress * Math.PI * 6) * .012 * lowered;
    model.position.y -= .07 * lowered - shake;
    model.rotation.x -= .35 * lowered;
    model.rotation.z = .6 * lowered;
    if (progress >= 1) reloading = null;
  }
  document.querySelector('#reload').classList.toggle('show', !!reloading);
  document.querySelector('#reload-fill').style.width = `${progress * 100}%`;
  weapon.visible = !dead;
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
  const { width, depth, height } = solid.geometry.parameters;
  const dx = position.x - solid.position.x;
  const dz = position.z - solid.position.z;
  const x = width / 2 + RADIUS - Math.abs(dx);
  const z = depth / 2 + RADIUS - Math.abs(dz);
  return x > 0 && z > 0 ? { x, z, dx, dz, top: solid.position.y + height / 2 } : null;
}

// Empurra o jogador para fora de paredes e blocos mais altos que os pés
function collide(position) {
  for (const solid of solids) {
    const o = overlap(solid, position);
    if (!o || position.y - EYE >= o.top - STEP) continue;
    if (o.x < o.z) position.x += Math.sign(o.dx || 1) * o.x;
    else position.z += Math.sign(o.dz || 1) * o.z;
  }
}

// Altura do chão ou do topo de bloco sob os pés
function groundAt(position, feet) {
  let ground = 0;
  for (const solid of solids) {
    const o = overlap(solid, position);
    if (o && o.top <= feet + STEP) ground = Math.max(ground, o.top);
  }
  return ground;
}

function update(dt) {
  if (!joined || shopOpen || settingsOpen || dead || roundOver) return;
  const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const move = new THREE.Vector3();
  if (keys.KeyW) move.add(forward);
  if (keys.KeyS) move.sub(forward);
  if (keys.KeyD) move.add(right);
  if (keys.KeyA) move.sub(right);
  moving = move.lengthSq() > 0;
  if (moving) move.normalize().multiplyScalar(((gameMode === 'mata-pombo' ? 7.2 : 6) - aim * (gameMode === 'mata-pombo' ? 1.2 : 2.8)) * dt);
  camera.position.add(move);
  camera.position.x = THREE.MathUtils.clamp(camera.position.x, -21, 21);
  camera.position.z = THREE.MathUtils.clamp(camera.position.z, -21, 21);
  collide(camera.position);
  const feet = camera.position.y - EYE;
  const ground = groundAt(camera.position, feet);
  velocityY -= (gameMode === 'mata-pombo' ? 5.2 : 14) * dt;
  camera.position.y += velocityY * dt;
  onGround = camera.position.y - EYE <= ground;
  if (onGround) {
    camera.position.y = ground + EYE;
    velocityY = 0;
  }
  weapon.position.y = Math.sin(clock.elapsedTime * 10) * (moving ? .012 * (1 - aim * .85) : 0);
  if (triggerHeld && weaponInfo[currentWeapon].auto && canAct()) shoot();
  send({ type: 'move', x: camera.position.x, y: camera.position.y - EYE, z: camera.position.z, yaw });
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), .05);
  update(dt);
  updateWeapon(dt);
  effects.update(dt);
  updateDamageMarks();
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
 + money.toLocaleString('pt-BR');
  document.querySelector('#shop-balance').textContent = '$' + money.toLocaleString('pt-BR');
  document.querySelector('#ammo').textContent = currentWeapon === 'knife' ? 'CORPO A CORPO' : `${ammo} / ${reserve}`;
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

function leaveMatch() {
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
  socket = new WebSocket(`${protocol}://${location.host}`);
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
      const seconds = Math.ceil(msg.timeLeft / 1000);
      document.querySelector('#round').textContent =
        `${gameMode === 'mata-pombo' ? 'MATA-POMBO' : `ROUND ${msg.round}`} · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} · META ${msg.killLimit}${gameMode === 'tdm' ? ' (EQUIPE)' : ''}`;
      renderScoreboard();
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
      updateEconomyHud();
      updateShop();
    }
    if (msg.type === 'respawn') {
      camera.position.set(msg.x, 1.7, msg.z);
      yaw = Math.atan2(msg.x, msg.z); // renasce olhando para o centro
      pitch = 0;
      recoilPitch = 0;
      applyLook();
      velocityY = 0;
      onGround = true;
      dead = false;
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
      const gun = weaponInfo[msg.weapon]?.name || msg.weapon;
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
      drawRemoteShot(msg);
    }
    if (msg.type === 'purchase') showShopMessage(msg.message, msg.ok);
    if (msg.type === 'hitConfirm') {
      showHitmarker(!!msg.killed);
      if (msg.headshot) showHeadshot();
    }
    if (msg.type === 'feed') addFeed(msg);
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
});
document.addEventListener('keyup', (event) => {
  keys[event.code] = false;
  if (event.code === 'Tab' && !roundOver) setScoreboard(false);
});

function reload() {
  const capacity = weaponInfo[currentWeapon]?.magazine || 0;
  if (dead || roundOver || reloading || ammo >= capacity || reserve <= 0) return;
  send({ type: 'reload' }); // o servidor responde com a duração
}

function releaseInput() {
  triggerHeld = false;
  aimHeld = false;
  for (const code of Object.keys(keys)) keys[code] = false;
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
  if (reloading || now - lastShot < info.fireDelay) return;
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

  const climb = info.recoil * (1 - aim * .4);
  pitch += climb;
  recoilPitch += climb * .7;
  yaw += (Math.random() - .5) * climb * .5;
  applyLook();
  kick = 1;
  bloom = Math.min(.05, bloom + info.spread * .45);
  flashUntil = now + 45;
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
      name(weaponInfo[gun]?.name || gun, 'gun'),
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

  // Recarga: a arma abaixa e gira, depois volta
  const progress = reloading ? Math.min(1, (performance.now() - reloading.start) / reloading.duration) : 0;
  if (reloading) {
    const lowered = Math.max(0, Math.min(1, progress * 5, (1 - progress) * 5));
    const shake = Math.sin(progress * Math.PI * 6) * .012 * lowered;
    model.position.y -= .07 * lowered - shake;
    model.rotation.x -= .35 * lowered;
    model.rotation.z = .6 * lowered;
    if (progress >= 1) reloading = null;
  }
  document.querySelector('#reload').classList.toggle('show', !!reloading);
  document.querySelector('#reload-fill').style.width = `${progress * 100}%`;
  weapon.visible = !dead;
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
  const { width, depth, height } = solid.geometry.parameters;
  const dx = position.x - solid.position.x;
  const dz = position.z - solid.position.z;
  const x = width / 2 + RADIUS - Math.abs(dx);
  const z = depth / 2 + RADIUS - Math.abs(dz);
  return x > 0 && z > 0 ? { x, z, dx, dz, top: solid.position.y + height / 2 } : null;
}

// Empurra o jogador para fora de paredes e blocos mais altos que os pés
function collide(position) {
  for (const solid of solids) {
    const o = overlap(solid, position);
    if (!o || position.y - EYE >= o.top - STEP) continue;
    if (o.x < o.z) position.x += Math.sign(o.dx || 1) * o.x;
    else position.z += Math.sign(o.dz || 1) * o.z;
  }
}

// Altura do chão ou do topo de bloco sob os pés
function groundAt(position, feet) {
  let ground = 0;
  for (const solid of solids) {
    const o = overlap(solid, position);
    if (o && o.top <= feet + STEP) ground = Math.max(ground, o.top);
  }
  return ground;
}

function update(dt) {
  if (!joined || shopOpen || settingsOpen || dead || roundOver) return;
  const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const move = new THREE.Vector3();
  if (keys.KeyW) move.add(forward);
  if (keys.KeyS) move.sub(forward);
  if (keys.KeyD) move.add(right);
  if (keys.KeyA) move.sub(right);
  moving = move.lengthSq() > 0;
  if (moving) move.normalize().multiplyScalar(((gameMode === 'mata-pombo' ? 7.2 : 6) - aim * (gameMode === 'mata-pombo' ? 1.2 : 2.8)) * dt);
  camera.position.add(move);
  camera.position.x = THREE.MathUtils.clamp(camera.position.x, -21, 21);
  camera.position.z = THREE.MathUtils.clamp(camera.position.z, -21, 21);
  collide(camera.position);
  const feet = camera.position.y - EYE;
  const ground = groundAt(camera.position, feet);
  velocityY -= (gameMode === 'mata-pombo' ? 5.2 : 14) * dt;
  camera.position.y += velocityY * dt;
  onGround = camera.position.y - EYE <= ground;
  if (onGround) {
    camera.position.y = ground + EYE;
    velocityY = 0;
  }
  weapon.position.y = Math.sin(clock.elapsedTime * 10) * (moving ? .012 * (1 - aim * .85) : 0);
  if (triggerHeld && weaponInfo[currentWeapon].auto && canAct()) shoot();
  send({ type: 'move', x: camera.position.x, y: camera.position.y - EYE, z: camera.position.z, yaw });
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), .05);
  update(dt);
  updateWeapon(dt);
  effects.update(dt);
  updateDamageMarks();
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
 + money.toLocaleString('pt-BR');
  document.querySelector('#ammo').textContent = currentWeapon === 'knife' ? 'CORPO A CORPO' : `${ammo} / ${reserve}`;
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

function leaveMatch() {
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
  socket = new WebSocket(`${protocol}://${location.host}`);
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
    if (msg.type === 'state') {
      loadMap(msg.map);
      const alive = new Set(msg.players.map((player) => player.id));
      gameMode = msg.mode || 'ffa';
      document.querySelector('#money').style.display = gameMode === 'mata-pombo' ? 'none' : '';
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
      const seconds = Math.ceil(msg.timeLeft / 1000);
      document.querySelector('#round').textContent =
        `${gameMode === 'mata-pombo' ? 'MATA-POMBO' : `ROUND ${msg.round}`} · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} · META ${msg.killLimit}${gameMode === 'tdm' ? ' (EQUIPE)' : ''}`;
      renderScoreboard();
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
      updateEconomyHud();
      updateShop();
    }
    if (msg.type === 'respawn') {
      camera.position.set(msg.x, 1.7, msg.z);
      yaw = Math.atan2(msg.x, msg.z); // renasce olhando para o centro
      pitch = 0;
      recoilPitch = 0;
      applyLook();
      velocityY = 0;
      onGround = true;
      dead = false;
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
      const gun = weaponInfo[msg.weapon]?.name || msg.weapon;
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
      drawRemoteShot(msg);
    }
    if (msg.type === 'purchase') showShopMessage(msg.message, msg.ok);
    if (msg.type === 'hitConfirm') {
      showHitmarker(!!msg.killed);
      if (msg.headshot) showHeadshot();
    }
    if (msg.type === 'feed') addFeed(msg);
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
});
document.addEventListener('keyup', (event) => {
  keys[event.code] = false;
  if (event.code === 'Tab' && !roundOver) setScoreboard(false);
});

function reload() {
  const capacity = weaponInfo[currentWeapon]?.magazine || 0;
  if (dead || roundOver || reloading || ammo >= capacity || reserve <= 0) return;
  send({ type: 'reload' }); // o servidor responde com a duração
}

function releaseInput() {
  triggerHeld = false;
  aimHeld = false;
  for (const code of Object.keys(keys)) keys[code] = false;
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
  if (reloading || now - lastShot < info.fireDelay) return;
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

  const climb = info.recoil * (1 - aim * .4);
  pitch += climb;
  recoilPitch += climb * .7;
  yaw += (Math.random() - .5) * climb * .5;
  applyLook();
  kick = 1;
  bloom = Math.min(.05, bloom + info.spread * .45);
  flashUntil = now + 45;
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
      name(weaponInfo[gun]?.name || gun, 'gun'),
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

  // Recarga: a arma abaixa e gira, depois volta
  const progress = reloading ? Math.min(1, (performance.now() - reloading.start) / reloading.duration) : 0;
  if (reloading) {
    const lowered = Math.max(0, Math.min(1, progress * 5, (1 - progress) * 5));
    const shake = Math.sin(progress * Math.PI * 6) * .012 * lowered;
    model.position.y -= .07 * lowered - shake;
    model.rotation.x -= .35 * lowered;
    model.rotation.z = .6 * lowered;
    if (progress >= 1) reloading = null;
  }
  document.querySelector('#reload').classList.toggle('show', !!reloading);
  document.querySelector('#reload-fill').style.width = `${progress * 100}%`;
  weapon.visible = !dead;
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
  const { width, depth, height } = solid.geometry.parameters;
  const dx = position.x - solid.position.x;
  const dz = position.z - solid.position.z;
  const x = width / 2 + RADIUS - Math.abs(dx);
  const z = depth / 2 + RADIUS - Math.abs(dz);
  return x > 0 && z > 0 ? { x, z, dx, dz, top: solid.position.y + height / 2 } : null;
}

// Empurra o jogador para fora de paredes e blocos mais altos que os pés
function collide(position) {
  for (const solid of solids) {
    const o = overlap(solid, position);
    if (!o || position.y - EYE >= o.top - STEP) continue;
    if (o.x < o.z) position.x += Math.sign(o.dx || 1) * o.x;
    else position.z += Math.sign(o.dz || 1) * o.z;
  }
}

// Altura do chão ou do topo de bloco sob os pés
function groundAt(position, feet) {
  let ground = 0;
  for (const solid of solids) {
    const o = overlap(solid, position);
    if (o && o.top <= feet + STEP) ground = Math.max(ground, o.top);
  }
  return ground;
}

function update(dt) {
  if (!joined || shopOpen || settingsOpen || dead || roundOver) return;
  const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const move = new THREE.Vector3();
  if (keys.KeyW) move.add(forward);
  if (keys.KeyS) move.sub(forward);
  if (keys.KeyD) move.add(right);
  if (keys.KeyA) move.sub(right);
  moving = move.lengthSq() > 0;
  if (moving) move.normalize().multiplyScalar(((gameMode === 'mata-pombo' ? 7.2 : 6) - aim * (gameMode === 'mata-pombo' ? 1.2 : 2.8)) * dt);
  camera.position.add(move);
  camera.position.x = THREE.MathUtils.clamp(camera.position.x, -21, 21);
  camera.position.z = THREE.MathUtils.clamp(camera.position.z, -21, 21);
  collide(camera.position);
  const feet = camera.position.y - EYE;
  const ground = groundAt(camera.position, feet);
  velocityY -= (gameMode === 'mata-pombo' ? 5.2 : 14) * dt;
  camera.position.y += velocityY * dt;
  onGround = camera.position.y - EYE <= ground;
  if (onGround) {
    camera.position.y = ground + EYE;
    velocityY = 0;
  }
  weapon.position.y = Math.sin(clock.elapsedTime * 10) * (moving ? .012 * (1 - aim * .85) : 0);
  if (triggerHeld && weaponInfo[currentWeapon].auto && canAct()) shoot();
  send({ type: 'move', x: camera.position.x, y: camera.position.y - EYE, z: camera.position.z, yaw });
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), .05);
  update(dt);
  updateWeapon(dt);
  effects.update(dt);
  updateDamageMarks();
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
 + money.toLocaleString('pt-BR');
  document.querySelector('#shop-balance').textContent = '$' + money.toLocaleString('pt-BR');
  document.querySelector('#ammo').textContent = currentWeapon === 'knife' ? 'CORPO A CORPO' : `${ammo} / ${reserve}`;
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

function leaveMatch() {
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
  socket = new WebSocket(`${protocol}://${location.host}`);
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
      const seconds = Math.ceil(msg.timeLeft / 1000);
      document.querySelector('#round').textContent =
        `${gameMode === 'mata-pombo' ? 'MATA-POMBO' : `ROUND ${msg.round}`} · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} · META ${msg.killLimit}${gameMode === 'tdm' ? ' (EQUIPE)' : ''}`;
      renderScoreboard();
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
      updateEconomyHud();
      updateShop();
    }
    if (msg.type === 'respawn') {
      camera.position.set(msg.x, 1.7, msg.z);
      yaw = Math.atan2(msg.x, msg.z); // renasce olhando para o centro
      pitch = 0;
      recoilPitch = 0;
      applyLook();
      velocityY = 0;
      onGround = true;
      dead = false;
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
      const gun = weaponInfo[msg.weapon]?.name || msg.weapon;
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
      drawRemoteShot(msg);
    }
    if (msg.type === 'purchase') showShopMessage(msg.message, msg.ok);
    if (msg.type === 'hitConfirm') {
      showHitmarker(!!msg.killed);
      if (msg.headshot) showHeadshot();
    }
    if (msg.type === 'feed') addFeed(msg);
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
});
document.addEventListener('keyup', (event) => {
  keys[event.code] = false;
  if (event.code === 'Tab' && !roundOver) setScoreboard(false);
});

function reload() {
  const capacity = weaponInfo[currentWeapon]?.magazine || 0;
  if (dead || roundOver || reloading || ammo >= capacity || reserve <= 0) return;
  send({ type: 'reload' }); // o servidor responde com a duração
}

function releaseInput() {
  triggerHeld = false;
  aimHeld = false;
  for (const code of Object.keys(keys)) keys[code] = false;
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
  if (reloading || now - lastShot < info.fireDelay) return;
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

  const climb = info.recoil * (1 - aim * .4);
  pitch += climb;
  recoilPitch += climb * .7;
  yaw += (Math.random() - .5) * climb * .5;
  applyLook();
  kick = 1;
  bloom = Math.min(.05, bloom + info.spread * .45);
  flashUntil = now + 45;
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
      name(weaponInfo[gun]?.name || gun, 'gun'),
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

  // Recarga: a arma abaixa e gira, depois volta
  const progress = reloading ? Math.min(1, (performance.now() - reloading.start) / reloading.duration) : 0;
  if (reloading) {
    const lowered = Math.max(0, Math.min(1, progress * 5, (1 - progress) * 5));
    const shake = Math.sin(progress * Math.PI * 6) * .012 * lowered;
    model.position.y -= .07 * lowered - shake;
    model.rotation.x -= .35 * lowered;
    model.rotation.z = .6 * lowered;
    if (progress >= 1) reloading = null;
  }
  document.querySelector('#reload').classList.toggle('show', !!reloading);
  document.querySelector('#reload-fill').style.width = `${progress * 100}%`;
  weapon.visible = !dead;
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
  const { width, depth, height } = solid.geometry.parameters;
  const dx = position.x - solid.position.x;
  const dz = position.z - solid.position.z;
  const x = width / 2 + RADIUS - Math.abs(dx);
  const z = depth / 2 + RADIUS - Math.abs(dz);
  return x > 0 && z > 0 ? { x, z, dx, dz, top: solid.position.y + height / 2 } : null;
}

// Empurra o jogador para fora de paredes e blocos mais altos que os pés
function collide(position) {
  for (const solid of solids) {
    const o = overlap(solid, position);
    if (!o || position.y - EYE >= o.top - STEP) continue;
    if (o.x < o.z) position.x += Math.sign(o.dx || 1) * o.x;
    else position.z += Math.sign(o.dz || 1) * o.z;
  }
}

// Altura do chão ou do topo de bloco sob os pés
function groundAt(position, feet) {
  let ground = 0;
  for (const solid of solids) {
    const o = overlap(solid, position);
    if (o && o.top <= feet + STEP) ground = Math.max(ground, o.top);
  }
  return ground;
}

function update(dt) {
  if (!joined || shopOpen || settingsOpen || dead || roundOver) return;
  const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const move = new THREE.Vector3();
  if (keys.KeyW) move.add(forward);
  if (keys.KeyS) move.sub(forward);
  if (keys.KeyD) move.add(right);
  if (keys.KeyA) move.sub(right);
  moving = move.lengthSq() > 0;
  if (moving) move.normalize().multiplyScalar(((gameMode === 'mata-pombo' ? 7.2 : 6) - aim * (gameMode === 'mata-pombo' ? 1.2 : 2.8)) * dt);
  camera.position.add(move);
  camera.position.x = THREE.MathUtils.clamp(camera.position.x, -21, 21);
  camera.position.z = THREE.MathUtils.clamp(camera.position.z, -21, 21);
  collide(camera.position);
  const feet = camera.position.y - EYE;
  const ground = groundAt(camera.position, feet);
  velocityY -= (gameMode === 'mata-pombo' ? 5.2 : 14) * dt;
  camera.position.y += velocityY * dt;
  onGround = camera.position.y - EYE <= ground;
  if (onGround) {
    camera.position.y = ground + EYE;
    velocityY = 0;
  }
  weapon.position.y = Math.sin(clock.elapsedTime * 10) * (moving ? .012 * (1 - aim * .85) : 0);
  if (triggerHeld && weaponInfo[currentWeapon].auto && canAct()) shoot();
  send({ type: 'move', x: camera.position.x, y: camera.position.y - EYE, z: camera.position.z, yaw });
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), .05);
  update(dt);
  updateWeapon(dt);
  effects.update(dt);
  updateDamageMarks();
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
 + money.toLocaleString('pt-BR');
  document.querySelector('#shop-balance').textContent = '$' + money.toLocaleString('pt-BR');
  document.querySelector('#ammo').textContent = currentWeapon === 'knife' ? 'CORPO A CORPO' : `${ammo} / ${reserve}`;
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

function leaveMatch() {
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
  socket = new WebSocket(`${protocol}://${location.host}`);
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
    if (msg.type === 'state') {
      loadMap(msg.map);
      const alive = new Set(msg.players.map((player) => player.id));
      gameMode = msg.mode || 'ffa';
      document.querySelector('#money').style.display = gameMode === 'mata-pombo' ? 'none' : '';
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
      const seconds = Math.ceil(msg.timeLeft / 1000);
      document.querySelector('#round').textContent =
        `${gameMode === 'mata-pombo' ? 'MATA-POMBO' : `ROUND ${msg.round}`} · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} · META ${msg.killLimit}${gameMode === 'tdm' ? ' (EQUIPE)' : ''}`;
      renderScoreboard();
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
      updateEconomyHud();
      updateShop();
    }
    if (msg.type === 'respawn') {
      camera.position.set(msg.x, 1.7, msg.z);
      yaw = Math.atan2(msg.x, msg.z); // renasce olhando para o centro
      pitch = 0;
      recoilPitch = 0;
      applyLook();
      velocityY = 0;
      onGround = true;
      dead = false;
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
      const gun = weaponInfo[msg.weapon]?.name || msg.weapon;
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
      drawRemoteShot(msg);
    }
    if (msg.type === 'purchase') showShopMessage(msg.message, msg.ok);
    if (msg.type === 'hitConfirm') {
      showHitmarker(!!msg.killed);
      if (msg.headshot) showHeadshot();
    }
    if (msg.type === 'feed') addFeed(msg);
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
});
document.addEventListener('keyup', (event) => {
  keys[event.code] = false;
  if (event.code === 'Tab' && !roundOver) setScoreboard(false);
});

function reload() {
  const capacity = weaponInfo[currentWeapon]?.magazine || 0;
  if (dead || roundOver || reloading || ammo >= capacity || reserve <= 0) return;
  send({ type: 'reload' }); // o servidor responde com a duração
}

function releaseInput() {
  triggerHeld = false;
  aimHeld = false;
  for (const code of Object.keys(keys)) keys[code] = false;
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
  if (reloading || now - lastShot < info.fireDelay) return;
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

  const climb = info.recoil * (1 - aim * .4);
  pitch += climb;
  recoilPitch += climb * .7;
  yaw += (Math.random() - .5) * climb * .5;
  applyLook();
  kick = 1;
  bloom = Math.min(.05, bloom + info.spread * .45);
  flashUntil = now + 45;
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
      name(weaponInfo[gun]?.name || gun, 'gun'),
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

  // Recarga: a arma abaixa e gira, depois volta
  const progress = reloading ? Math.min(1, (performance.now() - reloading.start) / reloading.duration) : 0;
  if (reloading) {
    const lowered = Math.max(0, Math.min(1, progress * 5, (1 - progress) * 5));
    const shake = Math.sin(progress * Math.PI * 6) * .012 * lowered;
    model.position.y -= .07 * lowered - shake;
    model.rotation.x -= .35 * lowered;
    model.rotation.z = .6 * lowered;
    if (progress >= 1) reloading = null;
  }
  document.querySelector('#reload').classList.toggle('show', !!reloading);
  document.querySelector('#reload-fill').style.width = `${progress * 100}%`;
  weapon.visible = !dead;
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
  const { width, depth, height } = solid.geometry.parameters;
  const dx = position.x - solid.position.x;
  const dz = position.z - solid.position.z;
  const x = width / 2 + RADIUS - Math.abs(dx);
  const z = depth / 2 + RADIUS - Math.abs(dz);
  return x > 0 && z > 0 ? { x, z, dx, dz, top: solid.position.y + height / 2 } : null;
}

// Empurra o jogador para fora de paredes e blocos mais altos que os pés
function collide(position) {
  for (const solid of solids) {
    const o = overlap(solid, position);
    if (!o || position.y - EYE >= o.top - STEP) continue;
    if (o.x < o.z) position.x += Math.sign(o.dx || 1) * o.x;
    else position.z += Math.sign(o.dz || 1) * o.z;
  }
}

// Altura do chão ou do topo de bloco sob os pés
function groundAt(position, feet) {
  let ground = 0;
  for (const solid of solids) {
    const o = overlap(solid, position);
    if (o && o.top <= feet + STEP) ground = Math.max(ground, o.top);
  }
  return ground;
}

function update(dt) {
  if (!joined || shopOpen || settingsOpen || dead || roundOver) return;
  const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const move = new THREE.Vector3();
  if (keys.KeyW) move.add(forward);
  if (keys.KeyS) move.sub(forward);
  if (keys.KeyD) move.add(right);
  if (keys.KeyA) move.sub(right);
  moving = move.lengthSq() > 0;
  if (moving) move.normalize().multiplyScalar(((gameMode === 'mata-pombo' ? 7.2 : 6) - aim * (gameMode === 'mata-pombo' ? 1.2 : 2.8)) * dt);
  camera.position.add(move);
  camera.position.x = THREE.MathUtils.clamp(camera.position.x, -21, 21);
  camera.position.z = THREE.MathUtils.clamp(camera.position.z, -21, 21);
  collide(camera.position);
  const feet = camera.position.y - EYE;
  const ground = groundAt(camera.position, feet);
  velocityY -= (gameMode === 'mata-pombo' ? 5.2 : 14) * dt;
  camera.position.y += velocityY * dt;
  onGround = camera.position.y - EYE <= ground;
  if (onGround) {
    camera.position.y = ground + EYE;
    velocityY = 0;
  }
  weapon.position.y = Math.sin(clock.elapsedTime * 10) * (moving ? .012 * (1 - aim * .85) : 0);
  if (triggerHeld && weaponInfo[currentWeapon].auto && canAct()) shoot();
  send({ type: 'move', x: camera.position.x, y: camera.position.y - EYE, z: camera.position.z, yaw });
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), .05);
  update(dt);
  updateWeapon(dt);
  effects.update(dt);
  updateDamageMarks();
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
 + money.toLocaleString('pt-BR');
  document.querySelector('#shop-balance').textContent = '$' + money.toLocaleString('pt-BR');
  document.querySelector('#ammo').textContent = currentWeapon === 'knife' ? 'CORPO A CORPO' : `${ammo} / ${reserve}`;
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

function leaveMatch() {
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
  socket = new WebSocket(`${protocol}://${location.host}`);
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
      const seconds = Math.ceil(msg.timeLeft / 1000);
      document.querySelector('#round').textContent =
        `${gameMode === 'mata-pombo' ? 'MATA-POMBO' : `ROUND ${msg.round}`} · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} · META ${msg.killLimit}${gameMode === 'tdm' ? ' (EQUIPE)' : ''}`;
      renderScoreboard();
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
      updateEconomyHud();
      updateShop();
    }
    if (msg.type === 'respawn') {
      camera.position.set(msg.x, 1.7, msg.z);
      yaw = Math.atan2(msg.x, msg.z); // renasce olhando para o centro
      pitch = 0;
      recoilPitch = 0;
      applyLook();
      velocityY = 0;
      onGround = true;
      dead = false;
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
      const gun = weaponInfo[msg.weapon]?.name || msg.weapon;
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
      drawRemoteShot(msg);
    }
    if (msg.type === 'purchase') showShopMessage(msg.message, msg.ok);
    if (msg.type === 'hitConfirm') {
      showHitmarker(!!msg.killed);
      if (msg.headshot) showHeadshot();
    }
    if (msg.type === 'feed') addFeed(msg);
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
});
document.addEventListener('keyup', (event) => {
  keys[event.code] = false;
  if (event.code === 'Tab' && !roundOver) setScoreboard(false);
});

function reload() {
  const capacity = weaponInfo[currentWeapon]?.magazine || 0;
  if (dead || roundOver || reloading || ammo >= capacity || reserve <= 0) return;
  send({ type: 'reload' }); // o servidor responde com a duração
}

function releaseInput() {
  triggerHeld = false;
  aimHeld = false;
  for (const code of Object.keys(keys)) keys[code] = false;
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
  if (reloading || now - lastShot < info.fireDelay) return;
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

  const climb = info.recoil * (1 - aim * .4);
  pitch += climb;
  recoilPitch += climb * .7;
  yaw += (Math.random() - .5) * climb * .5;
  applyLook();
  kick = 1;
  bloom = Math.min(.05, bloom + info.spread * .45);
  flashUntil = now + 45;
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
      name(weaponInfo[gun]?.name || gun, 'gun'),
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

  // Recarga: a arma abaixa e gira, depois volta
  const progress = reloading ? Math.min(1, (performance.now() - reloading.start) / reloading.duration) : 0;
  if (reloading) {
    const lowered = Math.max(0, Math.min(1, progress * 5, (1 - progress) * 5));
    const shake = Math.sin(progress * Math.PI * 6) * .012 * lowered;
    model.position.y -= .07 * lowered - shake;
    model.rotation.x -= .35 * lowered;
    model.rotation.z = .6 * lowered;
    if (progress >= 1) reloading = null;
  }
  document.querySelector('#reload').classList.toggle('show', !!reloading);
  document.querySelector('#reload-fill').style.width = `${progress * 100}%`;
  weapon.visible = !dead;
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
  const { width, depth, height } = solid.geometry.parameters;
  const dx = position.x - solid.position.x;
  const dz = position.z - solid.position.z;
  const x = width / 2 + RADIUS - Math.abs(dx);
  const z = depth / 2 + RADIUS - Math.abs(dz);
  return x > 0 && z > 0 ? { x, z, dx, dz, top: solid.position.y + height / 2 } : null;
}

// Empurra o jogador para fora de paredes e blocos mais altos que os pés
function collide(position) {
  for (const solid of solids) {
    const o = overlap(solid, position);
    if (!o || position.y - EYE >= o.top - STEP) continue;
    if (o.x < o.z) position.x += Math.sign(o.dx || 1) * o.x;
    else position.z += Math.sign(o.dz || 1) * o.z;
  }
}

// Altura do chão ou do topo de bloco sob os pés
function groundAt(position, feet) {
  let ground = 0;
  for (const solid of solids) {
    const o = overlap(solid, position);
    if (o && o.top <= feet + STEP) ground = Math.max(ground, o.top);
  }
  return ground;
}

function update(dt) {
  if (!joined || shopOpen || settingsOpen || dead || roundOver) return;
  const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const move = new THREE.Vector3();
  if (keys.KeyW) move.add(forward);
  if (keys.KeyS) move.sub(forward);
  if (keys.KeyD) move.add(right);
  if (keys.KeyA) move.sub(right);
  moving = move.lengthSq() > 0;
  if (moving) move.normalize().multiplyScalar(((gameMode === 'mata-pombo' ? 7.2 : 6) - aim * (gameMode === 'mata-pombo' ? 1.2 : 2.8)) * dt);
  camera.position.add(move);
  camera.position.x = THREE.MathUtils.clamp(camera.position.x, -21, 21);
  camera.position.z = THREE.MathUtils.clamp(camera.position.z, -21, 21);
  collide(camera.position);
  const feet = camera.position.y - EYE;
  const ground = groundAt(camera.position, feet);
  velocityY -= (gameMode === 'mata-pombo' ? 5.2 : 14) * dt;
  camera.position.y += velocityY * dt;
  onGround = camera.position.y - EYE <= ground;
  if (onGround) {
    camera.position.y = ground + EYE;
    velocityY = 0;
  }
  weapon.position.y = Math.sin(clock.elapsedTime * 10) * (moving ? .012 * (1 - aim * .85) : 0);
  if (triggerHeld && weaponInfo[currentWeapon].auto && canAct()) shoot();
  send({ type: 'move', x: camera.position.x, y: camera.position.y - EYE, z: camera.position.z, yaw });
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), .05);
  update(dt);
  updateWeapon(dt);
  effects.update(dt);
  updateDamageMarks();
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
