// Layout da arena, usado pelo jogo (visual e colisão) e pelo servidor (renascimento).
// Cada bloco: [tipo, x, z, largura (x), profundidade (z), altura, base opcional]
const mirrored = [];
// Descreve um canto da arena e espelha nos quatro
function four(type, x, z, w, d, h, base) {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) mirrored.push([type, x * sx, z * sz, w, d, h, base]);
}

four('brick', 5.5, 11, 6, .8, 2.8);        // muros que formam os corredores
four('brick', 13.5, 5.5, .8, 5, 2.8);
four('concrete', 17.5, 13.5, 4, .8, 2.8);  // abrigos nos cantos
four('concrete', 15.9, 15.4, .8, 3, 2.8);
four('crate', 4.2, 4.2, 1.3, 1.3, .9);     // caixas em que dá para subir
four('crate', 11, 17, 1.4, 1.4, .9);
four('crate', 19, 7, 1.4, 1.4, 1.8);
four('crate', 19, 5.6, 1.4, 1.4, .9);
four('barrier', 9, 7.5, 2.6, .6, 1.05);    // muretas para se abaixar atrás

export const BLOCKS = [
  ...mirrored,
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

export const WALLS = [
  ['concrete', 0, -22, 46, 1, 5],
  ['concrete', 0, 22, 46, 1, 5],
  ['concrete', -23, 0, 1, 45, 5],
  ['concrete', 23, 0, 1, 45, 5]
];

export const SPAWNS = [
  [-20, -19], [20, -19], [-20, 19], [20, 19],
  [-20, 0], [20, 0], [-7, -19.5], [7, 19.5],
  [7, -19.5], [-7, 19.5], [0, -7], [0, 7]
];
