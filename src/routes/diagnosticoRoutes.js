// ══════════════════════════════════════════════════════
//  FRÍO CARS — diagnosticoRoutes.js
//  Módulo de IA para fallas de A/C. Solo admin y trabajador.
// ══════════════════════════════════════════════════════
import express from 'express';
import { readFileSync } from 'fs';
import pool from '../config/db.js';
import { soloRoles } from '../middleware/rol.js';
import { chatGroq } from '../services/groq.js';
import { inferir, BASE } from '../ia/motor.js';
import { predecir, decidir, CASOS_BASE } from '../ia/aprendizaje.js';

const router = express.Router();
router.use(soloRoles('admin', 'trabajador'));

const CLASES = Object.keys(BASE.recomendaciones).filter(c => c !== 'NO_CONCLUYENTE');
const RANGOS = {
    presion_alta: [0, 500],
    presion_baja: [0, 250],
    temp_evaporador: [-20, 60],
    temp_ambiente: [0, 55],
};

// La tabla se crea sola la primera vez que se usa el módulo
let tablaLista;
function prepararTabla() {
    const sql = readFileSync(new URL('../ia/diagnostico_ac.sql', import.meta.url), 'utf8');
    tablaLista ??= pool.query(sql).catch(e => { tablaLista = undefined; throw e; });
    return tablaLista;
}

async function casosEnMemoria() {
    await prepararTabla();
    const { rows } = await pool.query(
        `SELECT presion_alta, presion_baja, temp_evaporador, temp_ambiente, confirmado
         FROM diagnostico_ac
         WHERE confirmado IS NOT NULL AND COALESCE(observaciones, '') NOT LIKE '[SIMULADO]%'`);
    return CASOS_BASE.concat(rows.map(r => ({
        presion_alta: Number(r.presion_alta),
        presion_baja: Number(r.presion_baja),
        temp_evaporador: Number(r.temp_evaporador),
        temp_ambiente: Number(r.temp_ambiente),
        diagnostico: r.confirmado,
        origen: 'confirmado',
    })));
}

export function validarLectura(body) {
    const lectura = {};
    for (const [campo, [min, max]] of Object.entries(RANGOS)) {
        const v = body?.[campo];
        const n = Number(v);
        if (v === '' || v === null || v === undefined || !Number.isFinite(n) || n < min || n > max)
            return { error: `${campo} debe ser un número entre ${min} y ${max}` };
        lectura[campo] = n;
    }
    if (lectura.presion_baja > lectura.presion_alta)
        return { error: 'La presión de baja no puede ser mayor que la de alta. Revisa las mangueras.' };
    return { lectura };
}

// ── POST /api/diagnostico — recibe una lectura (formulario o equipo externo)
router.post('/', async (req, res) => {
    try {
        const inicio = Date.now();
        const { lectura, error } = validarLectura(req.body);
        if (error) return res.status(400).json({ error });

        const placa = String(req.body.placa || '').trim().toUpperCase().slice(0, 10) || null;
        const observaciones = String(req.body.observaciones || '').trim().slice(0, 500) || null;

        const reglas = inferir(lectura);

        // Si la base de datos falla, igual se entrega el diagnóstico
        let casos = CASOS_BASE;
        try { casos = await casosEnMemoria(); }
        catch (e) { console.error('Diagnóstico sin historial:', e.message); }
        const aprendido = predecir(lectura, casos);

        const { diagnostico, fuente, urgencia } = decidir(reglas, aprendido, lectura);

        let id = null;
        try {
            const r = await pool.query(`
                INSERT INTO diagnostico_ac
                    (id_usuario, placa, presion_alta, presion_baja, temp_evaporador, temp_ambiente,
                     observaciones, diagnostico, diag_reglas, diag_casos, urgencia)
                VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
                [req.usuario.id, placa, lectura.presion_alta, lectura.presion_baja,
                    lectura.temp_evaporador, lectura.temp_ambiente, observaciones,
                    diagnostico, reglas.diagnostico, aprendido.diagnostico, urgencia]);
            id = r.rows[0].id;
        } catch (e) {
            console.error('No se guardó el diagnóstico:', e.message);
        }

        res.json({
            id,
            diagnostico,
            fuente,
            diag_reglas: reglas.diagnostico,
            coinciden: reglas.diagnostico === aprendido.diagnostico,
            urgencia,
            recomendacion: BASE.recomendaciones[diagnostico],
            relacion_compresion: reglas.relacion_compresion,
            otras_posibles: reglas.otras_posibles,
            traza: reglas.traza,
            aprendizaje: aprendido,
            milisegundos: Date.now() - inicio,
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Error generando el diagnóstico' });
    }
});

// ── GET /api/diagnostico — historial y métricas
router.get('/', async (req, res) => {
    try {
        await prepararTabla();
        const { rows } = await pool.query(
            `SELECT * FROM diagnostico_ac ORDER BY fecha DESC LIMIT 50`);
        const { rows: [m] } = await pool.query(`
            SELECT COUNT(*)::int AS total,
                   COUNT(confirmado)::int AS confirmados,
                   COUNT(*) FILTER (WHERE confirmado = diagnostico)::int AS acertados,
                   COUNT(confirmado) FILTER (WHERE COALESCE(observaciones, '') NOT LIKE '[SIMULADO]%')::int AS aprendidos
            FROM diagnostico_ac`);
        res.json({ historial: rows, metricas: m, clases: CLASES });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Error obteniendo el historial' });
    }
});

// ── PATCH /api/diagnostico/:id/confirmar — el técnico enseña al sistema
router.patch('/:id/confirmar', async (req, res) => {
    try {
        const id = Number(req.params.id);
        const { diagnostico_real } = req.body || {};
        if (!Number.isInteger(id) || !CLASES.includes(diagnostico_real))
            return res.status(400).json({ error: 'Diagnóstico confirmado no válido' });
        await prepararTabla();
        const { rows } = await pool.query(
            `UPDATE diagnostico_ac SET confirmado = $1, nota_tecnico = $2 WHERE id = $3 RETURNING *`,
            [diagnostico_real, String(req.body.nota || '').trim().slice(0, 500) || null, id]);
        if (!rows.length) return res.status(404).json({ error: 'Diagnóstico no encontrado' });
        res.json(rows[0]);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Error guardando la confirmación' });
    }
});

// ── POST /api/diagnostico/:id/consulta — conversar sobre un diagnóstico
router.post('/:id/consulta', async (req, res) => {
    try {
        const id = Number(req.params.id);
        const pregunta = String(req.body?.pregunta || '').trim().slice(0, 500);
        if (!Number.isInteger(id) || !pregunta)
            return res.status(400).json({ error: 'Escribe una pregunta' });
        await prepararTabla();
        const { rows: [d] } = await pool.query(`SELECT * FROM diagnostico_ac WHERE id = $1`, [id]);
        if (!d) return res.status(404).json({ error: 'Diagnóstico no encontrado' });

        // Experiencia del taller: casos confirmados con el mismo diagnóstico
        const { rows: previos } = await pool.query(
            `SELECT presion_alta, presion_baja, temp_evaporador, nota_tecnico
             FROM diagnostico_ac
             WHERE confirmado = $1 AND nota_tecnico IS NOT NULL AND id <> $2
             ORDER BY fecha DESC LIMIT 5`, [d.confirmado || d.diagnostico, id]);

        const sistema = `Eres el asistente técnico de aire acondicionado automotriz (R-134a) de Frío Cars.
El diagnóstico ya fue calculado por el sistema de reglas; no lo cambies, explícalo.
Lectura: alta ${d.presion_alta} psi, baja ${d.presion_baja} psi, evaporador ${d.temp_evaporador} °C, ambiente ${d.temp_ambiente} °C.
Observaciones del técnico: ${d.observaciones || 'ninguna'}.
Diagnóstico: ${d.diagnostico}. Confirmado por el técnico: ${d.confirmado || 'aún no'}.
Notas de casos confirmados parecidos en este taller:
${previos.map(p => `- (${p.presion_alta}/${p.presion_baja} psi, ${p.temp_evaporador} °C) ${p.nota_tecnico}`).join('\n') || '- ninguna todavía'}
Responde en español, breve y práctico. Si no estás seguro, dilo. Recuerda las precauciones de seguridad cuando apliquen.`;

        const anteriores = (d.conversacion || []).slice(-6);
        const data = await chatGroq([
            { role: 'system', content: sistema },
            ...anteriores,
            { role: 'user', content: pregunta },
        ]);
        if (data.error) {
            console.error('Error Groq:', data.error);
            return res.status(502).json({ error: 'El asistente no está disponible en este momento' });
        }
        const respuesta = data.choices?.[0]?.message?.content || 'Sin respuesta.';

        await pool.query(`UPDATE diagnostico_ac SET conversacion = conversacion || $1::jsonb WHERE id = $2`,
            [JSON.stringify([{ role: 'user', content: pregunta }, { role: 'assistant', content: respuesta }]), id]);
        res.json({ respuesta });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Error en la consulta' });
    }
});

export default router;
