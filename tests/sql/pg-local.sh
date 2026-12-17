#!/usr/bin/env bash
# Starts a throwaway local PostgreSQL cluster for the SQL/RLS tests (Debian/Ubuntu layout).
set -e
PGBIN=$(ls -d /usr/lib/postgresql/*/bin | tail -1)
DIR=${PGDATA_TEST:-/tmp/frpg}
if [ ! -d "$DIR" ]; then
  mkdir -p "$DIR"; chown postgres "$DIR" 2>/dev/null || true
  su postgres -c "$PGBIN/initdb -D $DIR -A trust >/dev/null"
fi
su postgres -c "$PGBIN/pg_ctl -D $DIR -o '-p 54329 -k /tmp' -l $DIR/log -w start" >/dev/null || true
echo "postgres://postgres@localhost:54329/postgres"
