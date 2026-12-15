import * as THREE from 'three';
import { createWeaponProp } from './weapons.js';

// Boneco dos outros jogadores. A frente é -z e os pés ficam em y = 0.

const materials = new Map();
function mat(color) {
  if (!materials.has(color)) materials.set(color, new THREE.MeshLambertMaterial({ color, flatShading: true }));
  return materials.get(color);
}

const UNIFORMS = [0x3d6d8f, 0x8f4a3d, 0x5d7a3a, 0x7a5a8c, 0x9a7b35, 0x3c7f76];
export const TEAM_COLORS = { A: 0x2f63b8, B: 0xd0702a };
const TEAM_CSS = { A: '#6fa3ff', B: '#ffa861' };
const SKIN = 0xc39a78;
const PANTS = 0x4a4a3e;
const VEST = 0x2c302b;
const BOOT = 0x1d1b19;
const GLOVE = 0x24261f;

function part(parent, w, h, d, color, x, y, z, isHead = false) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
  mesh.position.set(x, y, z);
  if (isHead) mesh.userData.head = true;
  parent.add(mesh);
  return mesh;
}

// Osso entre dois pontos (braços)
function limb(parent, from, to, thickness, color) {
  const a = new THREE.Vector3(...from);
  const b = new THREE.Vector3(...to);
  const mesh = part(parent, thickness, a.distanceTo(b) + thickness * .5, thickness, color, 0, 0, 0);
  mesh.position.copy(a).add(b).multiplyScalar(.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
}

function leg(root, x) {
  const hip = new THREE.Group();
  hip.position.set(x, .9, 0);
  part(hip, .21, .46, .23, PANTS, 0, -.23, 0);
  part(hip, .18, .36, .2, PANTS, 0, -.61, 0);
  part(hip, .21, .13, .31, BOOT, 0, -.835, -.045);
  part(hip, .2, .1, .04, VEST, 0, -.46, -.12); // joelheira
  root.add(hip);
  return hip;
}

function arms(root, color, right, left, rightElbow, leftElbow) {
  const group = new THREE.Group();
  for (const [shoulder, elbow, hand] of [[[.31, 1.47, 0], rightElbow, right], [[-.31, 1.47, 0], leftElbow, left]]) {
    limb(group, shoulder, elbow, .14, color);
    limb(group, elbow, hand, .11, color);
    part(group, .1, .11, .11, GLOVE, ...hand);
  }
  root.add(group);
  return group;
}

export function createPlayerModel(id) {
  const uniform = UNIFORMS[[...id].reduce((sum, c) => sum + c.charCodeAt(0), 0) % UNIFORMS.length];
  const root = new THREE.Group();
  const uniformMaterial = mat(uniform);
  const legs = [leg(root, -.13), leg(root, .13)];

  part(root, .46, .16, .27, PANTS, 0, .93, 0);
  part(root, .47, .05, .29, BOOT, 0, 1.02, 0); // cinto
  part(root, .5, .52, .27, uniform, 0, 1.29, 0);
  part(root, .43, .38, .35, VEST, 0, 1.28, 0); // colete
  for (const x of [-.13, 0, .13]) part(root, .1, .14, .06, PANTS, x, 1.16, -.2); // bolsos
  part(root, .34, .36, .14, VEST, 0, 1.3, .23); // mochila
  for (const x of [-.31, .31]) part(root, .17, .15, .22, uniform, x, 1.47, 0);

  part(root, .13, .08, .13, SKIN, 0, 1.57, 0, true);
  part(root, .27, .27, .27, SKIN, 0, 1.73, 0, true);
  for (const x of [-.065, .065]) part(root, .045, .035, .012, BOOT, x, 1.75, -.14, true);
  part(root, .32, .13, .33, uniform, 0, 1.885, .005, true); // capacete
  part(root, .34, .035, .37, VEST, 0, 1.825, -.005, true);

  const rifleArms = arms(root, uniform, [.12, 1.23, -.31], [.08, 1.27, -.62], [.37, 1.2, -.04], [-.27, 1.19, -.34]);
  const pistolArms = arms(root, uniform, [.1, 1.33, -.47], [.02, 1.31, -.47], [.33, 1.27, -.22], [-.25, 1.25, -.22]);

  const uniformMeshes = [];
  root.traverse((object) => { if (object.material === uniformMaterial) uniformMeshes.push(object); });
  root.userData = { playerId: id, legs, rifleArms, pistolArms, gun: null, weaponType: null, phase: 0, swing: 0,
    uniform, uniformMeshes, team: undefined, tag: null };
  setPlayerWeapon(root, 'pistol');
  return root;
}

export function setPlayerWeapon(root, type) {
  const data = root.userData;
  if (data.weaponType === type) return;
  data.weaponType = type;
  const rifle = type === 'ak47' || type === 'm4a1' || type === 'scout';
  data.rifleArms.visible = rifle;
  data.pistolArms.visible = !rifle;
  if (data.gun) root.remove(data.gun);
  data.gun = createWeaponProp(type);
  data.gun.position.set(.1, rifle ? 1.32 : 1.42, rifle ? -.35 : -.51);
  root.add(data.gun);
}

// Nome do jogador desenhado num sprite (só aparece sobre aliados)
function nameTag(name, color) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.font = 'bold 30px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 6;
  ctx.strokeStyle = 'rgba(0,0,0,.75)';
  ctx.strokeText(name, 128, 26);
  ctx.fillStyle = color;
  ctx.fillText(name, 128, 26);
  ctx.beginPath(); // setinha apontando para baixo
  ctx.moveTo(116, 46);
  ctx.lineTo(140, 46);
  ctx.lineTo(128, 60);
  ctx.fill();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true }));
  sprite.scale.set(.3, .075, 1);
  sprite.material.sizeAttenuation = false;
  sprite.position.y = 2.3;
  sprite.renderOrder = 10;
  sprite.raycast = () => {}; // não intercepta tiros
  return sprite;
}

// team: 'A', 'B' ou null (todos contra todos). friendly: mostra o nome em cima.
export function setPlayerTeam(root, team, name, friendly) {
  const data = root.userData;
  if (data.team !== team) {
    data.team = team;
    const material = mat(team ? TEAM_COLORS[team] : data.uniform);
    for (const mesh of data.uniformMeshes) mesh.material = material;
    if (data.tag) {
      root.remove(data.tag);
      data.tag.material.map.dispose();
      data.tag = null;
    }
    if (team) {
      data.tag = nameTag(name, TEAM_CSS[team]);
      root.add(data.tag);
    }
  }
  if (data.tag) data.tag.visible = friendly;
}

// Aproxima o boneco da posição recebida do servidor e anima a caminhada
export function animatePlayer(root, target, dt) {
  const data = root.userData;
  const dx = target.x - root.position.x;
  const dz = target.z - root.position.z;
  const far = Math.hypot(dx, dz) > 4; // renascimento: não desliza pelo mapa
  const blend = far ? 1 : Math.min(1, dt * 16);
  root.position.x += dx * blend;
  root.position.z += dz * blend;
  root.position.y += (target.y - root.position.y) * blend;
  const turn = Math.atan2(Math.sin(target.yaw - root.rotation.y), Math.cos(target.yaw - root.rotation.y));
  root.rotation.y += turn * blend;

  const step = far ? 0 : Math.hypot(dx, dz) * blend;
  const walking = step > dt * .6 ? 1 : 0;
  data.swing += (walking - data.swing) * Math.min(1, dt * 10);
  data.phase += step * 4.2;
  const angle = Math.sin(data.phase) * .65 * data.swing;
  data.legs[0].rotation.x = angle;
  data.legs[1].rotation.x = -angle;
}
