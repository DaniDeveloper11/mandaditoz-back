-- =============================================================================
-- Mandaditoz — Precisión de las coordenadas (componente shared.geo)
-- =============================================================================
-- `lat` y `lng` eran `decimal` en el schema, y Strapi crea las columnas
-- `decimal` como numeric(10,2): solo DOS decimales, unos ±1 km. Cualquier
-- coordenada se guardaba recortada (20.766708 → 20.77) y un pin no ubicaba
-- ningún local. Pasan a `float` en src/components/shared/geo.json, que Strapi
-- crea como double precision.
--
-- POR QUÉ ESTA MIGRACIÓN EXISTE: con NODE_ENV=production `strapi start` no
-- aplica cambios de esquema (ver gotcha 6 en AGENTS.md); sin este archivo la
-- columna seguiría en numeric(10,2) en prod.
--
-- Idempotente: volver a correrla sobre double precision no cambia nada. Los
-- datos que ya están recortados NO se recuperan: hay que volver a capturarlos.
-- =============================================================================

ALTER TABLE IF EXISTS components_shared_geos
  ALTER COLUMN lat TYPE double precision USING lat::double precision,
  ALTER COLUMN lng TYPE double precision USING lng::double precision;
