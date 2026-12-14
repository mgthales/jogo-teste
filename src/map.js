import * as THREE from 'three';
import { MAPS, WALLS } from './mapdata.js';

// Texturas desenhadas em canvas: não precisam de arquivos externos
function texture(base, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 128, 128);
  draw(ctx);
  // granulado
  for (let i = 0; i < 700; i++) {
    ctx.fillStyle = Math.random() < .5 ? 'rgba(0,0,0,.09)' : 'rgba(255,255,255,.07)';
    ctx.fillRect(Math.random() * 128, Math.random() * 128, 2, 2);
  }
  const result = new THREE.CanvasTexture(canvas);
  result.wrapS = result.wrapT = THREE.RepeatWrapping;
  result.colorSpace = THREE.SRGBColorSpace;
  result.anisotropy = 4;
  return result;
}

function rect(ctx, color, x, y, w, h) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function bricks(ctx) {
  for (let row = 0; row < 4; row++) {
    rect(ctx, '#b7ab98', 0, row * 32, 128, 3);
    for (let x = (row % 2) * 32; x < 128; x += 64) rect(ctx, '#b7ab98', x, row * 32, 3, 32);
  }
}

function concrete(ctx) {
  rect(ctx, 'rgba(0,0,0,.28)', 0, 0, 128, 2);
  rect(ctx, 'rgba(0,0,0,.28)', 0, 0, 2, 128);
  for (const x of [14, 112]) for (const y of [14, 112]) rect(ctx, 'rgba(0,0,0,.25)', x, y, 4, 4);
}

function crate(ctx) {
  for (let y = 26; y < 120; y += 25) rect(ctx, '#6d4b26', 0, y, 128, 2);
  ctx.strokeStyle = '#805a30';
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.moveTo(8, 120);
  ctx.lineTo(120, 8);
  ctx.stroke();
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, 114, 114);
  for (const x of [5, 119]) for (const y of [5, 119]) rect(ctx, '#2e2a24', x, y, 4, 4);
}

function container(ctx) {
  for (let x = 0; x < 128; x += 16) {
    rect(ctx, 'rgba(0,0,0,.28)', x, 0, 5, 128);
    rect(ctx, 'rgba(255,255,255,.14)', x + 8, 0, 3, 128);
  }
  rect(ctx, 'rgba(0,0,0,.4)', 0, 0, 128, 6);
  rect(ctx, 'rgba(0,0,0,.4)', 0, 122, 128, 6);
}

function barrier(ctx) {
  for (let x = -128; x < 128; x += 48) {
    ctx.fillStyle = '#2c2c28';
    ctx.beginPath();
    ctx.moveTo(x, 40);
    ctx.lineTo(x + 24, 40);
    ctx.lineTo(x + 64, 0);
    ctx.lineTo(x + 40, 0);
    ctx.fill();
  }
}

function leaves(ctx) {
  for (let i = 0; i < 260; i++) {
    rect(ctx, i % 2 ? 'rgba(20,50,15,.45)' : 'rgba(150,190,90,.3)', Math.random() * 122, Math.random() * 122, 6, 4);
  }
}

function ground(ctx) {
  for (let i = 0; i < 90; i++) rect(ctx, 'rgba(60,52,40,.18)', Math.random() * 124, Math.random() * 124, 4, 3);
}

// tipo: [cor, desenho, metros cobertos por uma repetição (0 = uma vez por face)]
const styles = {
  brick: ['#96533d', bricks, 1.6],
  concrete: ['#8d8c83', concrete, 2.5],
  crate: ['#a8793f', crate, 0],
  containerRed: ['#8f3b32', container, 2.4],
  containerBlue: ['#35607f', container, 2.4],
  containerGreen: ['#4d6b47', container, 2.4],
  barrier: ['#c7a438', barrier, 1.05],
  hedge: ['#3f6b35', leaves, 1.6]
};

const materials = new Map();
function material(type) {
  if (!materials.has(type)) {
    const [color, draw] = styles[type];
    materials.set(type, new THREE.MeshLambertMaterial({ map: texture(color, draw) }));
  }
  return materials.get(type);
}

// Ajusta as coordenadas de textura para os tijolos não esticarem em peças grandes
function tile(geometry, w, h, d, size) {
  const uv = geometry.attributes.uv;
  const faces = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  faces.forEach(([a, b], face) => {
    for (let i = face * 4; i < face * 4 + 4; i++) uv.setXY(i, uv.getX(i) * a / size, uv.getY(i) * b / size);
  });
}

let group = null; // mapa que está na cena

// Monta o mapa escolhido, substituindo o anterior. "solids" é esvaziado e preenchido de novo.
export function buildMap(scene, solids, key) {
  if (group) {
    scene.remove(group);
    group.traverse((object) => object.geometry?.dispose());
  }
  group = new THREE.Group();
  solids.length = 0;
  const { blocks, sky, ground: groundColor } = MAPS[key];
  scene.background.set(sky);
  scene.fog.color.set(sky);

  const floorTexture = texture(groundColor, ground);
  floorTexture.repeat.set(24, 24);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), new THREE.MeshLambertMaterial({ map: floorTexture }));
  floor.rotation.x = -Math.PI / 2;
  group.add(floor);

  for (const [type, x, z, w, d, h, base = 0] of [...WALLS, ...blocks]) {
    const geometry = new THREE.BoxGeometry(w, h, d);
    const size = styles[type][2];
    if (size) tile(geometry, w, h, d, size);
    const mesh = new THREE.Mesh(geometry, material(type));
    mesh.position.set(x, base + h / 2, z);
    group.add(mesh);
    solids.push(mesh);
  }
  scene.add(group);
  group.updateMatrixWorld(true);
}
