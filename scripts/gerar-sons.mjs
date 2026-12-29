// Gera os efeitos sonoros em public/sounds (sintetizados, sem arquivos de terceiros).
// Rodar: node scripts/gerar-sons.mjs
import { mkdirSync, writeFileSync } from 'fs';
const RATE = 22050;
const out = new URL('../public/sounds/', import.meta.url);
mkdirSync(out, { recursive: true });

let seed = 1;
const noise = () => ((seed = (seed * 48271) % 2147483647) / 2147483647) * 2 - 1;

function save(name, seconds, sample) {
  const data = Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => sample(i / RATE));
  const peak = data.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-6);
  const wav = Buffer.alloc(44 + data.length * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + data.length * 2, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(RATE, 24); wav.writeUInt32LE(RATE * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(data.length * 2, 40);
  data.forEach((v, i) => wav.writeInt16LE(Math.round(v / peak * .9 * 32767), 44 + i * 2));
  writeFileSync(new URL(`${name}.wav`, out), wav);
}

// Tiro: estalo de ruído + corpo grave que cai de tom
function shot(name, length, decay, thump, smooth) {
  let low = 0;
  save(name, length, (t) => {
    low += (noise() - low) * smooth;
    const crack = noise() * Math.exp(-t * 160);
    const body = low * Math.exp(-t * decay) * 1.8;
    const bass = Math.sin(2 * Math.PI * thump * t * Math.exp(-t * 4)) * Math.exp(-t * decay * .8);
    return Math.tanh((crack + body + bass * .9) * 1.6);
  });
}
shot('pistol', .35, 22, 150, .45);
shot('deagle', .6, 11, 95, .3);
shot('ak47', .42, 17, 115, .38);
shot('m4a1', .34, 22, 170, .55);
shot('scout', .9, 7, 80, .35);
shot('explosion', 1.6, 3.2, 55, .09);

// Cliques metálicos curtos
const click = (t, at, freq) => t < at ? 0 : (noise() * .5 + Math.sin(2 * Math.PI * freq * (t - at))) * Math.exp(-(t - at) * 110);
save('reload', 1.1, (t) => click(t, .05, 1400) + click(t, .5, 900) * 1.2 + click(t, .85, 1900) + click(t, .93, 1200));
save('dryFirePistol', .12, (t) => click(t, 0, 2100));
save('dryFireRifle', .14, (t) => click(t, 0, 1500));
save('throw', .3, (t) => click(t, 0, 2600) * .6 + noise() * Math.sin(Math.PI * t / .3) * .12);
save('streak', .5, (t) => Math.sin(2 * Math.PI * (t < .15 ? 660 : t < .3 ? 880 : 1175) * t) * Math.min(1, (.5 - t) * 6) * .6);
