#!/bin/bash
# 부하 시험 환경을 Docker로 세운다 (2026-12-18). 커밋된 코드(HEAD)를 쓴다 — 개발 · 운영 DB는 안 건드린다.
#   커밋 전의 고침으로 세우려면 LOAD_REF=$(git stash create)
#   게임 API에 Node 깃발을 더하려면 API_FLAGS=--trace-gc (쓰레기 수거 기록은 컨테이너의 /tmp/api.log)
#   bash tools/load/up.sh          세우기(계정 6,000개 심기까지)
#   node tools/load/stage.mjs drive 400 120 0    동시 400명 · 120초 · 0번 계정부터
#   node tools/load/stage.mjs war 200 120 0      사람끼리 200판
#   bash tools/load/up.sh down     치우기
export MSYS_NO_PATHCONV=1
ROOT=$(cd "$(dirname "$0")/../.." && (pwd -W 2>/dev/null || pwd)); L=$ROOT/tools/load/.tmp
docker rm -f lt-server lt-auth lt-pg >/dev/null 2>&1; docker volume rm lt-app >/dev/null 2>&1; docker network rm lt >/dev/null 2>&1
rm -rf "$L"; [ "$1" = down ] && exit 0
set -e
mkdir -p "$L/pg" "$L/keys"; cp "$ROOT/tools/load/init.sql" "$L/pg/"
(cd "$L" && openssl req -x509 -newkey rsa:2048 -nodes -keyout ca.key -out ca.crt -days 30 -subj "/CN=load-ca" 2>/dev/null
 openssl req -newkey rsa:2048 -nodes -keyout pg/server.key -out pg.csr -subj "/CN=pg" 2>/dev/null
 printf "subjectAltName=DNS:pg" > ext; openssl x509 -req -in pg.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out pg/server.crt -days 30 -extfile ext 2>/dev/null)
cat > "$L/pg/ssl.sh" <<'X'
cp /init/server.* /var/lib/postgresql/ && chown postgres /var/lib/postgresql/server.* && chmod 600 /var/lib/postgresql/server.key
exec docker-entrypoint.sh postgres -c ssl=on -c ssl_cert_file=/var/lib/postgresql/server.crt -c ssl_key_file=/var/lib/postgresql/server.key -c shared_buffers=512MB -c max_connections=90
X
cat > "$L/env" <<'X'
SUPABASE_URL=http://auth:9000
SUPABASE_ANON_KEY=x
SUPABASE_SECRET_KEY=x
SUPABASE_DB_URL=postgresql://postgres:load@pg:5432/postgres
INTERNAL_API_SECRET=load-test-secret-load-test-secret-0001
SERVER_API_URL=http://server:8787
SAMCHESS_ANOMALY_SCAN=off
LOAD_TEST=1
X
(cd "$ROOT" && git archive "${LOAD_REF:-HEAD}" package.json package-lock.json packages tools/migrate_db.ts) > "$L/src.tar"
docker network create lt >/dev/null; docker volume create lt-app >/dev/null
docker run --rm -v lt-app:/app -v "$L:/s" -w /app node:22-slim sh -c "tar xf /s/src.tar && npm ci --omit=dev --ignore-scripts --no-audit --no-fund >/dev/null 2>&1 && cp /s/ca.crt packages/server-api/certs/supabase-root-2021.crt"
A=(--network lt --env-file "$L/env" -v lt-app:/app -v "$ROOT/tools/load:/app/tools/load:ro" -v "$L/keys:/keys" -w /app)
N="node --no-warnings --experimental-strip-types"
docker run -d --name lt-pg --network lt --network-alias pg --cpuset-cpus 4,6 --memory 2g -e POSTGRES_PASSWORD=load -v "$L/pg:/init:ro" -v "$L/pg/init.sql:/docker-entrypoint-initdb.d/init.sql:ro" --entrypoint bash postgres:17 /init/ssl.sh >/dev/null
docker run -d --name lt-auth "${A[@]}" --network-alias auth --cpuset-cpus 8 node:22-slim $N tools/load/auth_stub.ts >/dev/null
sleep 8
docker run --rm "${A[@]}" node:22-slim $N tools/migrate_db.ts
docker run -d --name lt-server "${A[@]}" --network-alias server --cpuset-cpus 0,2 --memory 8g node:22-slim sh -c "$N packages/server/src/main.ts > /tmp/battle.log 2>&1 & exec $N ${API_FLAGS:-} packages/server-api/src/main.ts > /tmp/api.log 2>&1" >/dev/null
docker run --rm "${A[@]}" --cpuset-cpus 8-15 node:22-slim $N tools/load/seed.ts 6000
