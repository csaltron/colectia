#!/usr/bin/env bash
# Prueba de restauración (M-30): clona Cloud SQL a un instante pasado (PITR), compara la
# huella de los datos con producción y borra la copia. Hazla antes de cargar datos reales
# y después, una vez por trimestre. Deja el resultado en docs/restauraciones.md.
#
# Requisitos: gcloud con sesión, psql y cloud-sql-proxy instalados, variables de la §1
# (PROJECT_ID, REGION, SQL_INSTANCE) y DB_PASS (clave del usuario colectia).
# Uso: deploy/restore-test.sh [corte RFC 3339 en UTC; por defecto, hace 30 minutos]
set -euo pipefail
: "${PROJECT_ID:?}" "${SQL_INSTANCE:?}" "${DB_PASS:?}"

CORTE=${1:-$(date -u -d '-30 min' +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -v-30M +%Y-%m-%dT%H:%M:%SZ)}
COPIA="${SQL_INSTANCE}-restore-$(date -u +%Y%m%d%H%M)"
echo "Corte: $CORTE  Copia: $COPIA"
echo "Último instante recuperable: $(gcloud sql instances get-latest-recovery-time "$SQL_INSTANCE" --format='value(latestRecoveryTime)')"

INICIO=$(date +%s)
gcloud sql instances clone "$SQL_INSTANCE" "$COPIA" --point-in-time="$CORTE"
echo "Copia lista en $(( ($(date +%s) - INICIO) / 60 )) min"

limpiar() {
  kill "${P1:-}" "${P2:-}" 2>/dev/null || true
  # La copia cuesta mientras exista. Si hereda la protección contra borrado, se quita primero.
  gcloud sql instances patch "$COPIA" --no-deletion-protection --quiet >/dev/null 2>&1 || true
  gcloud sql instances delete "$COPIA" --quiet
}
trap limpiar EXIT

cloud-sql-proxy --port 6543 "$(gcloud sql instances describe "$SQL_INSTANCE" --format='value(connectionName)')" & P1=$!
cloud-sql-proxy --port 6544 "$(gcloud sql instances describe "$COPIA" --format='value(connectionName)')" & P2=$!
sleep 5

DIR=$(dirname "$0")
psql "postgresql://colectia:${DB_PASS}@localhost:6543/colectia" -v corte="$CORTE" -At -f "$DIR/verify-restore.sql" > /tmp/huella-prod.txt
psql "postgresql://colectia:${DB_PASS}@localhost:6544/colectia" -v corte="$CORTE" -At -f "$DIR/verify-restore.sql" > /tmp/huella-copia.txt

cat /tmp/huella-copia.txt
if diff -u /tmp/huella-prod.txt /tmp/huella-copia.txt; then
  echo "OK: la copia restaurada coincide con producción al $CORTE."
else
  echo "FALLA: la copia no coincide. No cargues datos reales hasta entender por qué." >&2
  exit 1
fi
