// Layouts dos mapas, compartilhado pelo cliente (visual/colisão) e servidor (tiros, bots e renascimento).
// Cada bloco: [tipo, x, z, largura, profundidade, altura, base opcional].
function mirror(list) {
  return (type, x, z, w, d, h, base) => {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) list.push([type, x * sx, z * sz, w, d, h, base]);
  };
}
function bothX(list) {
  return (type, x, z, w, d, h, base) => {
    for (const sx of [-1, 1]) list.push([type, x * sx, z, w, d, h, base]);
  };
}

// ---------- Arena ----------
const arena = [];
let four = mirror(arena);
four('brick', 5.5, 11, 6, .8, 2.8);
four('brick', 13.5, 5.5, .8, 5, 2.8);
four('concrete', 17.5, 13.5, 4, .8, 2.8);
four('concrete', 15.9, 15.4, .8, 3, 2.8);
four('crate', 4.2, 4.2, 1.3, 1.3, .9);
four('crate', 11, 17, 1.4, 1.4, .9);
four('crate', 19, 7, 1.4, 1.4, 1.8);
four('crate', 19, 5.6, 1.4, 1.4, .9);
four('barrier', 9, 7.5, 2.6, .6, 1.05);

const ARENA_BLOCKS = [
  ...arena,
  ['brick', 0, 0, 3.4, 3.4, 2.4],
  ['containerRed', -9, 0, 2.4, 5.4, 2.4],
  ['containerBlue', 9, 0, 2.4, 5.4, 2.4],
  ['containerGreen', 0, -17, 5.4, 2.4, 2.4],
  ['containerGreen', 0, 17, 5.4, 2.4, 2.4],
  ['crate', -9, 3.4, 1.4, 1.4, .9],
  ['crate', 9, -3.4, 1.4, 1.4, .9],
  ['crate', 3.4, -17, 1.4, 1.4, .9],
  ['crate', -3.4, 17, 1.4, 1.4, .9],
  ['barrier', -17.5, 0, .6, 3.4, 1.05],
  ['barrier', 17.5, 0, .6, 3.4, 1.05]
];

// ---------- Vila do Deserto ----------
const village = [];
four = mirror(village);
four('sandstone', 10, 10, 6, 6, 3.2);
four('sandstone', 17.5, 4.5, 5, .8, 2.8);
four('crate', 6.2, 10, 1.4, 1.4, .9);
four('crate', 16, 16, 1.4, 1.4, 1.8);
four('crate', 16, 17.4, 1.4, 1.4, .9);
four('sandbag', 3.5, 16, 2.6, .6, 1.05);
four('sandbag', 4.5, 3.5, .6, 2.6, 1.05);

const VILLAGE_BLOCKS = [
  ...village,
  ['stone', 0, 0, 2.6, 2.6, 1.05],
  ['sandstone', 0, -11, 7, .8, 2.8],
  ['sandstone', 0, 11, 7, .8, 2.8],
  ['sandstone', -12.5, 0, .8, 5, 2.8],
  ['sandstone', 12.5, 0, .8, 5, 2.8],
  ['containerRed', 0, -18, 2.4, 4, 2.4],
  ['containerBlue', 0, 18, 2.4, 4, 2.4]
];

// ---------- Distrito Industrial ----------
const industrial = [];
four = mirror(industrial);
const xPair = bothX(industrial);
four('metal', 8.5, 5.5, .75, 10, 4.2);
xPair('warehouse', 13.2, 0, 5.4, 9.5, 5.2);
four('concrete', 5.2, 11.5, 5.8, .8, 2.8);
four('barrier', 3.3, 15, 3.2, .65, 1.05);
four('crate', 4.1, 5.2, 1.5, 1.5, 1.2);
four('crate', 17.2, 9.2, 1.5, 1.5, 1.2);
four('sandbag', 17.5, 16, 2.8, .65, 1.05);
four('metal', 18.8, 4.8, .7, 3.8, 2.4);

const INDUSTRIAL_BLOCKS = [
  ...industrial,
  ['warehouse', 0, 0, 4.8, 6.2, 4.6],
  ['metal', 0, -9.2, 6.8, .7, 3.2],
  ['metal', 0, 9.2, 6.8, .7, 3.2],
  ['containerRed', -3.2, -3.8, 2.2, 4.8, 2.4],
  ['containerBlue', 3.2, 3.8, 2.2, 4.8, 2.4],
  ['crate', -3.2, 4.2, 1.4, 1.4, 1.1],
  ['crate', 3.2, -4.2, 1.4, 1.4, 1.1],
  ['barrier', -17.5, 0, .65, 4.2, 1.05],
  ['barrier', 17.5, 0, .65, 4.2, 1.05],
  ['warning', -12.5, -10.5, 2.2, .35, 1.8],
  ['warning', 12.5, 10.5, 2.2, .35, 1.8]
];

// ---------- Oásis do Canyon ----------
// Mapa tático desértico autoral: rota longa pelo lado norte, controle de meio
// e duas áreas de objetivo conectadas por rotas curtas e passagens com cobertura.
const oasis = [];
four = mirror(oasis);
const oasisX = bothX(oasis);

// Ruas externas e paredes de pedra formando corredores com ângulos variados.
four('sandstone', 8.2, 15.2, .8, 9.5, 3.4);
four('sandstone', 15.8, 8.8, 7.2, .8, 3.4);
four('stone', 19.2, 14.8, .8, 5.8, 2.8);
four('sandstone', 5.2, 20, 5.8, .8, 2.8);

// Coberturas e pequenas construções nas rotas laterais.
four('sandstone', 12.2, 3.8, 4.8, .8, 3.1);
four('stone', 17.2, 3.2, .8, 4.2, 2.5);
four('crate', 5.1, 6.2, 1.4, 1.4, 1.1);
four('crate', 10.2, 10.8, 1.5, 1.5, 1.3);
four('sandbag', 3.5, 13.4, 2.8, .65, 1.05);
four('sandbag', 17.5, 19, 2.8, .65, 1.05);

// Rota longa com pequenas quebras de linha de visão e posições de disputa.
oasisX('sandstone', 6.2, -14.2, .8, 8.5, 3.2);
oasisX('stone', 12.8, -18.2, 5.5, .8, 2.8);
oasisX('crate', 3.2, -17, 1.5, 1.5, 1.2);
oasisX('sandbag', 9.8, -10.2, 2.8, .65, 1.05);

// Meio do mapa: praça aberta, muro baixo e duas coberturas para disputa.
// Vila orgânica do canyon: ruas sinuosas, quarteirões irregulares e pátios.
const OASIS_BLOCKS = [
  // Bairro alto a noroeste: casas com pátios internos e vielas.
  ['sandstone', -15, -15, 8, 1, 4], ['sandstone', -19, -11, 1, 8, 4],
  ['sandstone', -11, -11, 1, 8, 4], ['sandstone', -15, -7, 8, 1, 4],
  ['stone', -15, -15, 8.5, 1.15, .35, 4],
  ['sandstone', -4, -17, 7, 1, 3.6], ['sandstone', -7, -13, 1, 7, 3.6],
  ['sandstone', 0, -14, 1, 5, 3.6],
  ['sandstone', -5, -10, 6, 1, 3.6],
  // Mercado central: praça aberta, arcadas laterais e barracas.
  ['sandstone', 5, -5, 1, 10, 3.8], ['sandstone', 12, -8, 1, 7, 3.8],
  ['sandstone', 8.5, -11, 7, 1, 3.8],
  ['stone', 8.5, -5, 7, .7, 1.4],
  ['crate', 7, -2, 1.2, 1.2, 1.1], ['crate', 10, -1, 1.2, 1.2, .8],
  ['sandbag', 2, -1, 3, .65, 1], ['sandbag', 15, -3, 3, .65, 1],
  // Bairro sul: casas desencontradas, pátio e passagens estreitas.
  ['sandstone', -16, 8, 9, 1, 4], ['sandstone', -20, 13, 1, 9, 4],
  ['sandstone', -12, 15, 1, 5, 4], ['stone', -16, 3, 7, 1, 3],
  ['sandstone', -5, 12, 7, 1, 3.4], ['sandstone', -8, 17, 1, 9, 3.4],
  ['sandstone', 0, 16, 1, 7, 3.4],
  // Ruínas escalonadas no lado leste, ligadas por vielas.
  ['sandstone', 16, 8, 8, 1, 4], ['sandstone', 20, 13, 1, 9, 4],
  ['stone', 12, 16, 5, 1, 2.8], ['sandstone', 15, 20, 7, 1, 3.5],
  ['stone', 7, 13, 1, 5, 2.4],
  // Paredões naturais e contrafortes formando perímetro irregular, sem arena quadrada.
  ['stone', -24, -19, 12, 3, 8], ['stone', -21, 1, 3, 18, 9],
  ['stone', -24, 22, 12, 3, 8], ['stone', -5, 25, 24, 3, 10],
  ['stone', 20, 22, 10, 3, 9], ['stone', 25, 4, 3, 18, 10],
  ['stone', 23, -17, 7, 3, 9], ['stone', 5, -25, 30, 3, 10],
  ['stone', -18, -25, 10, 3, 8],
  // Rochas, muretas e coberturas que quebram linhas de tiro sem bloquear as ruas.
  ['stone', -3, 3, 2.8, 2.2, 1.5], ['stone', 4, 8, 2.2, 3, 1.4],
  ['stone', 17, -1, 3, 2, 1.6], ['sandbag', -3, -3, 3, .65, 1],
  ['sandbag', 18, 17, 3, .65, 1], ['crate', -10, 5, 1.3, 1.3, 1.2],
  ['crate', 3, 19, 1.3, 1.3, .9]
];

export const WALLS = [
  ['concrete', 0, -22, 46, 1, 5],
  ['concrete', 0, 22, 46, 1, 5],
  ['concrete', -23, 0, 1, 45, 5],
  ['concrete', 23, 0, 1, 45, 5]
];

const SPAWNS = [
  [-20, -19], [20, -19], [-20, 19], [20, 19],
  [-20, 0], [20, 0], [-7, -19.5], [7, 19.5],
  [7, -19.5], [-7, 19.5], [0, -7], [0, 7]
];

const INDUSTRIAL_SPAWNS = [
  [-18, -18], [-12, -18], [-6, -18], [6, -18], [12, -18], [18, -18],
  [-18, 18], [-12, 18], [-6, 18], [6, 18], [12, 18], [18, 18],
  [-20, 0], [20, 0]
];

const OASIS_SPAWNS = [
  [-19, -18], [-19, -13], [-19, -8], [-19, 8], [-19, 13], [-19, 18],
  [19, -18], [19, -13], [19, -8], [19, 8], [19, 13], [19, 18],
  [-16, 0], [16, 0]
];

// ---------- Praça Domingos José Martins (Praça da Biquinha) ----------
// Cenário inspirado na praça histórica do Centro: fonte coberta de madeira,
// roda d'água, bica, bancos, jardins e caminhos de pedra.
const plazaBlocks = [
  // Caminhos principais e calçamento irregular da praça.
  ['paving', 0, 0, 6, 42, .14, -.12],
  ['paving', 0, 0, 42, 6, .14, -.12],
  ['paving', -12, 0, 3.2, 30, .14, -.12],
  ['paving', 12, 0, 3.2, 30, .14, -.12],
  ['paving', 0, -12, 26, 2.8, .14, -.12],
  ['paving', 0, 12, 26, 2.8, .14, -.12],

  // Jardins e canteiros nas laterais, deixando rotas abertas para combate.
  ['flowerbed', -7, -8, 6.5, 5.5, .38, 0],
  ['flowerbed', 7, -8, 6.5, 5.5, .38, 0],
  ['flowerbed', -7, 8, 6.5, 5.5, .38, 0],
  ['flowerbed', 7, 8, 6.5, 5.5, .38, 0],
  ['grass', -7, -8, 5.8, 4.8, .08, .03],
  ['grass', 7, -8, 5.8, 4.8, .08, .03],
  ['grass', -7, 8, 5.8, 4.8, .08, .03],
  ['grass', 7, 8, 5.8, 4.8, .08, .03],

  // Fonte histórica central: tanque de alvenaria avermelhada e água.
  ['stone', 0, -1.75, 5.8, .42, .72],
  ['stone', 0, 1.75, 5.8, .42, .72],
  ['stone', -2.7, 0, .42, 3.1, .72],
  ['stone', 2.7, 0, .42, 3.1, .72],
  ['water', 0, 0, 5.2, 2.8, .10, .58],
  // Estrutura de madeira que cobre a bica.
  ['wood', 0, 0, 3.8, .22, 2.5, .72],
  ['wood', -1.7, 0, .22, 2.8, 2.5, .72],
  ['wood', 1.7, 0, .22, 2.8, 2.5, .72],
  ['wood', 0, -1.25, 3.8, .22, .22, 3.05],
  ['wood', 0, 1.25, 3.8, .22, .22, 3.05],
  ['roof', 0, 0, 4.8, 3.8, .35, 3.15],
  // Bica frontal e roda d'água estilizada com eixo e raios.
  ['iron', 0, 1.55, .18, .18, 1.15, .95],
  ['wood', 2.15, 0, .18, .18, 1.9, 1.0],
  ['wood', 2.15, 0, 1.55, .14, .14, 1.9],
  ['wood', 2.15, 0, .14, .14, 1.55, 1.9],
  ['wood', 2.15, 0, 1.1, .14, .14, 1.9],
  ['wood', 2.15, 0, .14, .14, 1.1, 1.9],

  // Bancos de praça, floreiras e pequenos canteiros periféricos.
  ['wood', -16, 8, 2.4, .65, .58],
  ['wood', 16, -8, 2.4, .65, .58],
  ['wood', -16, -9, 2.4, .65, .58],
  ['wood', 16, 9, 2.4, .65, .58],
  ['flowerbed', -17, 0, 3.2, 4.2, .42],
  ['flowerbed', 17, 0, 3.2, 4.2, .42],
  ['iron', -18, 0, .2, .2, 3.4],
  ['iron', 18, 0, .2, .2, 3.4],
  ['iron', 0, 18, .2, .2, 3.4],

  // Construções baixas e muros do entorno, com entradas largas.
  ['plaster', -21, 0, .6, 42, 2.5],
  ['plaster', 21, 0, .6, 42, 2.5],
  ['plaster', 0, 21, 42, .6, 2.5],
  ['plaster', -15, -21, 12, .6, 2.5],
  ['plaster', 9, -21, 18, .6, 2.5],
  // Coberturas baixas para criar rotas alternativas e proteção.
  ['stone', -14, -14, 4.5, 1.0, 1.2],
  ['stone', 14, 14, 4.5, 1.0, 1.2],
  ['wood', -14, 14, 2.4, .65, .9],
  ['wood', 14, -14, 2.4, .65, .9]
];
const PLAZA_SPAWNS = [
  [-18, -15], [18, -15], [-18, 15], [18, 15],
  [-18, 7], [18, -7], [-7, 18], [7, 18],
  [-7, -4], [7, 4], [-17, -4], [17, 4]
];

export const MAPS = {
  arena: { name: 'Arena', blocks: ARENA_BLOCKS, spawns: SPAWNS, sky: 0x91a0a4, ground: '#8b8570' },
  vila: { name: 'Vila do Deserto', blocks: VILLAGE_BLOCKS, spawns: SPAWNS, sky: 0xd8c29a, ground: '#c4a46c' },
  distrito: { name: 'Distrito Industrial', blocks: INDUSTRIAL_BLOCKS, spawns: INDUSTRIAL_SPAWNS, sky: 0x9aa6aa, ground: '#62645f' },

  pracinha: { name: 'Praça da Biquinha', blocks: plazaBlocks, walls: [], spawns: PLAZA_SPAWNS, sky: 0x9fb4c0, ground: '#66845a' },
  oasis: { name: 'Oásis do Canyon', blocks: OASIS_BLOCKS, walls: [], spawns: OASIS_SPAWNS, sky: 0xd9b982, ground: '#b99562' }
};
export const DEFAULT_MAP = 'arena';
