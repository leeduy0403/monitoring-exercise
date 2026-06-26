# HTTPS Load Balancing — Design Spec

Date: 2026-06-12

## Goal

Build a Dockerized system where a single Nginx load balancer fronts 3 backend
nodes over **end-to-end HTTPS**. Each node returns distinct text. The LB must
round-robin, survive a dead node, and route a specific cookie to a fixed node.
A React page demonstrates the behavior live; bash scripts prove it.

Derived from `11-06-26 Exercise_ HTTPS Load balancing.pdf`. User overrides the
"nginx-text-only" constraint: backend nodes are Spring Boot, plus a React client.

## Architecture

```
Browser ──HTTPS:443──► Nginx LB ──┬── /     ──HTTPS─►  frontend (React static, nginx 443)
                                  │
                                  └── /api  ──HTTPS─┬─► node1 (Spring Boot 8443) → "1"
                                                    ├─► node2 (Spring Boot 8443) → "Cận thị"
                                                    └─► node3 (Spring Boot 8443) → "3"
```

**Every hop is HTTPS — no plaintext anywhere on the network.**

- **Nginx LB** is the only publicly exposed service (host `:443`). Terminates
  TLS with a self-signed cert (using **One-Way TLS / Server-Authentication only**). Proxies `/api` to the backend pool over HTTPS and
  `/` to the frontend over HTTPS (`proxy_ssl_verify off` for self-signed certs).
- **3 backend nodes**: ONE Spring Boot image, 3 containers differing by env
  (`NODE_NAME`, `NODE_RESPONSE`) and CPU/RAM limits. Each serves HTTPS on 8443
  via a PKCS12 keystore.
- **frontend**: Vite React build served by a tiny internal nginx over **HTTPS
  :443** (self-signed). Calls `/api` (same origin → all browser traffic HTTPS).

## Components

### backend/ — Spring Boot node (single app, 3 instances)
- `GET /` → returns plain text body = `NODE_RESPONSE`, plus header `X-Node: <NODE_NAME>`.
  Header makes load-test counting unambiguous (body "Cận thị" has a space/diacritics).
- `GET /health` → `200 "ok"` for health checks.
- HTTPS on 8443 using keystore at `/app/keystore.p12` (password via env).
- Config via `application.yml` + env: `NODE_NAME`, `NODE_RESPONSE`,
  `SERVER_SSL_KEY_STORE_PASSWORD`.
- Java 21, Spring Boot 3.x, Maven. Multi-stage Dockerfile (build → JRE runtime).

### frontend/ — React (Vite)
- Single page: a "Send N requests" button (default 100) that fires concurrent
  `fetch('/api')`, reads `X-Node` header, tallies a live `Node N: X requests` table.
- A "Set cookie name=Cuong Thieu" toggle → subsequent calls show `Cận thị` only.
- Built to static assets; served by internal nginx over HTTPS :443 (self-signed).
  No backend of its own.

### lb/ — Nginx load balancer
- `nginx.conf`:
  - `listen 443 ssl;` with self-signed cert/key from `lb/certs/`.
  - Redirect `:80` → `:443` (enforce HTTPS).
  - Round-robin pool with passive health checks:
    ```
    upstream backend_rr { server node1:8443 max_fails=1 fail_timeout=5s;
                          server node2:8443 max_fails=1 fail_timeout=5s;
                          server node3:8443 max_fails=1 fail_timeout=5s; }
    upstream node2_only { server node2:8443; }
    ```
  - Cookie routing:
    ```
    map $cookie_name $pool { default backend_rr; "Cuong Thieu" node2_only; }
    location /api { proxy_pass https://$pool; proxy_ssl_verify off;
                    proxy_pass_header X-Node; }
    ```
    (`$cookie_name` = value of the cookie literally named `name`.)
  - `location / { proxy_pass https://frontend; proxy_ssl_verify off; }`

### docker-compose.yml
- Services: `lb`, `frontend`, `node1`, `node2`, `node3` on one user network.
- Only `lb` publishes a host port (`443:443`, `80:80`).
- Per-node resource limits (different, per exercise):
  | node  | cpus | mem    |
  |-------|------|--------|
  | node1 | 0.25 | 256m   |
  | node2 | 0.50 | 512m   |
  | node3 | 0.75 | 768m   |
- Healthchecks on nodes hitting `/health`.

### scripts/
- `gen-certs.sh` — openssl: LB cert/key (`lb/certs/`), frontend cert/key
  (`frontend/certs/`), backend PKCS12 keystore (`backend/keystore.p12`). Idempotent.
- `load-test.sh` — 100 concurrent `curl -sk https://localhost/api -D-` via
  `xargs -P`, grep `X-Node`, tally, print `Node 1: N`, `Node 2: N`, `Node 3: N`.
- `test-failover.sh` — `docker compose stop node2`, wait for fail_timeout,
  run load-test, assert node2 count == 0 and system still 200s.
- `test-cookie.sh` — `curl -sk --cookie "name=Cuong Thieu" https://localhost/api`;
  assert body == `Cận thị`. Also negative case (no cookie → any node).

## Data Flow

1. Browser → `https://localhost/` → LB → (HTTPS) frontend serves React.
2. React → `fetch('/api')` → LB. No special cookie → `backend_rr` round-robins
   over node1/2/3 (HTTPS upstream). Response text + `X-Node` returned.
3. Cookie `name=Cuong Thieu` present → `map` selects `node2_only` → always `Cận thị`.
4. node2 stopped → passive health check marks it down within `fail_timeout` →
   `backend_rr` serves only node1/node3.

## Error Handling

- Self-signed certs: `curl -k` in scripts; browser shows one-time warning (expected).
- Dead node before health detection: `proxy_next_upstream` retries other nodes so
  in-flight requests don't 502.
- Cookie pool pointing at a dead node2: documented edge — cookie demo assumes
  node2 alive (it's the routing target). Failover demo stops node2 separately.

## Testing

- Manual: `docker compose up`, open `https://localhost`, click Send 100.
- Scripted: the 3 scripts above are the deliverable proof for the exercise's
  three test requirements (load distribution, failover, cookie routing).
- Acceptance:
  - 100 reqs split ≈ 34/33/33 across nodes.
  - After `stop node2`: node2 == 0, others share, no failed requests.
  - Cookie `name=Cuong Thieu` → body `Cận thị` every time.

## Out of Scope (YAGNI)

- Mutual TLS (client certs) between LB and nodes — server-auth HTTPS is enough
  to satisfy "backend HTTPS too". Can be added later.
- Real CA / cert automation. Self-signed is fine for a local exercise.
- Persistence, auth, scaling beyond 3 fixed nodes.
