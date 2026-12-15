import * as THREE from 'three';

// Modelos low-poly das armas em primeira pessoa, montados por código.
// Coordenadas: u = distância à frente, y = altura, x = lateral.

const materials = new Map();
function mat(color) {
  if (!materials.has(color)) materials.set(color, new THREE.MeshLambertMaterial({ color, flatShading: true }));
  return materials.get(color);
}

const STEEL = 0x34393e;
const DARK = 0x1b1e21;
const BLACK = 0x0b0c0d;
const SILVER = 0xa9afb5;
const SILVER_DARK = 0x777e85;
const POLYMER = 0x24272a;
const WOOD = 0x8a4f26;
const WOOD_DARK = 0x6a3a1b;
const GLOVE = 0x2f332c;
const SLEEVE = 0x55604a;

function add(group, geometry, color, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geometry, mat(color));
  mesh.position.set(x, y, z);
  group.add(mesh);
  return mesh;
}

// Peça recortada pela silhueta lateral: points = [[u, y], ...]
function profile(group, points, width, color, x = 0) {
  const shape = new THREE.Shape(points.map(([u, y]) => new THREE.Vector2(u, y)));
  const bevel = Math.min(.006, width * .15);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: width - bevel * 2, bevelEnabled: true, bevelThickness: bevel,
    bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1
  });
  geometry.translate(0, 0, -(width - bevel * 2) / 2);
  geometry.rotateY(Math.PI / 2);
  return add(group, geometry, color, x);
}

function block(group, u, y, length, height, width, color, x = 0) {
  return add(group, new THREE.BoxGeometry(width, height, length), color, x, y, -u);
}

// Cilindro deitado, apontando para a frente
function tube(group, u, y, radius, length, color, x = 0) {
  const mesh = add(group, new THREE.CylinderGeometry(radius, radius, length, 12), color, x, y, -u);
  mesh.rotation.x = Math.PI / 2;
  return mesh;
}

function triggerGuard(group, u, y) {
  block(group, u, y - .052, .09, .008, .014, DARK);
  block(group, u + .045, y - .026, .008, .06, .014, DARK);
  profile(group, [[u - .006, y], [u + .008, y], [u + .002, y - .022], [u + .012, y - .04], [u - .006, y - .026]], .01, BLACK);
}

// Antebraço indo de um ponto fora da tela até a mão
function arm(group, from, to) {
  const a = new THREE.Vector3(...from);
  const b = new THREE.Vector3(...to);
  const length = a.distanceTo(b);
  const sleeve = add(group, new THREE.CylinderGeometry(.038, .058, length, 8), SLEEVE);
  sleeve.userData.hand = true;
  sleeve.position.copy(a).add(b).multiplyScalar(.5);
  sleeve.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
}

// Marca como mão tudo o que for criado, para poder remover da arma dos bonecos
function hand(group, build) {
  const first = group.children.length;
  build();
  for (const mesh of group.children.slice(first)) mesh.userData.hand = true;
}

function rightHand(group, u, y, width) {
  hand(group, () => {
    profile(group, [[u - .055, y + .025], [u + .03, y + .02], [u + .012, y - .075], [u - .075, y - .065]], width + .035, GLOVE);
    block(group, u + .05, y + .045, .075, .022, .022, GLOVE, width / 2 + .006); // indicador
    arm(group, [.12, y - .24, -(u - .3)], [.01, y - .045, -(u - .05)]);
  });
}

function leftHand(group, u, y, width) {
  hand(group, () => {
    block(group, u, y - .022, .1, .035, width + .035, GLOVE);
    for (let i = 0; i < 4; i++) block(group, u - .036 + i * .024, y + .012, .019, .055, .022, GLOVE, width / 2 + .014);
    block(group, u, y + .015, .06, .026, .022, GLOVE, -width / 2 - .014); // polegar
    arm(group, [-.3, y - .25, -(u - .27)], [-.025, y - .035, -(u - .02)]);
  });
}

function knife() {
  const g = new THREE.Group();
  profile(g, [[-.02, .012], [.34, .012], [.49, .0], [.34, -.025], [-.02, -.025]], .018, SILVER);
  profile(g, [[-.025, .018], [.025, .018], [.025, -.032], [-.025, -.032]], .052, STEEL);
  profile(g, [[-.035, -.025], [.045, -.025], [.055, -.16], [-.045, -.16]], .045, POLYMER);
  for (let i = 0; i < 4; i++) block(g, -.025, -.055 - i * .025, .012, .008, .048, DARK);
  rightHand(g, -.075, -.11, .048);
  return g;
}
function pistol() {
  const g = new THREE.Group();
  // ferrolho, armação e cabo inclinado
  profile(g, [[-.1, .0], [.235, .0], [.235, .055], [.222, .068], [-.092, .068], [-.1, .055]], .058, STEEL);
  profile(g, [[-.095, .0], [.225, .0], [.225, -.025], [.075, -.03], [.045, -.045], [-.075, -.04], [-.115, .0]], .05, POLYMER);
  profile(g, [[-.078, -.025], [.012, -.03], [-.035, -.19], [-.125, -.18]], .052, POLYMER);
  profile(g, [[-.07, -.05], [-.008, -.055], [-.043, -.165], [-.105, -.16]], .058, DARK);
  profile(g, [[-.128, -.18], [-.032, -.19], [-.037, -.208], [-.133, -.198]], .056, BLACK);
  for (let i = 0; i < 6; i++) block(g, -.082 + i * .011, .035, .005, .052, .061, DARK);
  block(g, .075, .047, .075, .022, .061, BLACK); // janela de ejeção
  tube(g, .245, .036, .015, .028, BLACK);
  block(g, .212, .077, .014, .018, .009, BLACK); // massa de mira
  for (const x of [-.017, .017]) block(g, -.078, .078, .018, .018, .012, BLACK, x);
  triggerGuard(g, .035, -.032);
  rightHand(g, -.035, -.07, .052);
  return g;
}

function deagle() {
  const g = new THREE.Group();
  // cano triangular grande, típico da Desert Eagle
  profile(g, [[.075, .012], [.34, .012], [.34, .07], [.325, .092], [.075, .092]], .06, SILVER);
  profile(g, [[-.12, .012], [.075, .012], [.075, .084], [-.105, .084], [-.12, .065]], .068, SILVER);
  profile(g, [[-.11, .012], [.32, .012], [.32, -.018], [.095, -.035], [.04, -.05], [-.09, -.045], [-.135, .012]], .058, SILVER_DARK);
  profile(g, [[-.09, -.03], [.012, -.035], [-.04, -.22], [-.145, -.21]], .062, SILVER_DARK);
  profile(g, [[-.08, -.058], [-.006, -.062], [-.048, -.198], [-.124, -.192]], .07, BLACK);
  profile(g, [[-.148, -.21], [-.037, -.22], [-.042, -.24], [-.153, -.23]], .066, DARK);
  for (let i = 0; i < 6; i++) block(g, -.098 + i * .012, .048, .006, .06, .072, SILVER_DARK);
  block(g, .235, .096, .19, .009, .026, SILVER_DARK); // trilho superior
  for (let i = 0; i < 7; i++) block(g, .155 + i * .027, .102, .009, .006, .028, DARK);
  block(g, .085, .066, .09, .028, .071, DARK);
  tube(g, .342, .056, .017, .012, BLACK);
  block(g, .315, .099, .016, .022, .01, BLACK);
  for (const x of [-.021, .021]) block(g, -.088, .096, .022, .024, .014, BLACK, x);
  block(g, -.125, .07, .022, .035, .016, DARK); // cão
  triggerGuard(g, .035, -.04);
  rightHand(g, -.045, -.085, .062);
  return g;
}

function ak47() {
  const g = new THREE.Group();
  // receptor, tampa e coronha de madeira
  profile(g, [[-.14, -.045], [.17, -.045], [.17, .025], [-.14, .025]], .066, STEEL);
  profile(g, [[-.13, .025], [.15, .025], [.15, .047], [.12, .062], [-.1, .062], [-.13, .045]], .056, DARK);
  profile(g, [[-.14, .018], [-.14, -.04], [-.2, -.05], [-.39, -.135], [-.4, -.01], [-.2, .012]], .052, WOOD);
  block(g, -.405, -.072, .016, .14, .058, DARK);
  // cabo
  profile(g, [[-.085, -.045], [-.025, -.045], [-.072, -.18], [-.13, -.165]], .046, WOOD_DARK);
  // carregador curvo
  profile(g, [[.045, -.04], [.135, -.04], [.15, -.11], [.18, -.175], [.225, -.23], [.16, -.265], [.11, -.205], [.07, -.13], [.052, -.075]], .045, DARK);
  profile(g, [[.083, -.06], [.1, -.06], [.12, -.135], [.185, -.232], [.172, -.24], [.103, -.14]], .05, STEEL);
  // guarda-mão de madeira e tubo de gás
  profile(g, [[.17, -.04], [.36, -.032], [.36, .012], [.17, .012]], .07, WOOD);
  profile(g, [[.17, .026], [.34, .026], [.34, .06], [.17, .064]], .048, WOOD);
  block(g, .265, -.012, .15, .009, .074, WOOD_DARK);
  block(g, .353, .018, .03, .082, .054, STEEL);
  tube(g, .4, .045, .014, .08, STEEL);
  // cano, massa de mira alta e quebra-chama inclinado
  tube(g, .49, .005, .013, .3, DARK);
  tube(g, .41, -.025, .005, .35, STEEL);
  profile(g, [[.525, -.012], [.575, -.012], [.558, .085], [.543, .085]], .022, DARK);
  for (const x of [-.014, .014]) block(g, .551, .095, .014, .028, .005, DARK, x);
  profile(g, [[.63, -.014], [.675, -.014], [.69, .024], [.63, .024]], .036, BLACK);
  // alça de mira, alavanca e detalhes
  profile(g, [[.095, .06], [.165, .06], [.15, .088], [.115, .08]], .032, DARK);
  block(g, .035, .026, .09, .018, .07, BLACK);
  block(g, .06, .027, .016, .014, .036, SILVER_DARK, .05);
  for (const u of [-.11, .0, .12]) tube(g, u, -.018, .006, .01, SILVER_DARK, -.034).rotation.set(0, 0, Math.PI / 2);
  triggerGuard(g, .0, -.045);
  rightHand(g, -.075, -.085, .046);
  leftHand(g, .27, -.04, .07);
  return g;
}

function m4a1() {
  const g = new THREE.Group();
  // receptores superior e inferior
  profile(g, [[-.13, -.005], [.17, -.005], [.17, .052], [-.12, .052]], .062, STEEL);
  profile(g, [[-.13, -.005], [.17, -.005], [.17, -.04], [.14, -.075], [.055, -.075], [.04, -.045], [-.11, -.048]], .056, DARK);
  // coronha retrátil
  tube(g, -.21, .018, .021, .19, DARK);
  profile(g, [[-.23, .042], [-.38, .042], [-.39, -.12], [-.35, -.12], [-.3, -.035], [-.23, -.005]], .054, POLYMER);
  block(g, -.392, -.04, .014, .17, .058, BLACK);
  // cabo e carregador
  profile(g, [[-.09, -.045], [-.035, -.045], [-.082, -.17], [-.135, -.158]], .044, POLYMER);
  profile(g, [[.058, -.07], [.136, -.07], [.148, -.16], [.172, -.235], [.1, -.255], [.072, -.17]], .04, STEEL);
  for (const o of [.018, .045]) profile(g, [[.066 + o, -.085], [.073 + o, -.085], [.104 + o, -.232], [.097 + o, -.234]], .044, DARK);
  // guarda-mão com ranhuras e trilhos
  tube(g, .29, .015, .04, .24, POLYMER);
  for (let i = 0; i < 7; i++) tube(g, .195 + i * .032, .015, .044, .014, DARK);
  block(g, .13, .062, .54, .014, .028, DARK);
  for (let i = 0; i < 20; i++) block(g, -.115 + i * .026, .073, .012, .008, .032, STEEL);
  // cano, massa de mira em A e quebra-chama
  tube(g, .52, .015, .012, .24, STEEL);
  tube(g, .415, .015, .03, .016, DARK);
  profile(g, [[.45, .0], [.52, .0], [.492, .12], [.478, .12]], .018, DARK);
  for (const x of [-.012, .012]) block(g, .485, .125, .012, .024, .005, DARK, x);
  tube(g, .655, .015, .019, .055, BLACK);
  for (const u of [.64, .658, .676]) block(g, u, .015, .007, .012, .041, STEEL);
  // mira holográfica
  block(g, .02, .088, .1, .022, .044, DARK);
  for (const x of [-.024, .024]) block(g, .035, .122, .052, .056, .007, BLACK, x);
  block(g, .035, .153, .052, .008, .055, BLACK);
  add(g, new THREE.SphereGeometry(.004, 6, 4), 0xff3b30, 0, .12, -.04).material =
    new THREE.MeshBasicMaterial({ color: 0xff3b30 });
  // janela de ejeção e alavanca de manejo
  block(g, .045, .022, .085, .022, .065, BLACK);
  block(g, -.115, .052, .025, .014, .08, BLACK);
  triggerGuard(g, .005, -.045);
  rightHand(g, -.082, -.085, .044);
  leftHand(g, .28, -.03, .082);
  return g;
}

// Cilindro vazado (aberto nas pontas) com raios de trás e da frente, deitado para a frente.
// Vazado para nunca tampar a visão enquanto a câmera passa pelo eixo da luneta.
function hollow(group, u, y, rRear, rFront, length, color, x = 0) {
  const mesh = add(group, new THREE.CylinderGeometry(rRear, rFront, length, 20, 1, true), color, x, y, -u);
  mesh.rotation.x = Math.PI / 2;
  return mesh;
}

function scout() {
  const g = new THREE.Group();
  const SCOPE_Y = .145; // eixo da luneta = linha de visada (specs.scout.sightY)
  // coronha de madeira com comb, almofada de borracha e cabo emborrachado
  profile(g, [[-.43, -.12], [-.12, -.12], [-.08, -.035], [-.16, .018], [-.39, .012], [-.45, -.045]], .055, WOOD);
  profile(g, [[-.38, .012], [-.2, .018], [-.2, .04], [-.36, .034]], .05, WOOD_DARK);
  profile(g, [[-.43, -.12], [-.45, -.045], [-.474, -.045], [-.454, -.12]], .058, POLYMER);
  for (let i = 0; i < 3; i++) block(g, -.4 + i * .06, -.123, .035, .006, .05, DARK);
  profile(g, [[-.06, -.045], [.025, -.045], [-.015, -.19], [-.11, -.17]], .048, POLYMER);
  for (let i = 0; i < 4; i++) block(g, -.075 + i * .014, -.12 - i * .006, .006, .02, .052, BLACK);
  // receptor, janela de ejeção e carregador de 10 tiros
  profile(g, [[-.13, -.045], [.19, -.045], [.19, .035], [-.13, .035]], .06, STEEL);
  profile(g, [[-.11, .035], [.16, .035], [.14, .065], [-.1, .065]], .052, DARK);
  block(g, .03, .02, .07, .024, .063, BLACK);
  profile(g, [[.03, -.045], [.105, -.045], [.098, -.125], [.026, -.125]], .034, POLYMER);
  block(g, .062, -.128, .08, .008, .038, BLACK);
  // ferrolho e alavanca de manejo com bola
  tube(g, -.06, .05, .014, .16, STEEL);
  const handle = add(g, new THREE.CylinderGeometry(.006, .006, .075, 8), STEEL, .05, .036, .04);
  handle.rotation.z = -Math.PI / 2 - .35;
  add(g, new THREE.SphereGeometry(.012, 8, 6), POLYMER, .0855, .0225, .04);
  // cano pesado, massa de mira e quebra-chama com fendas
  tube(g, .27, .005, .018, .14, STEEL);
  tube(g, .41, .005, .012, .46, STEEL);
  block(g, .58, .03, .014, .024, .007, BLACK);
  tube(g, .655, .005, .017, .06, BLACK);
  for (const u of [.635, .655, .675]) {
    block(g, u, .005, .008, .004, .04, STEEL);
    block(g, u, .005, .008, .04, .004, STEEL);
  }
  // guarda-mão de madeira sob o cano
  profile(g, [[.1, -.048], [.43, -.04], [.43, .0], [.1, .0]], .05, WOOD_DARK);
  block(g, .43, -.02, .014, .05, .054, DARK);
  // luneta: tubo, campânulas, anel de zoom, torres e fixações
  hollow(g, .03, SCOPE_Y, .033, .033, .22, DARK);
  hollow(g, -.115, SCOPE_Y, .043, .033, .05, BLACK);
  hollow(g, .185, SCOPE_Y, .033, .05, .08, BLACK);
  hollow(g, -.072, SCOPE_Y, .038, .038, .02, BLACK);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(.047, 20), new THREE.MeshBasicMaterial({ color: 0x1b3a5c }));
  lens.position.set(0, SCOPE_Y, -.222);
  lens.rotation.y = Math.PI;
  g.add(lens);
  for (const u of [-.04, .11]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(.036, .006, 8, 24), mat(STEEL));
    ring.position.set(0, SCOPE_Y, -u);
    g.add(ring);
    block(g, u, .098, .03, .05, .026, STEEL);
  }
  add(g, new THREE.CylinderGeometry(.013, .013, .032, 10), STEEL, 0, SCOPE_Y + .045, -.05);
  const turret = add(g, new THREE.CylinderGeometry(.013, .013, .032, 10), STEEL, .049, SCOPE_Y, -.05);
  turret.rotation.z = Math.PI / 2;
  block(g, .03, .072, .12, .018, .075, DARK);
  block(g, .12, .07, .09, .018, .07, DARK);
  tube(g, -.045, .005, .018, .09, SILVER_DARK, .045).rotation.set(0, 0, Math.PI / 2);
  triggerGuard(g, .0, -.045);
  rightHand(g, -.075, -.085, .045);
  leftHand(g, .31, -.025, .06);
  return g;
}

const builders = { knife, pistol, deagle, ak47, m4a1, scout };
const props = new Map();
const poses = {
  knife: [.2, -.2, -.48],
  pistol: [.21, -.17, -.6],
  deagle: [.22, -.175, -.64],
  ak47: [.22, -.2, -.68],
  m4a1: [.22, -.22, -.68],
  scout: [.22, -.2, -.7]
};
// Pontos usados na mira e no clarão: altura da linha de visada, distância ao
// mirar, ponta do cano [y, u]
const specs = {
  knife: { sightY: .02, aimZ: -.4, muzzle: [.02, .45] },
  pistol: { sightY: .088, aimZ: -.5, muzzle: [.036, .28] },
  deagle: { sightY: .111, aimZ: -.55, muzzle: [.056, .37] },
  ak47: { sightY: .096, aimZ: -.6, muzzle: [.005, .72] },
  m4a1: { sightY: .12, aimZ: -.6, muzzle: [.005, .71] },
  scout: { sightY: .145, aimZ: -.66, muzzle: [.005, .7] }
};

function muzzleFlash([y, u]) {
  const material = new THREE.MeshBasicMaterial({
    color: 0xffc457, transparent: true, opacity: .9, depthWrite: false, blending: THREE.AdditiveBlending
  });
  const flash = new THREE.Group();
  for (const [sx, sy] of [[.11, .028], [.028, .11], [.052, .052]]) {
    flash.add(new THREE.Mesh(new THREE.BoxGeometry(sx, sy, .012), material));
  }
  flash.position.set(0, y, -u);
  flash.visible = false;
  return flash;
}

const cache = new Map();

export function createWeaponModel(type) {
  const key = builders[type] ? type : 'pistol';
  if (!cache.has(key)) {
    const model = builders[key]();
    const spec = specs[key];
    const flash = muzzleFlash(spec.muzzle);
    model.add(flash);
    model.userData = { flash, hip: poses[key], aim: [0, -spec.sightY, spec.aimZ] };
    model.position.set(...poses[key]);
    model.rotation.set(.03, .24, 0);
    cache.set(key, model);
  }
  return cache.get(key);
}

// Arma sem as mãos, para a mão dos bonecos. Não intercepta tiros.
export function createWeaponProp(type) {
  const key = builders[type] ? type : 'pistol';
  if (!props.has(key)) {
    const model = builders[key]();
    for (const mesh of [...model.children]) if (mesh.userData.hand) model.remove(mesh);
    props.set(key, model);
  }
  const copy = props.get(key).clone();
  copy.traverse((object) => { object.raycast = () => {}; });
  return copy;
}
