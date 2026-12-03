// Ejecuta: node scripts/evaluar.js
import { inferir } from '../src/ia/motor.js';
import { predecir, CASOS_BASE } from '../src/ia/aprendizaje.js';

function evaluar(nombre, clasificar) {
    const clases = {};
    const errores = {};
    let aciertos = 0;
    CASOS_BASE.forEach((c, i) => {
        const p = clasificar(c, i);
        clases[c.diagnostico] ??= { total: 0, aciertos: 0 };
        clases[c.diagnostico].total++;
        if (p === c.diagnostico) { aciertos++; clases[c.diagnostico].aciertos++; }
        else errores[`${c.diagnostico} -> ${p}`] = (errores[`${c.diagnostico} -> ${p}`] || 0) + 1;
    });
    console.log(`\n== ${nombre}: ${aciertos}/${CASOS_BASE.length} (${(100 * aciertos / CASOS_BASE.length).toFixed(1)} %)`);
    console.table(clases);
    console.log('Errores:', errores);
}

evaluar('Reglas', c => inferir(c).diagnostico);
// Dejar uno fuera: el caso evaluado nunca está en la memoria
evaluar('k-NN (dejar uno fuera)', (c, i) => predecir(c, CASOS_BASE.filter((_, j) => j !== i)).diagnostico);
