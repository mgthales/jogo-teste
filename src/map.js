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

function ground(ctx) {
  for (let i = 0; i < 90; i++) rect(ctx, 'rgba(60,52,40,.18)', Math.random() * 124, Math.random() * 124, 4, 3);
}

function metal(ctx) {
  for (let x = 0; x < 128; x += 12) {
    rect(ctx, 'rgba(0,0,0,.24)', x, 0, 3, 128);
    rect(ctx, 'rgba(255,255,255,.12)', x + 4, 0, 2, 128);
  }
  rect(ctx, 'rgba(0,0,0,.35)', 0, 8, 128, 4);
  rect(ctx, 'rgba(0,0,0,.35)', 0, 116, 128, 4);
}

function warehouse(ctx) {
  for (let y = 0; y < 128; y += 32) {
    rect(ctx, '#424b4d', 0, y, 128, 4);
    rect(ctx, 'rgba(0,0,0,.25)', 0, y + 27, 128, 5);
  }
  for (let x = 8; x < 128; x += 30) {
    rect(ctx, '#667174', x, 4, 5, 120);
    rect(ctx, 'rgba(0,0,0,.3)', x + 5, 4, 2, 120);
  }
  rect(ctx, '#b28b43', 0, 0, 128, 7);
}

function warning(ctx) {
  rect(ctx, '#242727', 0, 0, 128, 128);
  ctx.save();
  ctx.translate(0, 0);
  ctx.strokeStyle = '#e0b52f';
  ctx.lineWidth = 18;
  for (let x = -128; x < 256; x += 42) {
    ctx.beginPath();
    ctx.moveTo(x, 128);
    ctx.lineTo(x + 128, 0);
    ctx.stroke();
  }
  ctx.restore();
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
  sandstone: ['#c29a62', bricks, 2],
  stone: ['#8f8676', bricks, .9],
  sandbag: ['#9c8a5c', bricks, 1.2],
  metal: ['#596568', metal, 1.4],
  warehouse: ['#3d484b', warehouse, 2.2],
  warning: ['#242727', warning, 1.2],
  paving: ['#aaa69a', concrete, 2],
  grass: ['#56734c', ground, 2],
  flowerbed: ['#71834b', ground, 1],
  plaster: ['#e2ded0', concrete, 2],
  roof: ['#51443c', bricks, 1.6],
  wood: ['#79583a', crate, 1.4],
  water: ['#4e9ba6', ground, 2],
  iron: ['#252a2a', metal, 1.4],
  door: ['#573a2b', crate, 1.2],
  windowGlass: ['#315b68', concrete, 1],
  trim: ['#c8bda5', concrete, 1.4],
  gableRoof: ['#51443c', bricks, 1.6]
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
  const mapWalls = MAPS[key].walls ?? WALLS;
  scene.background.set(sky);
  scene.fog.color.set(sky);

  const floorTexture = texture(groundColor, ground);
  floorTexture.repeat.set(24, 24);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), new THREE.MeshLambertMaterial({ map: floorTexture }));
  floor.rotation.x = -Math.PI / 2;
  group.add(floor);

  for (const [type, x, z, w, d, h, base = 0] of [...mapWalls, ...blocks]) {
    let geometry;
    if (type === 'gableRoof') {
      // Telhado de duas águas: prisma triangular com cumeeira no eixo X.
      const positions = [
        -w/2,-h/2,-d/2,  w/2,-h/2,-d/2,  0,h/2,-d/2,
        -w/2,-h/2, d/2,  w/2,-h/2, d/2,  0,h/2, d/2
      ];
      geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setIndex([
        0,2,1, 3,4,5, // empenas
        0,1,4, 0,4,3, // beiral
        1,2,5, 1,5,4, // água direita
        2,0,3, 2,3,5  // água esquerda
      ]);
      geometry.computeVertexNormals();
    } else {
      geometry = new THREE.BoxGeometry(w, h, d);
    }
    const size = styles[type][2];
    // Geometrias customizadas (ex.: telhado triangular) podem não ter UVs de BoxGeometry.
    if (size && geometry.attributes.uv) tile(geometry, w, h, d, size);
    const mesh = new THREE.Mesh(geometry, material(type));
    mesh.position.set(x, base + h / 2, z);
    group.add(mesh);
    solids.push(mesh);
  }
  // Bica central reconstruída conforme a foto de referência:
  // grande cobertura quadrada rasa, com beiral largo e um pilar central.
  // Tudo é decorativo; a colisão principal continua nos blocos do mapa.
  if (key === 'pracinha') {
    const details = new THREE.Group();
    const concreteMat = new THREE.MeshLambertMaterial({ color: 0xaaa69c });
    const concreteDark = new THREE.MeshLambertMaterial({ color: 0x77766f });
    const woodMat = new THREE.MeshLambertMaterial({ color: 0x684532 });
    const roofTop = new THREE.MeshLambertMaterial({ color: 0x51443c });
    const roofUnder = new THREE.MeshLambertMaterial({ color: 0x8a6650 });

    const add = (geometry, mat, x, y, z) => {
      const mesh = new THREE.Mesh(geometry, mat);
      mesh.position.set(x, y, z);
      details.add(mesh);
      return mesh;
    };

    // Base escalonada de concreto, como o pedestal largo visto na fotografia.
    add(new THREE.BoxGeometry(5.8, .24, 4.8), concreteDark, 0, .18, 0);
    add(new THREE.BoxGeometry(5.35, .28, 4.35), concreteMat, 0, .42, 0);
    add(new THREE.BoxGeometry(4.65, .20, 3.75), concreteDark, 0, .66, 0);
    add(new THREE.BoxGeometry(4.35, .18, 3.45), concreteMat, 0, .83, 0);

    // Pilar único e largo no centro, com acabamento de madeira escura.
    add(new THREE.BoxGeometry(1.72, 2.62, 1.55), woodMat, 0, 2.22, 0);
    add(new THREE.BoxGeometry(1.92, .16, 1.72), concreteDark, 0, 3.58, 0);
    add(new THREE.BoxGeometry(1.82, .10, 1.62), concreteMat, 0, 3.70, 0);

    // Cobertura baixa e muito mais larga que o pilar, com beirais pronunciados.
    add(new THREE.BoxGeometry(8.6, .18, 6.8), roofTop, 0, 4.18, 0);
    add(new THREE.BoxGeometry(8.25, .12, 6.45), roofUnder, 0, 4.03, 0);
    // Faixa de acabamento escura contornando todo o beiral.
    add(new THREE.BoxGeometry(8.65, .22, .16), concreteDark, 0, 4.12, 3.34);
    add(new THREE.BoxGeometry(8.65, .22, .16), concreteDark, 0, 4.12, -3.34);
    add(new THREE.BoxGeometry(.16, .22, 6.55), concreteDark, 4.24, 4.12, 0);
    add(new THREE.BoxGeometry(.16, .22, 6.55), concreteDark, -4.24, 4.12, 0);

    // Parte superior levemente elevada, dando a silhueta de telhado largo e baixo.
    add(new THREE.BoxGeometry(6.6, .12, 4.8), roofTop, 0, 4.34, 0);
    // Pequenos painéis de madeira sob a cobertura, sem transformar em telhado de casa.
    for ((let x = -3.4; x <= 3.4; x += .55)) {
      add(new THREE.BoxGeometry(.035, .012, 6.15), woodMat, x, 3.965, 0);
    }

    // Placa informativa frontal no corpo central.
    add(new THREE.BoxGeometry(.72, .48, .035), concreteMat, 0, 2.82, .795);
    group.add(details);
  }
  scene.add(group);
  group.updateMatrixWorld(true);
}
