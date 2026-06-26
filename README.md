# HTTPS Load Balancing & Monitoring Exercise

An enterprise-ready demonstration of an Nginx load balancer fronting 3 Spring Boot nodes, fully monitored using **Prometheus**, **Grafana**, **cAdvisor**, and **Nginx Exporter**. **Every hop is HTTPS.**

> [!NOTE]
> **TLS Mode:** The system uses **One-Way TLS (Server-Authentication only)**. Mutual TLS (mTLS) is not enabled. All endpoints encrypt traffic via HTTPS, but they do not request or verify client certificates.

---

## 1. System Architecture

```text
                               ┌────────────────────────────────┐
                               │       Browser / Client         │
                               └───────────────┬────────────────┘
                                               │ HTTPS:8000 (LB)
                                               ▼
                             ┌───────────────────────────────────┐
                             │       Nginx Load Balancer         ├────────┐
                             └──────┬──────────┬──────────┬──────┘        │
                                    │          │          │               │ Scraping
                                    │ HTTPS    │ HTTPS    │ HTTPS         │ (HTTPS)
                                    ▼          ▼          ▼               ▼
                                 ┌─────┐    ┌─────┐    ┌─────┐      ┌──────────┐
                                 │node1│    │node2│    │node3│      │  Nginx   │
                                 └─────┘    └─────┘    └─────┘      │ Exporter │
                                                                    └────┬─────┘
                                                                         │
                                                                         │ Scrapes
                                                                         ▼
┌──────────────┐             ┌──────────────┐                      ┌───────────┐
│   Grafana    │◄────────────┤  Prometheus  │◄─────────────────────┤ cAdvisor  │
│ (Port 3000)  │  PromQL     │ (Port 9090)  │  Scrapes Container   │(Port 8089)│
└──────────────┘             └──────────────┘  CPU, Memory, Network└───────────┘
```

> [!TIP]
> Bạn có thể xem tài liệu phân tích chi tiết thiết kế và pipeline hệ thống giám sát tại đây: [Monitoring Design & Pipeline Spec](file:///home/leeduy0403/agri-exercise/docs/monitoring-design.md).

### Components:
- **Nginx Load Balancer (lb):** Receives incoming traffic on HTTPS:8000 and routes it to backend nodes.
- **Backend Nodes (node1, node2, node3):** Three replica Spring Boot applications serving content. Each replica has different CPU/RAM resource limits.
- **cAdvisor:** Collects resource utilization (CPU, memory, disk, network) directly from container cgroups.
- **Nginx Exporter:** Scrapes connection metrics from Nginx's `stub_status` module and translates them for Prometheus.
- **Prometheus:** Securely pulls metrics from Nginx Exporter, cAdvisor, and the Spring Boot nodes (scraping Spring Boot over HTTPS with self-signed certificate bypass).
- **Grafana:** Displays real-time data on pre-configured dashboards.

---

## 2. Prerequisites

- Docker + Docker Compose v2
- OpenSSL (used to generate self-signed certificates and JKS keystores)
- Bash shell

---

## 3. How to Run

1. **Generate Certificates & Keystores (One-Time Setup):**
   ```bash
   bash scripts/gen-certs.sh
   ```

2. **Start the Stack:**
   ```bash
   docker compose up -d --build
   ```

3. **Access Services:**
   - **Main Web Application:** [https://localhost:8000](https://localhost:8000) (Accept self-signed certificate warnings)
   - **Grafana Dashboards:** [http://localhost:3000](http://localhost:3000)
     - *Username:* `admin`
     - *Password:* `admin`
   - **Prometheus Dashboard:** [http://localhost:9090](http://localhost:9090)
   - **Alertmanager Dashboard:** [http://localhost:9093](http://localhost:9093)

---

## 4. Pre-configured Grafana Dashboards

Grafana is provisioned to load three dashboards automatically:
1. **Application (Spring Boot) Monitoring:** Visualizes API request rate (RPS), status code breakdown (2xx/4xx/5xx), JVM Heap/Non-Heap memory usage, thread counts, and API latencies.
2. **System (Container Resource) Monitoring:** Visualizes CPU cores usage vs Limits, Memory RSS vs Limits, and network bandwidth (RX/TX) for all containers.
3. **Load Balancer (Nginx) Monitoring:** Tracks active connections and connection rate per second.

---

## 5. Monitoring & Load Scenarios

We have prepared interactive scenarios to demonstrate the monitoring stack in action:

### Start the Traffic Generator:
The traffic generator is now fully containerized as a service (`traffic-generator`) within `docker-compose.yml`. 
- It starts automatically when you run `docker compose up -d`.
- It is configured with `restart: unless-stopped`, so it will automatically persist and resume generating traffic even if your computer restarts or the Docker daemon reboot.
- You can monitor its logs using: `docker compose logs traffic-generator -f`

### Scenario 1: Traffic Distribution and Routing Algorithms
Nginx dynamically balances traffic based on headers and cookies:
- **Round Robin:** Default behaviour.
- **Weighted Load Balancing:** Set header `X-Load-Balancer: weighted`. Requests are distributed 1:2:3 among node1:node2:node3.
- **Sticky Cookie:** Pass cookie `name=Cuong Thieu`. Traffic will be pinned exclusively to `node2`.
*On the **Application Dashboard**, check the **Throughput (RPS) by Node** panel to see routing patterns update in real-time.*

### Scenario 2: Latency and Error Spikes (Incident Simulation)
The backend replicas support simulation parameters to mimic traffic issues:
- **Simulate Network Delay:** Run `curl -k "https://localhost:8000/api?delay=500"` to add a 500ms delay.
- **Simulate Errors (HTTP 500):** Run `curl -k "https://localhost:8000/api?err=500"` to trigger internal errors.
*Open the **Application Dashboard** and monitor the **Average Response Time** panel and the **HTTP Status Code Distribution** panel to watch the spikes.*

### Scenario 3: Container Resource Limit Analysis
The containers are constrained with different CPU/Memory limits:
- `node1`: 0.25 CPUs, 256MB RAM
- `node2`: 0.50 CPUs, 512MB RAM
- `node3`: 0.75 CPUs, 768MB RAM
*Open the **System Monitoring** dashboard to compare CPU and Memory usage against their hard limits under load.*

### Scenario 4: Failover and Outages
Kill one node to see Nginx redirect traffic, monitor recovery, and trigger alerts:
1. Stop `node2`:
   ```bash
   docker compose stop node2
   ```
2. **Observe Dashboards**:
   - `node2` metrics drop to 0, while `node1` and `node3` automatically scale up their throughput to handle the load.
3. **Observe Alerts (Active Monitoring)**:
   - Truy cập **Prometheus Alerts** tại [http://localhost:9090/alerts](http://localhost:9090/alerts). Sau 10 giây, bạn sẽ thấy alert `InstanceDown` chuyển sang màu đỏ (Firing).
   - Truy cập **Alertmanager** tại [http://localhost:9093](http://localhost:9093) để xem cảnh báo đã được đẩy sang Alertmanager thành công.
4. **Bring the node back**:
   ```bash
   docker compose start node2
   ```
   - Quan sát cảnh báo tự động biến mất (Resolved) khi node hoạt động trở lại bình thường.

---

## 6. Presentation & Demo Guide

Chúng tôi đã chuẩn bị sẵn một hướng dẫn thuyết trình chi tiết và kịch bản demo từng bước để trình diễn các tính năng của hệ thống (Load Balancing, Sticky Session, Latency Spike, Failover, Alerting, Persistent Storage). Bạn có thể xem tại đây: [Presentation & Demo Guide (Tiếng Việt)](file:///home/leeduy0403/agri-exercise/docs/demo-guide.md).

---

## 7. Tear Down

To stop and remove all services, volumes, and networks:
```bash
docker compose down -v
```
