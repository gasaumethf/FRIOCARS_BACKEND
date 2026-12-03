// Aprendizaje basado en casos (k vecinos más cercanos).
// "Aprende" cada vez que un técnico confirma o corrige un diagnóstico:
// ese caso pasa a formar parte de la memoria usada en las siguientes consultas.
import { readFileSync } from 'fs';
import { relacionCompresion, BASE } from './motor.js';

export const CASOS_BASE = JSON.parse(readFileSync(new URL('./casos_base.json', import.meta.url), 'utf8'))
    .map(c => ({
        presion_alta: c.presion_alta_psi,
        presion_baja: c.presion_baja_psi,
        temp_evaporador: c.temp_evaporador_c,
        temp_ambiente: c.temp_ambiente_c,
        diagnostico: c.diagnostico,
        origen: 'simulado',
    }));

const K = 5;
const PESO_CONFIRMADO = 2; // un caso real confirmado pesa más que uno simulado

const vector = c => [
    c.presion_alta,
    c.presion_baja,
    relacionCompresion(c.presion_alta, c.presion_baja),
    c.temp_evaporador,
    c.temp_ambiente,
];

export function predecir(lectura, casos) {
    // Normalización (media 0, desviación 1) para que ninguna variable domine
    const m = casos.map(vector);
    const media = m[0].map((_, j) => m.reduce((s, f) => s + f[j], 0) / m.length);
    const desv = m[0].map((_, j) =>
        Math.sqrt(m.reduce((s, f) => s + (f[j] - media[j]) ** 2, 0) / m.length) || 1);
    const z = v => v.map((x, j) => (x - media[j]) / desv[j]);
    const q = z(vector(lectura));

    const vecinos = casos
        .map((c, i) => ({ c, d: Math.hypot(...z(m[i]).map((x, j) => x - q[j])) }))
        .sort((a, b) => a.d - b.d)
        .slice(0, K);

    const votos = {};
    for (const { c, d } of vecinos) {
        const peso = (c.origen === 'confirmado' ? PESO_CONFIRMADO : 1) / (d + 0.1);
        votos[c.diagnostico] = (votos[c.diagnostico] || 0) + peso;
    }
    const total = Object.values(votos).reduce((a, b) => a + b, 0);
    const [diagnostico, valor] = Object.entries(votos).sort((a, b) => b[1] - a[1])[0];

    return {
        diagnostico,
        confirmados_a_favor: vecinos.filter(v => v.c.origen === 'confirmado' && v.c.diagnostico === diagnostico).length,
        confianza: Math.round((valor / total) * 100),
        casos_en_memoria: casos.length,
        casos_confirmados: casos.filter(c => c.origen === 'confirmado').length,
    };
}

// Decisión final: mandan las reglas, salvo que no concluyan o que la
// experiencia confirmada por los técnicos las contradiga con fuerza.
export function decidir(reglas, aprendido, lectura) {
    let fuente = 'reglas';
    if (reglas.diagnostico === 'NO_CONCLUYENTE') fuente = 'casos';
    else if (aprendido.diagnostico !== reglas.diagnostico
        && aprendido.confirmados_a_favor >= 3 && aprendido.confianza >= 70) fuente = 'experiencia';

    if (fuente === 'reglas')
        return { fuente, diagnostico: reglas.diagnostico, urgencia: reglas.urgencia };

    const { diagnostico } = aprendido;
    let { urgencia } = BASE.diagnosticos.find(r => r.diagnostico === diagnostico);
    if (lectura.presion_alta >= 350) urgencia = 'ALTA';
    return { fuente, diagnostico, urgencia };
}
