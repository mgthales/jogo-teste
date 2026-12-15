// Inteligência dos bots. Eles rodam no servidor e atiram pelo mesmo caminho dos jogadores
// (traceShot), então paredes, dano e tiro na cabeça valem igual para todos.
import { EYE, findPath, freeAt, lineOfSight, nearestFree, randomFree } from './world.js';

export const DIFFICULTIES = {
  facil: { label: 'fácil', reaction: 1100, turn: 2.8, error: .12, fireFactor: 2.6, head: .04, fov: .75, sight: 24, speed: 3.2 },
  normal: { label: 'normal', reaction: 650, turn: 5.5, error: .065, fireFactor: 1.6, head: .12, fov: 1.0, sight: 34, speed: 4.2 },
  dificil: { label: 'difícil', reaction: 350, turn: 9, error: .035, fireFactor: 1.2, head: .25, fov: 1.2, sight: 42, speed: 4.8 }
};

export const BOT_NAMES = ['Alfa', 'Bravo', 'Charlie', 'Delta', 'Eco', 'Foxtrot', 'Golf'];

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / .87;

export function createBotState() {
  return {
    path: [], goal: null, wander: null, repathAt: 0,
    target: null, seenSince: 0, aimHead: false, aimRollAt: 0,
    lastSeen: null, lastSeenAt: 0,
    heard: null, heardAt: 0,
    damagedBy: null, damagedAt: 0,
    strafe: 1, strafeUntil: 0,
    burst: 0, pitch: 0,
    vy: 0, jumpAt: 0,
    stuckCheck: { at: 0, x: 0, z: 0 }
  };
}

export function resetBotState(bot) {
  Object.assign(bot.bot, createBotState());
  bot.y = 0;
}

export function onBotDamaged(bot, attacker, now) {
  const s = bot.bot;
  s.damagedBy = attacker;
  s.damagedAt = now;
  s.lastSeen = { x: attacker.x, z: attacker.z };
  s.lastSeenAt = now;
}

export function onShotHeard(bots, shooter, now) {
  for (const bot of bots) {
    if (bot === shooter || bot.dead || bot.bot.target) continue;
    if (Math.hypot(bot.x - shooter.x, bot.z - shooter.z) < 30) {
      bot.bot.heard = { x: shooter.x, z: shooter.z };
      bot.bot.heardAt = now;
    }
  }
}

// Mata-Pombo: mesma física do jogador no cliente (pulo 7,4 e gravidade 5,2),
// com o bot quicando sem parar, um pouco defasado a cada aterrissagem
const JUMP_SPEED = 7.4, GRAVITY = 5.2;
function hop(bot, now, dt) {
  const s = bot.bot;
  if (bot.y > 0 || s.vy > 0) {
    s.vy -= GRAVITY * dt;
    bot.y = Math.max(0, bot.y + s.vy * dt);
    if (bot.y === 0) {
      s.vy = 0;
      s.jumpAt = now + Math.random() * 300;
    }
  } else if (now >= s.jumpAt) {
    s.vy = JUMP_SPEED;
  }
}

const eye = (p) => [p.x, p.y + EYE, p.z];

function visibleEnemy(bot, api, cfg, now) {
  const { players } = api;
  const s = bot.bot;
  let best = null;
  for (const p of players) {
    if (p.dead || !api.enemies(bot, p)) continue;
    const dx = p.x - bot.x, dz = p.z - bot.z;
    const dist = Math.hypot(dx, dz);
    if (dist > cfg.sight) continue;
    const facing = Math.abs(wrap(Math.atan2(-dx, -dz) - bot.yaw));
    const alerted = dist < 5 || (s.damagedBy === p && now - s.damagedAt < 2500) || s.target === p;
    if (facing > cfg.fov && !alerted) continue;
    const from = eye(bot);
    if (!lineOfSight(from, [p.x, p.y + 1.2, p.z]) && !lineOfSight(from, [p.x, p.y + 1.75, p.z])) continue;
    if (!best || dist < best.dist) best = { player: p, dist };
  }
  return best;
}

function turnTowards(bot, yaw, pitch, rate, dt) {
  const s = bot.bot;
  const step = rate * dt;
  const dy = wrap(yaw - bot.yaw);
  bot.yaw = wrap(bot.yaw + Math.max(-step, Math.min(step, dy)));
  s.pitch += Math.max(-step, Math.min(step, pitch - s.pitch));
  return Math.abs(dy) + Math.abs(pitch - s.pitch);
}

function step(bot, dx, dz, dist) {
  const length = Math.hypot(dx, dz);
  if (length < 1e-6) return false;
  const nx = bot.x + dx / length * dist;
  const nz = bot.z + dz / length * dist;
  if (freeAt(nx, nz)) { bot.x = nx; bot.z = nz; return true; }
  if (freeAt(nx, bot.z)) { bot.x = nx; return true; }
  if (freeAt(bot.x, nz)) { bot.z = nz; return true; }
  return false;
}

function navigate(bot, goal, now, speed, dt, face) {
  const s = bot.bot;
  const goalMoved = !s.goal || Math.hypot(goal.x - s.goal.x, goal.z - s.goal.z) > 1.5;
  if (goalMoved || now >= s.repathAt || !s.path.length) {
    s.goal = { x: goal.x, z: goal.z };
    s.path = findPath(bot.x, bot.z, goal.x, goal.z);
    s.repathAt = now + 1500;
  }
  let next = s.path[0];
  while (next && Math.hypot(next.x - bot.x, next.z - bot.z) < .25) {
    s.path.shift();
    next = s.path[0];
  }
  if (!next) return true; // chegou
  const dx = next.x - bot.x, dz = next.z - bot.z;
  step(bot, dx, dz, Math.min(speed * dt, Math.hypot(dx, dz)));
  if (face) turnTowards(bot, Math.atan2(-dx, -dz), 0, 6, dt);
  return false;
}

// api: { players, difficulty, enemies(a, b), fire(bot, dir, factor), reload(bot), ammo(bot) }
export function updateBot(bot, api, now, dt) {
  const s = bot.bot;
  const cfg = DIFFICULTIES[api.difficulty] || DIFFICULTIES.normal;
  if (!freeAt(bot.x, bot.z)) Object.assign(bot, nearestFree(bot.x, bot.z));
  if (api.mataPombo) hop(bot, now, dt);
  else if (bot.y) { bot.y = 0; s.vy = 0; }

  const seen = visibleEnemy(bot, api, cfg, now);
  if (seen) {
    if (s.target !== seen.player) {
      s.target = seen.player;
      s.seenSince = now;
      s.burst = 0;
    }
    s.lastSeen = { x: seen.player.x, z: seen.player.z };
    s.lastSeenAt = now;
  } else {
    s.target = null;
  }

  if (s.target) {
    const t = s.target;
    if (now >= s.aimRollAt) {
      s.aimHead = Math.random() < cfg.head;
      s.aimRollAt = now + 900;
    }
    const from = eye(bot);
    const aimY = t.y + (s.aimHead ? 1.74 : 1.2);
    const dx = t.x - from[0], dy = aimY - from[1], dz = t.z - from[2];
    const flat = Math.hypot(dx, dz);
    const off = turnTowards(bot, Math.atan2(-dx, -dz), Math.atan2(dy, flat), cfg.turn, dt);

    // Movimento em combate: aproxima se está longe, senão anda de lado
    let moving = false;
    if (seen.dist > 18) {
      navigate(bot, t, now, cfg.speed, dt, false);
      moving = true;
    } else {
      if (now >= s.strafeUntil) {
        s.strafe = Math.random() < .5 ? -1 : 1;
        s.strafeUntil = now + 500 + Math.random() * 900;
      }
      const right = [Math.cos(bot.yaw), -Math.sin(bot.yaw)];
      moving = step(bot, right[0] * s.strafe, right[1] * s.strafe, cfg.speed * .55 * dt);
      if (!moving) s.strafe *= -1;
    }

    // O bot pode ter se deslocado neste mesmo tick; confira a parede novamente
    // usando a posição atual antes de autorizar qualquer disparo.
    const clearShot = lineOfSight(eye(bot), [t.x, t.y + 1.2, t.z])
      || lineOfSight(eye(bot), [t.x, t.y + 1.75, t.z]);

    if (clearShot && now - s.seenSince >= cfg.reaction && off < .14) {
      if (now - bot.lastShot > 450) s.burst = 0;
      const spread = cfg.error * (api.mataPombo ? .35 : 1) * (1 + Math.min(s.burst, 10) * .08) * (moving ? 1.4 : 1);
      const yaw = bot.yaw + gauss() * spread;
      const pitch = s.pitch + gauss() * spread * .7;
      const dir = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
      if (api.fire(bot, dir, cfg.fireFactor)) s.burst++;
    }
    return;
  }

  // Sem inimigo à vista: recarrega, vai atrás do último rastro, do barulho ou passeia
  const { ammo, magazine } = api.ammo(bot);
  if (ammo < magazine * .5) api.reload(bot);
  s.pitch *= .9;

  let goal = null;
  if (s.lastSeen && now - s.lastSeenAt < 6000) goal = s.lastSeen;
  else if (s.heard && now - s.heardAt < 5000) goal = s.heard;
  else {
    s.wander ||= randomFree();
    goal = s.wander;
  }
  if (navigate(bot, goal, now, cfg.speed, dt, true)) {
    if (goal === s.lastSeen) s.lastSeen = null;
    else if (goal === s.heard) s.heard = null;
    else s.wander = null;
  }

  // Preso: escolhe outro destino
  if (now - s.stuckCheck.at > 1500) {
    if (Math.hypot(bot.x - s.stuckCheck.x, bot.z - s.stuckCheck.z) < .3) {
      s.wander = null;
      s.path = [];
      s.lastSeen = null;
      s.heard = null;
    }
    s.stuckCheck = { at: now, x: bot.x, z: bot.z };
  }
}
