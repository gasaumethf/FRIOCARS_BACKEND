CREATE TABLE IF NOT EXISTS diagnostico_ac (
    id               SERIAL PRIMARY KEY,
    fecha            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    id_usuario       INTEGER,
    placa            VARCHAR(10),
    presion_alta     NUMERIC(6,1) NOT NULL,
    presion_baja     NUMERIC(6,1) NOT NULL,
    temp_evaporador  NUMERIC(5,1) NOT NULL,
    temp_ambiente    NUMERIC(5,1) NOT NULL,
    observaciones    TEXT,
    diagnostico      VARCHAR(40) NOT NULL,
    diag_reglas      VARCHAR(40) NOT NULL,
    diag_casos       VARCHAR(40) NOT NULL,
    urgencia         VARCHAR(10) NOT NULL,
    confirmado       VARCHAR(40),
    nota_tecnico     TEXT,
    conversacion     JSONB NOT NULL DEFAULT '[]'::jsonb
);
-- Supabase: impide el acceso por la API pública; el backend entra como dueño de la tabla
ALTER TABLE diagnostico_ac ENABLE ROW LEVEL SECURITY;
