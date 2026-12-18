-- Huella de los datos creados hasta un instante. Se corre en producción y en la copia
-- restaurada con el mismo :'corte'; si el respaldo sirve, las dos salidas son idénticas.
-- Uso: psql "$URL" -v corte='2026-12-18T12:00:00Z' -At -f deploy/verify-restore.sql
-- Solo cuenta filas por createdAt (lo posterior al corte no está en la copia) y usa
-- columnas que no cambian (id, amount): un movimiento anulado después del corte sigue igual.
\set ON_ERROR_STOP on
WITH c AS (SELECT :'corte'::timestamptz AS t)
SELECT tabla, filas, huella FROM (
  SELECT 'User' AS tabla, count(*) AS filas, md5(coalesce(string_agg(id, ',' ORDER BY id), '')) AS huella FROM "User", c WHERE "createdAt" <= c.t
  UNION ALL SELECT 'Group', count(*), md5(coalesce(string_agg(id, ',' ORDER BY id), '')) FROM "Group", c WHERE "createdAt" <= c.t
  UNION ALL SELECT 'Period', count(*), md5(coalesce(string_agg(id, ',' ORDER BY id), '')) FROM "Period", c WHERE "createdAt" <= c.t
  UNION ALL SELECT 'Membership', count(*), md5(coalesce(string_agg(id, ',' ORDER BY id), '')) FROM "Membership", c WHERE "createdAt" <= c.t
  UNION ALL SELECT 'Invitation', count(*), md5(coalesce(string_agg(id, ',' ORDER BY id), '')) FROM "Invitation", c WHERE "createdAt" <= c.t
  UNION ALL SELECT 'Contribution', count(*), md5(coalesce(string_agg(id, ',' ORDER BY id), '')) FROM "Contribution", c WHERE "createdAt" <= c.t
  UNION ALL SELECT 'Movement', count(*), md5(coalesce(string_agg(id || ':' || amount, ',' ORDER BY id), '')) FROM "Movement", c WHERE "createdAt" <= c.t
  UNION ALL SELECT 'Movement.suma', coalesce(sum(amount), 0), '' FROM "Movement", c WHERE "createdAt" <= c.t
  UNION ALL SELECT 'Receipt', count(*), md5(coalesce(string_agg(id || ':' || "storageKey", ',' ORDER BY id), '')) FROM "Receipt", c WHERE "createdAt" <= c.t
  UNION ALL SELECT 'PaymentReport', count(*), md5(coalesce(string_agg(id || ':' || amount, ',' ORDER BY id), '')) FROM "PaymentReport", c WHERE "createdAt" <= c.t
  UNION ALL SELECT 'PeriodClosure', count(*), md5(coalesce(string_agg(id, ',' ORDER BY id), '')) FROM "PeriodClosure", c WHERE "createdAt" <= c.t
  UNION ALL SELECT 'AuditLog', count(*), md5(coalesce(string_agg(id, ',' ORDER BY id), '')) FROM "AuditLog", c WHERE "createdAt" <= c.t
) h ORDER BY tabla;
