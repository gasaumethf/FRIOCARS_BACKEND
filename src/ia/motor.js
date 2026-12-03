// Motor de inferencia con encadenamiento hacia adelante.
// El conocimiento vive en reglas.json; aquí no hay ningún diagnóstico escrito.
import { readFileSync } from 'fs';

export const BASE = JSON.parse(readFileSync(new URL('./reglas.json', import.meta.url), 'utf8'));

const OPERADORES = {
    '<': (a, b) => a < b,
    '<=': (a, b) => a <= b,
    '>': (a, b) => a > b,
    '>=': (a, b) => a >= b,
};

export const relacionCompresion = (alta, baja) =>
    Math.round(((alta + 14.7) / (baja + 14.7)) * 100) / 100;

export function inferir({ presion_alta, presion_baja, temp_evaporador, temp_ambiente }) {
    const datos = {
        presion_alta,
        presion_baja,
        temp_evaporador,
        relacion_compresion: relacionCompresion(presion_alta, presion_baja),
        // Rango esperado del lado de alta según la temperatura ambiente
        alta_min: 5 * temp_ambiente + 30,
        alta_max: 8 * temp_ambiente + 20,
    };

    const hechos = new Set();
    const traza = [];

    // Nivel 1: de los datos numéricos a hechos
    for (const r of BASE.hechos) {
        const cumple = r.si.every(([variable, op, valor]) =>
            OPERADORES[op](datos[variable], typeof valor === 'string' ? datos[valor] : valor));
        if (cumple) {
            hechos.add(r.entonces);
            traza.push({ regla: r.id, nivel: 1, concluye: r.entonces, texto: r.texto });
        }
    }

    const aplica = r => r.si.every(h => hechos.has(h)) && !(r.no || []).some(h => hechos.has(h));

    // Nivel 2: hechos que generan hechos nuevos, hasta que no cambie nada
    let cambio = true;
    while (cambio) {
        cambio = false;
        for (const r of BASE.intermedias) {
            if (!hechos.has(r.entonces) && aplica(r)) {
                hechos.add(r.entonces);
                traza.push({ regla: r.id, nivel: 2, concluye: r.entonces, texto: r.texto });
                cambio = true;
            }
        }
    }

    // Nivel 3: diagnóstico. Conflicto: gana la regla de mayor prioridad
    const candidatas = BASE.diagnosticos.filter(aplica).sort((a, b) => b.prioridad - a.prioridad);
    const ganadora = candidatas[0];

    let diagnostico = 'NO_CONCLUYENTE';
    let urgencia = 'MEDIA';
    if (ganadora) {
        ({ diagnostico, urgencia } = ganadora);
        // Presión de alta peligrosa: sube la urgencia
        if (presion_alta >= 350) urgencia = 'ALTA';
        traza.push({
            regla: ganadora.id, nivel: 3, concluye: diagnostico,
            texto: `Se cumple: ${ganadora.si.join(' + ')}`,
        });
    }

    return {
        diagnostico,
        urgencia,
        relacion_compresion: datos.relacion_compresion,
        otras_posibles: candidatas.slice(1).map(c => c.diagnostico),
        traza,
    };
}
