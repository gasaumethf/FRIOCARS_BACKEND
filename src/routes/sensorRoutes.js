// ══════════════════════════════════════════════════════
//  FRÍO CARS — sensorRoutes.js
//  Recibe lecturas del módulo de sensores (ESP32) y las
//  entrega al panel de diagnóstico.
// ══════════════════════════════════════════════════════
import express from 'express';
import { timingSafeEqual } from 'crypto';
import { soloRoles } from '../middleware/rol.js';
import { validarLectura } from './diagnosticoRoutes.js';

const router = express.Router();

// Solo se guarda la última lectura, en memoria del servidor
let ultima = null;

const claveValida = enviada => {
    const a = Buffer.from(String(enviada || ''));
    const b = Buffer.from(process.env.SENSOR_KEY || '');
    return b.length > 0 && a.length === b.length && timingSafeEqual(a, b);
};

// POST /api/sensores/lectura — lo usa el ESP32 (cabecera x-sensor-key)
router.post('/lectura', (req, res) => {
    if (!process.env.SENSOR_KEY)
        return res.status(503).json({ error: 'Falta configurar SENSOR_KEY en el servidor' });
    if (!claveValida(req.headers['x-sensor-key']))
        return res.status(401).json({ error: 'Clave de sensor no válida' });
    const { lectura, error } = validarLectura(req.body);
    if (error) return res.status(400).json({ error });
    ultima = { lectura, recibido: Date.now() };
    res.json({ ok: true });
});

// GET /api/sensores/ultima — lo usa el panel (admin y técnico)
router.get('/ultima', soloRoles('admin', 'trabajador'), (req, res) => {
    if (!ultima) return res.json({ conectado: false });
    const segundos = Math.round((Date.now() - ultima.recibido) / 1000);
    res.json({ conectado: segundos <= 10, segundos, lectura: ultima.lectura });
});

export default router;
