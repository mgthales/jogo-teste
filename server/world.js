// Geometria do mapa no servidor: traçado de tiros, hitboxes e grade de navegação dos bots.
import { DEFAULT_MAP, MAPS, WALLS, MAP_LAYOUT_SCALE, MAP_BOUNDS } from '../src/mapdata.js';

export const EYE = 1.7;
export const RANGE = 110;

let BOXES = []; // caixas do mapa em jogo, preenchidas por setWorldMap

// Distância ao longo do raio até entrar na caixa (Infinity se não cruza)
export function rayBox(o, d, min, max) {
  let near = 0;
  let far = Infinity;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      if (o[i] < min[i] || o[i] > max[i]) return Infinity;
      continue;
    }
    let a = (min[i] - o[i]) / d[i];
    let b = (max[i] - o[i]) / d[i];
    if (a > b) [a, b] = [b, a];
    near = Math.max(near, a);
    far = Math.min(far, b);
    if (near > far) return Infinity;
  }
  return near;
}

// Até onde o raio vai antes de bater no chão ou em parede/bloco
export function mapDistance(o, d, max = RANGE) {
  let best = max;
  if (d[1] < 0) best = Math.min(best, -o[1] / d[1]);
  for (const box of BOXES) {
    const t = rayBox(o, d, box.min, box.max);
    if (t < best) best = t;
  }
  return best;
}

// Caixas de acerto de um jogador com os pés em (x, y, z). Batem com o boneco de player.js
// com uma pequena folga, já que o boneco gira e as caixas não.
const PAD = .05;
function hitboxes({ x, y, z, crouching = false }) {
  // Agachado, tronco e cabeça descem juntos; não sobra uma hitbox invisível na altura em pé.
  const bodyTop = crouching ? .92 : 1.53;
  const headTop = crouching ? 1.30 : 1.96;
  return [
    { head: false, min: [x - .28 - PAD, y, z - .28 - PAD], max: [x + .28 + PAD, y + bodyTop, z + .28 + PAD] },
    { head: true, min: [x - .19 - PAD, y + bodyTop, z - .19 - PAD], max: [x + .19 + PAD, y + headTop + PAD, z + .19 + PAD] }
  ];
}

// targets: [{ player, pos }]. Retorna onde o tiro parou e, se for o caso, o jogador atingido.
export function traceShot(origin, dir, targets) {
  let best = mapDistance(origin, dir);
  let result = { player: null, headshot: false, distance: best };
  for (const { player, pos } of targets) {
    for (const box of hitboxes(pos)) {
      const t = rayBox(origin, dir, box.min, box.max);
      if (t < best) {
        best = t;
        result = { player, headshot: box.head, distance: t };
      }
    }
  }
  return result;
}

export function lineOfSight(from, to) {
  const d = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const length = Math.hypot(...d);
  if (length < 1e-6) return true;
  return mapDistance(from, d.map((v) => v / length), length) >= length - .05;
}

// ---------- Grade de navegação (os bots não pulam: todo bloco é obstáculo) ----------
export const CELL = .5;
let HALF = 21;
let N = Math.round(HALF * 2 / CELL) + 1;
const MARGIN = .42;
let blocked = new Uint8Array(N * N);

// Troca o mapa usado nos tiros e refaz a grade de navegação
export function setWorldMap(key, customItems = []) {
  const scale = MAP_LAYOUT_SCALE[key] ?? 1;
  const mapWalls = MAPS[key].walls ?? WALLS;
  HALF = MAP_BOUNDS[key] ?? (key === 'pracinha' ? 30 : 21);
  N = Math.round(HALF * 2 / CELL) + 1;
  blocked = new Uint8Array(N * N);
  const baseBoxes = [...mapWalls, ...MAPS[key].blocks].map(([, x, z, w, d, h, base = 0]) => ({
    min: [x * scale - w / 2, base, z * scale - d / 2],
    max: [x * scale + w / 2, base + h, z * scale + d / 2]
  }));
  const customBoxes = customItems.filter(item => item.type !== 'tree').map(item => {
    const dimensions = item.type === 'wall' ? [5,.45,2.8]
      : item.type === 'floor' ? [5,5,.18]
      : item.type === 'pillar' ? [1.3,1.3,3.2]
      : item.type === 'ramp' ? [5,4,.35] : [2.2,2.2,1.5];
    const sx = Math.max(.1,Number(item.sx)||1), sy = Math.max(.1,Number(item.sy)||1), sz = Math.max(.1,Number(item.sz)||1);
    const w = dimensions[0]*sx, d = dimensions[1]*sz, h = dimensions[2]*sy;
    const x = Number(item.x)||0, y = Number(item.y)||0, z = Number(item.z)||0;
    const angle = Number(item.ry)||0;
    const rw = Math.abs(Math.cos(angle))*w/2 + Math.abs(Math.sin(angle))*d/2;
    const rd = Math.abs(Math.sin(angle))*w/2 + Math.abs(Math.cos(angle))*d/2;
    return {min:[x-rw,y-h/2,z-rd],max:[x+rw,y+h/2,z+rd]};
  });
  BOXES = [...baseBoxes, ...customBoxes];
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const x = -HALF + i * CELL;
      const z = -HALF + j * CELL;
      blocked[i * N + j] = BOXES.some(({ min, max }) =>
        x > min[0] - MARGIN && x < max[0] + MARGIN && z > min[2] - MARGIN && z < max[2] + MARGIN) ? 1 : 0;
    }
  }
}
setWorldMap(DEFAULT_MAP);

const toCell = (v) => Math.round((v + HALF) / CELL);
const inside = (i, j) => i >= 0 && j >= 0 && i < N && j < N;
const free = (i, j) => inside(i, j) && !blocked[i * N + j];
const center = (i, j) => ({ x: -HALF + i * CELL, z: -HALF + j * CELL });

export function freeAt(x, z) {
  return Math.abs(x) <= HALF && Math.abs(z) <= HALF && free(toCell(x), toCell(z));
}

export function nearestFree(x, z) {
  const si = Math.max(0, Math.min(N - 1, toCell(x)));
  const sj = Math.max(0, Math.min(N - 1, toCell(z)));
  for (let r = 0; r < N; r++) {
    let best = null;
    for (let i = si - r; i <= si + r; i++) {
      for (let j = sj - r; j <= sj + r; j++) {
        if (Math.max(Math.abs(i - si), Math.abs(j - sj)) !== r || !free(i, j)) continue;
        const c = center(i, j);
        const dist = Math.hypot(c.x - x, c.z - z);
        if (!best || dist < best.dist) best = { ...c, dist };
      }
    }
    if (best) return { x: best.x, z: best.z };
  }
  return { x: 0, z: 0 };
}

export function randomFree() {
  for (;;) {
    const i = Math.floor(Math.random() * N);
    const j = Math.floor(Math.random() * N);
    if (free(i, j)) return center(i, j);
  }
}

// Dá para andar em linha reta de a até b?
export function walkable(ax, az, bx, bz) {
  const length = Math.hypot(bx - ax, bz - az);
  const steps = Math.ceil(length / .2);
  for (let s = 1; s <= steps; s++) {
    const k = s / steps;
    if (!freeAt(ax + (bx - ax) * k, az + (bz - az) * k)) return false;
  }
  return true;
}

// A* em 8 direções. Retorna pontos {x, z} já simplificados (sem o ponto de partida).
export function findPath(ax, az, bx, bz) {
  const start = nearestFree(ax, az);
  const goal = nearestFree(bx, bz);
  const si = toCell(start.x), sj = toCell(start.z);
  const gi = toCell(goal.x), gj = toCell(goal.z);
  const startKey = si * N + sj;
  const goalKey = gi * N + gj;
  const g = new Float32Array(N * N).fill(Infinity);
  const from = new Int32Array(N * N).fill(-1);
  const closed = new Uint8Array(N * N);
  const heap = [];
  const h = (i, j) => {
    const dx = Math.abs(i - gi), dz = Math.abs(j - gj);
    return Math.max(dx, dz) + .414 * Math.min(dx, dz);
  };
  const push = (key, f) => {
    heap.push([f, key]);
    let n = heap.length - 1;
    while (n > 0) {
      const parent = (n - 1) >> 1;
      if (heap[parent][0] <= heap[n][0]) break;
      [heap[parent], heap[n]] = [heap[n], heap[parent]];
      n = parent;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let n = 0;
      for (;;) {
        const l = n * 2 + 1, r = l + 1;
        let m = n;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === n) break;
        [heap[m], heap[n]] = [heap[n], heap[m]];
        n = m;
      }
    }
    return top;
  };

  g[startKey] = 0;
  push(startKey, h(si, sj));
  while (heap.length) {
    const [, key] = pop();
    if (closed[key]) continue;
    closed[key] = 1;
    if (key === goalKey) break;
    const i = Math.floor(key / N), j = key % N;
    for (let di = -1; di <= 1; di++) {
      for (let dj = -1; dj <= 1; dj++) {
        if (!di && !dj) continue;
        const ni = i + di, nj = j + dj;
        if (!free(ni, nj)) continue;
        if (di && dj && (!free(i + di, j) || !free(i, j + dj))) continue; // não corta quina
        const next = ni * N + nj;
        const cost = g[key] + (di && dj ? 1.414 : 1);
        if (cost < g[next]) {
          g[next] = cost;
          from[next] = key;
          push(next, cost + h(ni, nj));
        }
      }
    }
  }
  if (!closed[goalKey]) return [];

  const cells = [];
  for (let key = goalKey; key !== -1; key = from[key]) cells.push(center(Math.floor(key / N), key % N));
  cells.reverse();
  // Corta caminho: pula pontos intermediários enquanto houver linha reta livre
  const path = [];
  let anchor = { x: ax, z: az };
  let k = 0;
  while (k < cells.length - 1) {
    let far = k + 1;
    while (far + 1 < cells.length && walkable(anchor.x, anchor.z, cells[far + 1].x, cells[far + 1].z)) far++;
    path.push(cells[far]);
    anchor = cells[far];
    k = far;
  }
  if (!path.length) path.push(goal);
  return path;
}

// ---------- Granadas ----------
export const GRENADE_RADIUS = .12;
const insideBox = (x, y, z) => BOXES.some(({ min, max }) =>
  x > min[0] - GRENADE_RADIUS && x < max[0] + GRENADE_RADIUS &&
  y > min[1] - GRENADE_RADIUS && y < max[1] + GRENADE_RADIUS &&
  z > min[2] - GRENADE_RADIUS && z < max[2] + GRENADE_RADIUS);

// Avança a granada em passos curtos, quicando no chão, nas paredes e nos limites do mapa.
export function stepGrenade(g, dt) {
  const speed = Math.hypot(...g.v);
  const steps = Math.max(1, Math.ceil(speed * dt / .15));
  const h = dt / steps;
  for (let s = 0; s < steps; s++) {
    g.v[1] -= 14 * h;
    for (let axis = 0; axis < 3; axis++) {
      const next = [...g.p];
      next[axis] += g.v[axis] * h;
      const outside = axis === 1 ? next[1] < GRENADE_RADIUS : Math.abs(next[axis]) > HALF;
      if (outside || insideBox(...next)) {
        g.v[axis] *= -.45;
        if (axis === 1) { g.v[0] *= .8; g.v[2] *= .8; }
      } else g.p[axis] = next[axis];
    }
  }
}
