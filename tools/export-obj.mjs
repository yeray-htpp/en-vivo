// Genera assets/models/otafuku.obj a partir de la máscara paramétrica.
// Uso:  node tools/export-obj.mjs
import { writeFileSync } from 'node:fs';
import { maskData, toOBJ } from '../js/mask.js';

const obj = toOBJ(maskData('otafuku'), 'otafuku');
writeFileSync(new URL('../assets/models/otafuku.obj', import.meta.url), obj);
console.log('otafuku.obj escrito:', obj.split('\n').length, 'líneas');
