# HTTPS Load Balancing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dockerized system: one Nginx LB fronting 3 Spring Boot nodes over end-to-end HTTPS, with round-robin, cookie-based routing, and dead-node failover, demonstrated by a React page and three bash scripts.

**Architecture:** Every network hop is HTTPS (self-signed). Nginx LB (host :443) terminates TLS, proxies `/api` to a round-robin backend pool over HTTPS and `/` to the React frontend over HTTPS. Cookie `name=Cuong Thieu` is mapped to a node2-only upstream. Backend nodes are one Spring Boot image run as 3 containers with different env + CPU/RAM limits.

**Tech Stack:** Docker + Docker Compose, Nginx 1.27, Spring Boot 3.3 (Java 21, Maven), React 18 (Vite 5), OpenSSL.

---

## File Structure

```
agri-exercise/
├── docker-compose.yml          # 5 services: lb, frontend, node1, node2, node3
├── README.md                   # run + demo instructions
├── backend/
│   ├── pom.xml                 # Spring Boot web app
│   ├── Dockerfile              # multi-stage maven build → JRE + curl
│   ├── keystore.p12            # (generated) backend TLS keystore
│   └── src/main/
│       ├── java/com/example/node/NodeApplication.java
│       ├── java/com/example/node/NodeController.java
│       └── resources/application.yml
├── frontend/
│   ├── package.json
│   ├── vite.config.js
│   ├── index.html
│   ├── nginx.conf              # serves built static over HTTPS :443
│   ├── Dockerfile              # build react → nginx
│   ├── certs/                  # (generated) frontend.crt/.key
│   └── src/{main.jsx,App.jsx}
├── lb/
│   ├── nginx.conf              # TLS, RR pool, cookie map, /api + / routing
│   ├── Dockerfile
│   └── certs/                  # (generated) lb.crt/.key
└── scripts/
    ├── gen-certs.sh
    ├── load-test.sh
    ├── test-failover.sh
    └── test-cookie.sh
```

---

## Task 1: Certificate generation script

**Files:**
- Create: `scripts/gen-certs.sh`

- [ ] **Step 1: Write `scripts/gen-certs.sh`**

```bash
#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PASS="${KEYSTORE_PASSWORD:-changeit}"

mkdir -p "$ROOT/lb/certs" "$ROOT/frontend/certs"

gen_pem() { # $1=dir $2=name $3=CN $4=SAN
  if [[ -f "$1/$2.crt" ]]; then echo "exists: $1/$2.crt"; return; fi
  openssl req -x509 -newkey rsa:2048 -nodes -days 825 \
    -keyout "$1/$2.key" -out "$1/$2.crt" -subj "/CN=$3" \
    -addext "subjectAltName=$4"
  echo "created: $1/$2.crt"
}

gen_pem "$ROOT/lb/certs"       lb       localhost "DNS:localhost,IP:127.0.0.1"
gen_pem "$ROOT/frontend/certs" frontend frontend  "DNS:frontend,DNS:localhost"

if [[ ! -f "$ROOT/backend/keystore.p12" ]]; then
  openssl req -x509 -newkey rsa:2048 -nodes -days 825 \
    -keyout /tmp/node.key -out /tmp/node.crt -subj "/CN=node" \
    -addext "subjectAltName=DNS:node1,DNS:node2,DNS:node3,DNS:localhost"
  openssl pkcs12 -export -in /tmp/node.crt -inkey /tmp/node.key \
    -name node -out "$ROOT/backend/keystore.p12" -passout "pass:$PASS"
  rm -f /tmp/node.key /tmp/node.crt
  echo "created: backend/keystore.p12"
else
  echo "exists: backend/keystore.p12"
fi
echo "certs ready"
```

- [ ] **Step 2: Make executable and run**

Run: `chmod +x scripts/gen-certs.sh && bash scripts/gen-certs.sh`
Expected: prints `created: ...` lines and `certs ready`. Files `lb/certs/lb.crt`, `frontend/certs/frontend.crt`, `backend/keystore.p12` exist.

- [ ] **Step 3: Verify keystore**

Run: `openssl pkcs12 -info -in backend/keystore.p12 -passin pass:changeit -nokeys 2>/dev/null | grep -c CERTIFICATE`
Expected: `1` or more.

- [ ] **Step 4: Commit**

```bash
git add scripts/gen-certs.sh
git commit -m "feat: self-signed cert generation script"
```

---

## Task 2: Spring Boot backend node

**Files:**
- Create: `backend/pom.xml`
- Create: `backend/src/main/java/com/example/node/NodeApplication.java`
- Create: `backend/src/main/java/com/example/node/NodeController.java`
- Create: `backend/src/main/resources/application.yml`

- [ ] **Step 1: Write `backend/pom.xml`**

```xml
<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 http://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>3.3.4</version>
    <relativePath/>
  </parent>
  <groupId>com.example</groupId>
  <artifactId>node</artifactId>
  <version>1.0.0</version>
  <properties>
    <java.version>21</java.version>
  </properties>
  <dependencies>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-web</artifactId>
    </dependency>
  </dependencies>
  <build>
    <finalName>app</finalName>
    <plugins>
      <plugin>
        <groupId>org.springframework.boot</groupId>
        <artifactId>spring-boot-maven-plugin</artifactId>
      </plugin>
    </plugins>
  </build>
</project>
```

- [ ] **Step 2: Write `NodeApplication.java`**

```java
package com.example.node;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class NodeApplication {
    public static void main(String[] args) {
        SpringApplication.run(NodeApplication.class, args);
    }
}
```

- [ ] **Step 3: Write `NodeController.java`**

Returns the node's configured text plus an `X-Node` header (the header is what the load-test counts, since bodies contain spaces/diacritics). Serves both `/` and `/api` so the LB can forward `/api` unchanged.

```java
package com.example.node;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class NodeController {

    @Value("${node.name}")
    private String nodeName;

    @Value("${node.response}")
    private String nodeResponse;

    @GetMapping(value = {"/", "/api"}, produces = MediaType.TEXT_PLAIN_VALUE + ";charset=UTF-8")
    public ResponseEntity<String> root() {
        return ResponseEntity.ok()
                .header("X-Node", nodeName)
                .body(nodeResponse);
    }

    @GetMapping(value = "/health", produces = MediaType.TEXT_PLAIN_VALUE)
    public String health() {
        return "ok";
    }
}
```

- [ ] **Step 4: Write `application.yml`**

```yaml
server:
  port: 8443
  ssl:
    enabled: true
    key-store: file:/app/keystore.p12
    key-store-type: PKCS12
    key-store-password: ${KEYSTORE_PASSWORD:changeit}
    key-alias: node
node:
  name: ${NODE_NAME:node}
  response: ${NODE_RESPONSE:hello}
```

- [ ] **Step 5: Commit**

```bash
git add backend/pom.xml backend/src
git commit -m "feat: Spring Boot node app (HTTPS, X-Node header, env-driven text)"
```

---

## Task 3: Backend Dockerfile

**Files:**
- Create: `backend/Dockerfile`
- Create: `backend/.dockerignore`

- [ ] **Step 1: Write `backend/.dockerignore`**

```
target/
*.iml
.idea/
```

- [ ] **Step 2: Write `backend/Dockerfile`**

Multi-stage: Maven build, then JRE runtime. `curl` installed for the container healthcheck. The generated `keystore.p12` is baked into the image (build context is `backend/`).

```dockerfile
FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /build
COPY pom.xml .
RUN mvn -q -e dependency:go-offline
COPY src ./src
RUN mvn -q clean package -DskipTests

FROM eclipse-temurin:21-jre
RUN apt-get update && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /build/target/app.jar app.jar
COPY keystore.p12 /app/keystore.p12
EXPOSE 8443
ENTRYPOINT ["java", "-jar", "app.jar"]
```

- [ ] **Step 3: Build the image (verifies pom + Java compile)**

Run: `docker build -t lb-node ./backend`
Expected: `naming to ... lb-node` success. (Requires `backend/keystore.p12` from Task 1.)

- [ ] **Step 4: Smoke-test a single node**

```bash
docker run -d --name n1 -e NODE_NAME="Node 1" -e NODE_RESPONSE="1" -p 8443:8443 lb-node
sleep 12
curl -sk https://localhost:8443/api -D - -o /dev/null | grep -i x-node
curl -sk https://localhost:8443/api
docker rm -f n1
```
Expected: header line `X-Node: Node 1`, body `1`.

- [ ] **Step 5: Commit**

```bash
git add backend/Dockerfile backend/.dockerignore
git commit -m "feat: backend Dockerfile (maven multi-stage, HTTPS keystore)"
```

---

## Task 4: React frontend

**Files:**
- Create: `frontend/package.json`
- Create: `frontend/vite.config.js`
- Create: `frontend/index.html`
- Create: `frontend/src/main.jsx`
- Create: `frontend/src/App.jsx`

- [ ] **Step 1: Write `frontend/package.json`**

```json
{
  "name": "lb-demo-frontend",
  "private": true,
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "preview": "vite preview"
  },
  "dependencies": {
    "react": "^18.3.1",
    "react-dom": "^18.3.1"
  },
  "devDependencies": {
    "@vitejs/plugin-react": "^4.3.1",
    "vite": "^5.4.0"
  }
}
```

- [ ] **Step 2: Write `frontend/vite.config.js`**

```js
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
})
```

- [ ] **Step 3: Write `frontend/index.html`**

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>HTTPS Load Balancer Demo</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
```

- [ ] **Step 4: Write `frontend/src/main.jsx`**

```jsx
import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(<App />)
```

- [ ] **Step 5: Write `frontend/src/App.jsx`**

Fires N concurrent `fetch('/api')`, reads the `X-Node` header, tallies a live distribution. A checkbox sets/clears the `name=Cuong Thieu` cookie to demo cookie routing.

```jsx
import { useState } from 'react'

export default function App() {
  const [count, setCount] = useState(100)
  const [tally, setTally] = useState({})
  const [lastBody, setLastBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [useCookie, setUseCookie] = useState(false)

  function toggleCookie(on) {
    setUseCookie(on)
    if (on) {
      document.cookie = 'name=Cuong Thieu; path=/'
    } else {
      document.cookie = 'name=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT'
    }
  }

  async function send() {
    setBusy(true)
    const counts = {}
    let body = ''
    const reqs = Array.from({ length: count }, () =>
      fetch('/api', { credentials: 'same-origin' })
        .then(async (r) => {
          const node = r.headers.get('X-Node') || 'unknown'
          counts[node] = (counts[node] || 0) + 1
          body = await r.text()
        })
        .catch(() => {
          counts['error'] = (counts['error'] || 0) + 1
        })
    )
    await Promise.all(reqs)
    setTally(counts)
    setLastBody(body)
    setBusy(false)
  }

  return (
    <div style={{ fontFamily: 'sans-serif', maxWidth: 600, margin: '40px auto' }}>
      <h1>HTTPS Load Balancer Demo</h1>
      <label>
        Requests:{' '}
        <input
          type="number"
          value={count}
          min={1}
          onChange={(e) => setCount(Number(e.target.value))}
        />
      </label>
      <p>
        <label>
          <input
            type="checkbox"
            checked={useCookie}
            onChange={(e) => toggleCookie(e.target.checked)}
          />{' '}
          Send cookie <code>name=Cuong Thieu</code> (routes to Node 2 → "Cận thị")
        </label>
      </p>
      <button onClick={send} disabled={busy}>
        {busy ? 'Sending…' : `Send ${count} requests`}
      </button>
      <h2>Distribution</h2>
      <ul>
        {Object.entries(tally).map(([k, v]) => (
          <li key={k}>
            {k}: {v} requests
          </li>
        ))}
      </ul>
      {lastBody && (
        <p>
          Last response body: <b>{lastBody}</b>
        </p>
      )}
    </div>
  )
}
```

- [ ] **Step 6: Commit**

```bash
git add frontend/package.json frontend/vite.config.js frontend/index.html frontend/src
git commit -m "feat: React demo client (concurrent requests, cookie toggle)"
```

---

## Task 5: Frontend Dockerfile + internal HTTPS nginx

**Files:**
- Create: `frontend/nginx.conf`
- Create: `frontend/Dockerfile`
- Create: `frontend/.dockerignore`

- [ ] **Step 1: Write `frontend/.dockerignore`**

```
node_modules/
dist/
```

- [ ] **Step 2: Write `frontend/nginx.conf`**

Serves the built SPA over HTTPS :443 (self-signed). SPA fallback to `index.html`.

```nginx
server {
    listen 443 ssl;
    server_name _;

    ssl_certificate     /etc/nginx/certs/frontend.crt;
    ssl_certificate_key /etc/nginx/certs/frontend.key;

    root /usr/share/nginx/html;
    index index.html;

    location / {
        try_files $uri /index.html;
    }
}
```

- [ ] **Step 3: Write `frontend/Dockerfile`**

```dockerfile
FROM node:20-alpine AS build
WORKDIR /app
COPY package.json ./
RUN npm install
COPY . .
RUN npm run build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
COPY certs/ /etc/nginx/certs/
EXPOSE 443
```

- [ ] **Step 4: Build (verifies React build + nginx config copy)**

Run: `docker build -t lb-frontend ./frontend`
Expected: build success. (Requires `frontend/certs/` from Task 1.)

- [ ] **Step 5: Commit**

```bash
git add frontend/nginx.conf frontend/Dockerfile frontend/.dockerignore
git commit -m "feat: frontend Dockerfile (vite build served over HTTPS nginx)"
```

---

## Task 6: Nginx load balancer

**Files:**
- Create: `lb/nginx.conf`
- Create: `lb/Dockerfile`

- [ ] **Step 1: Write `lb/nginx.conf`**

`map` + `upstream` live in the http context (this file is included inside `http {}` via conf.d). `$cookie_name` is the value of the cookie literally named `name`. `$pool` resolves to an upstream **name**, so no `resolver` directive is needed for `/api`. The frontend `proxy_pass` uses a static service name resolved by Docker DNS at startup.

```nginx
map $cookie_name $pool {
    default       backend_rr;
    "Cuong Thieu" node2_only;
}

upstream backend_rr {
    server node1:8443 max_fails=1 fail_timeout=5s;
    server node2:8443 max_fails=1 fail_timeout=5s;
    server node3:8443 max_fails=1 fail_timeout=5s;
}

upstream node2_only {
    server node2:8443;
}

server {
    listen 80;
    server_name _;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    server_name _;

    ssl_certificate     /etc/nginx/certs/lb.crt;
    ssl_certificate_key /etc/nginx/certs/lb.key;

    # API: round-robin pool, or node2-only when the Cuong Thieu cookie is present.
    location /api {
        proxy_pass https://$pool;
        proxy_ssl_verify off;
        proxy_set_header Host $host;
        proxy_pass_header X-Node;
        proxy_next_upstream error timeout http_502 http_503 http_504;
    }

    # Everything else: the React frontend (also over HTTPS).
    location / {
        proxy_pass https://frontend;
        proxy_ssl_verify off;
        proxy_set_header Host $host;
    }
}
```

- [ ] **Step 2: Write `lb/Dockerfile`**

```dockerfile
FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY certs/ /etc/nginx/certs/
EXPOSE 80 443
```

- [ ] **Step 3: Build**

Run: `docker build -t lb-proxy ./lb`
Expected: build success. (Requires `lb/certs/` from Task 1.)

- [ ] **Step 4: Commit**

```bash
git add lb/nginx.conf lb/Dockerfile
git commit -m "feat: nginx LB (HTTPS, round-robin, cookie routing, failover)"
```

---

## Task 7: Docker Compose orchestration

**Files:**
- Create: `docker-compose.yml`

- [ ] **Step 1: Write `docker-compose.yml`**

Only `lb` publishes host ports. Each node has different CPU/RAM limits (per the exercise) via `deploy.resources.limits` (honored by `docker compose up` in Compose v2). Healthchecks hit `/health` over HTTPS.

```yaml
services:
  node1:
    build: ./backend
    environment:
      NODE_NAME: "Node 1"
      NODE_RESPONSE: "1"
      KEYSTORE_PASSWORD: changeit
    deploy:
      resources:
        limits:
          cpus: "0.25"
          memory: 256m
    healthcheck:
      test: ["CMD", "curl", "-kf", "https://localhost:8443/health"]
      interval: 10s
      timeout: 3s
      retries: 5

  node2:
    build: ./backend
    environment:
      NODE_NAME: "Node 2"
      NODE_RESPONSE: "Cận thị"
      KEYSTORE_PASSWORD: changeit
    deploy:
      resources:
        limits:
          cpus: "0.50"
          memory: 512m
    healthcheck:
      test: ["CMD", "curl", "-kf", "https://localhost:8443/health"]
      interval: 10s
      timeout: 3s
      retries: 5

  node3:
    build: ./backend
    environment:
      NODE_NAME: "Node 3"
      NODE_RESPONSE: "3"
      KEYSTORE_PASSWORD: changeit
    deploy:
      resources:
        limits:
          cpus: "0.75"
          memory: 768m
    healthcheck:
      test: ["CMD", "curl", "-kf", "https://localhost:8443/health"]
      interval: 10s
      timeout: 3s
      retries: 5

  frontend:
    build: ./frontend

  lb:
    build: ./lb
    ports:
      - "443:443"
      - "80:80"
    depends_on:
      - node1
      - node2
      - node3
      - frontend
```

- [ ] **Step 2: Bring the stack up**

Run: `bash scripts/gen-certs.sh && docker compose up -d --build`
Expected: 5 containers created. `docker compose ps` shows all up; nodes become `healthy` within ~30s.

- [ ] **Step 3: Verify end-to-end HTTPS + round-robin**

```bash
for i in $(seq 1 9); do curl -sk https://localhost/api -D - -o /dev/null | grep -i x-node; done
```
Expected: `X-Node` cycles across `Node 1`, `Node 2`, `Node 3` (round-robin).

- [ ] **Step 4: Verify HTTP redirects to HTTPS**

Run: `curl -sk -o /dev/null -w '%{http_code} %{redirect_url}\n' http://localhost/`
Expected: `301 https://localhost/`.

- [ ] **Step 5: Commit**

```bash
git add docker-compose.yml
git commit -m "feat: docker-compose (5 services, per-node CPU/RAM, healthchecks)"
```

---

## Task 8: Test scripts (the three exercise requirements)

**Files:**
- Create: `scripts/load-test.sh`
- Create: `scripts/test-failover.sh`
- Create: `scripts/test-cookie.sh`

- [ ] **Step 1: Write `scripts/load-test.sh` (requirement 1: 100 concurrent)**

```bash
#!/usr/bin/env bash
set -euo pipefail
URL="${1:-https://localhost/api}"
N="${2:-100}"

echo "Sending $N concurrent requests to $URL ..."
seq "$N" | xargs -P "$N" -I{} curl -sk -D - -o /dev/null "$URL" \
  | grep -i '^x-node:' \
  | cut -d' ' -f2- | tr -d '\r' \
  | sort | uniq -c | sort -rn

echo "(counts above = requests served per node)"
```

- [ ] **Step 2: Run the load test**

Run: `chmod +x scripts/*.sh && bash scripts/load-test.sh`
Expected: roughly even split, e.g.
```
  34 Node 1
  33 Node 3
  33 Node 2
```

- [ ] **Step 3: Write `scripts/test-failover.sh` (requirement 2: dead node)**

```bash
#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

echo "== Baseline (all nodes up) =="
bash scripts/load-test.sh

echo
echo "== Stopping node2 =="
docker compose stop node2
echo "Waiting for fail_timeout to mark node2 down..."
sleep 6

echo "== Distribution with node2 down (expect Node 2: 0) =="
bash scripts/load-test.sh

echo
echo "== Restarting node2 =="
docker compose start node2
echo "Done. node2 back in rotation after it is healthy again."
```

- [ ] **Step 4: Run the failover test**

Run: `bash scripts/test-failover.sh`
Expected: after stop, output lists only `Node 1` and `Node 3` (no `Node 2`), and no `error` lines (system stays up).

- [ ] **Step 5: Write `scripts/test-cookie.sh` (requirement 3: cookie routing)**

```bash
#!/usr/bin/env bash
set -euo pipefail

echo "== With cookie name=Cuong Thieu (must always be 'Cận thị' / Node 2) =="
for i in 1 2 3 4 5; do
  body="$(curl -sk --cookie "name=Cuong Thieu" https://localhost/api)"
  echo "response: $body"
done

echo
echo "== Without cookie (round-robin across all nodes) =="
for i in 1 2 3 4 5; do
  curl -sk -D - -o /dev/null https://localhost/api | grep -i '^x-node:' | tr -d '\r'
done
```

- [ ] **Step 6: Run the cookie test**

Run: `bash scripts/test-cookie.sh`
Expected: cookie section prints `response: Cận thị` five times; no-cookie section cycles through nodes.

- [ ] **Step 7: Commit**

```bash
git add scripts/load-test.sh scripts/test-failover.sh scripts/test-cookie.sh
git commit -m "test: load (100 concurrent), failover, and cookie-routing scripts"
```

---

## Task 9: README

**Files:**
- Create: `README.md`

- [ ] **Step 1: Write `README.md`**

```markdown
# HTTPS Load Balancing Exercise

Nginx load balancer fronting 3 Spring Boot nodes. **Every hop is HTTPS.**

## Architecture

    Browser ─HTTPS:443─► Nginx LB ─┬─ /     ─HTTPS─► frontend (React)
                                   └─ /api  ─HTTPS─┬─► node1 → "1"
                                                   ├─► node2 → "Cận thị"
                                                   └─► node3 → "3"

- Round-robin across the 3 nodes (`max_fails`/`fail_timeout` passive health).
- Cookie `name=Cuong Thieu` is routed to node2 only.
- Each node has different CPU/RAM limits.

## Prerequisites

Docker + Docker Compose v2, OpenSSL, bash.

## Run

    bash scripts/gen-certs.sh      # one-time: self-signed certs + keystore
    docker compose up -d --build
    # open https://localhost  (accept the self-signed warning)

## Tests

    bash scripts/load-test.sh       # 1) 100 concurrent requests + distribution
    bash scripts/test-failover.sh   # 2) stop node2, show traffic skips it
    bash scripts/test-cookie.sh     # 3) cookie name=Cuong Thieu -> "Cận thị"

## Notes

- Certs are self-signed; clients use `curl -k` and the browser shows a one-time warning.
- `X-Node` response header identifies the serving node (used by the scripts).
- Tear down: `docker compose down`.
```

- [ ] **Step 2: Commit**

```bash
git add README.md
git commit -m "docs: README with run + demo instructions"
```

---

## Final Verification

- [ ] **Full clean run from scratch**

```bash
docker compose down
bash scripts/gen-certs.sh
docker compose up -d --build
sleep 35
bash scripts/load-test.sh
bash scripts/test-cookie.sh
bash scripts/test-failover.sh
```
Expected: load test ≈34/33/33; cookie test all `Cận thị`; failover shows node2=0 then recovers. All requests succeed (no `error` lines).
