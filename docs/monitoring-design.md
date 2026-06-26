# Tài liệu Thiết kế & Kiến trúc Hệ thống Giám sát (Monitoring Design & Pipeline)

Tài liệu này mô tả chi tiết thiết kế, luồng dữ liệu (pipeline), cấu hình code và so sánh thực tế hệ thống giám sát trong dự án **agri-exercise** với sơ đồ kiến trúc chuẩn của Prometheus.

---

## 1. Đối chiếu Hệ thống Hiện tại với Sơ đồ Prometheus Architecture Chuẩn

Dựa trên sơ đồ kiến trúc Prometheus chuẩn (trong hình ảnh được cung cấp) và cấu hình thực tế trong file [docker-compose.yml](file:///home/leeduy0403/agri-exercise/docker-compose.yml), hệ thống giám sát hiện tại là một **phiên bản rút gọn, tối ưu hóa cho môi trường container chạy pull-based**, chưa đầy đủ toàn bộ các thành phần của sơ đồ chuẩn.

Dưới đây là bảng đối chiếu chi tiết:

| Thành phần trong Sơ đồ Chuẩn | Trạng thái trong Project `agri-exercise` | Chi tiết & Đánh giá |
| :--- | :--- | :--- |
| **Short-lived jobs & Pushgateway** | ❌ **Không có** | Dự án chỉ gồm các dịch vụ chạy liên tục (Long-lived): Nginx, Spring Boot nodes, cAdvisor. Do đó, mô hình kéo trực tiếp (**Pull-based**) là đủ, không cần trung gian **Pushgateway** (Push-based). |
| **Service Discovery (Kubernetes, file_sd, v.v.)** | ⚠️ **Giản lược (Static Config)** | Prometheus đang sử dụng cấu hình tĩnh `static_configs` trong file [prometheus.yml](file:///home/leeduy0403/agri-exercise/monitoring/prometheus/prometheus.yml) để trỏ trực tiếp tới tên dịch vụ Docker Compose. Không sử dụng các cơ chế tự động phát hiện động (như Kubernetes API hay file-based SD). |
| **Prometheus Server (Retrieval, TSDB, HTTP)** |  **Đầy đủ (Production-Ready)** | - **Retrieval**: Thu thập dữ liệu từ các targets định kỳ mỗi 5 giây.<br>- **TSDB (Storage)**: Lưu trữ metric vào phân vùng `/prometheus` trong container. Đã cấu hình Named Volume `prometheus_data` để bảo toàn dữ liệu lịch sử.<br>- **HTTP Server**: Cung cấp giao diện Prometheus Web UI trên cổng `9090`. |
| **Prometheus Alerting (Alertmanager, Alerting Rules)** |  **Đầy đủ (Production-Ready)** | Đã cấu hình **Alertmanager** chạy trên cổng `9093`. File luật cảnh báo [alert.rules.yml](file:///home/leeduy0403/agri-exercise/monitoring/prometheus/alert.rules.yml) định nghĩa các sự cố (Sập service, Quá tải CPU, Quá tải RAM, Lỗi HTTP 5xx) để gửi cảnh báo tự động sang Alertmanager. |
| **Jobs / Exporters (Prometheus targets)** |  **Đầy đủ các exporters cần thiết** | Tích hợp thành công 3 nguồn thu thập chính:<br>1. **Spring Boot Actuator**: Metric ứng dụng qua HTTPS.<br>2. **Nginx Exporter**: Metric của Load Balancer.<br>3. **cAdvisor**: Metric tài nguyên hệ thống ở cấp độ container. (Thay thế node-exporter để tập trung vào container). |
| **Data Visualization & Export (Prometheus Web UI, Grafana, API)** |  **Đầy đủ** | - **Prometheus Web UI**: Chạy trên cổng `9090` phục vụ chạy thử truy vấn PromQL.<br>- **Grafana**: Chạy trên cổng `3000`, tự động cấu hình nguồn dữ liệu (Datasource) và nạp sẵn 3 Dashboard để trực quan hóa dữ liệu. |

---

## 2. Mô hình Luồng Dữ liệu (Metrics Pipeline) trong Dự án

Dưới đây là sơ đồ luồng dữ liệu giám sát thực tế trong dự án `agri-exercise`:

```text
                                  ┌──────────────────────────────┐
                                  │      Traffic Generator       │
                                  └──────────────┬───────────────┘
                                                 │ Tạo tải giả lập
                                                 ▼
┌────────────────────────┐        ┌──────────────────────────────┐
│  Nginx Load Balancer   │◄───────┤        Người dùng            │
│  (Cổng 8000/443 HTTPS) │        └──────────────────────────────┘
└──────────┬─────────────┘
           │ Metrics endpoint (/metrics)
           ▼
┌────────────────────────┐        ┌──────────────────────────────┐
│     Nginx Exporter     │        │    3 Backend Nodes (HTTPS)   │
│      (Cổng 9113)       │        │  (node1, node2, node3:8443)  │
└──────────┬─────────────┘        └──────────────┬───────────────┘
           │                                     │ /actuator/prometheus
           │               Scrape                │ (HTTPS self-signed)
           ├─────────────────────────────────────┤
           │ (Mỗi 5 giây)                        │
           ▼                                     ▼
┌────────────────────────────────────────────────────────────────┐
│                       Prometheus Server                        │
│                   (Cổng 9090 - Pull Metrics)                   │
└──────────────────────────────┬─────────────────────────────────┘
                               ▲
                               │ Scrape (Mỗi 5 giây)
                               │
                      ┌────────┴────────┐
                      │    cAdvisor     │ (Giám sát tài nguyên CPU,
                      │  (Cổng 8089)    │  RAM, Network các container)
                      └────────┬────────┘
                               │
                               ▼ Đọc trực tiếp từ Docker Daemon
                      ┌─────────────────┐
                      │  Docker Engine  │
                      └─────────────────┘
                               │
                               ▼ PromQL
┌────────────────────────────────────────────────────────────────┐
│                            Grafana                             │
│                  (Cổng 3000 - Dashboard View)                  │
└────────────────────────────────────────────────────────────────┘
```

---

## 3. Chi tiết Cấu hình Mã nguồn các Thành phần Giám sát

### 3.1. Nguồn Phát sinh Dữ liệu Giám sát (Metrics Sources)

#### A. Spring Boot Backend Nodes (`node1`, `node2`, `node3`)
* **Cấu hình Maven (`pom.xml`):** Tích hợp thư viện Actuator và Prometheus Registry để tự động dịch các chỉ số nội bộ của JVM và Spring Boot sang định dạng Prometheus.
  ```xml
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-actuator</artifactId>
  </dependency>
  <dependency>
    <groupId>io.micrometer</groupId>
    <artifactId>micrometer-registry-prometheus</artifactId>
  </dependency>
  ```
* **Cấu hình ứng dụng (`application.yml`):**
  - Kích hoạt endpoint `/actuator/prometheus`.
  - Gắn tag định danh instance thông qua biến môi trường để phân biệt metric giữa các node (`node1`, `node2`, `node3`).
  ```yaml
  management:
    endpoints:
      web:
        exposure:
          include: health, prometheus
    endpoint:
      prometheus:
        enabled: true
    metrics:
      tags:
        application: ${NODE_NAME:node}
  ```

#### B. Nginx Load Balancer & Nginx Exporter
* **Nginx Configuration (`nginx.conf`):** Bật module `stub_status` tại location `/metrics` trên Load Balancer để cung cấp thông tin thô về số lượng kết nối đang hoạt động.
  ```nginx
  location /metrics {
      stub_status;
      allow all;
  }
  ```
* **Nginx Exporter Service (`docker-compose.yml`):** Chạy một container phụ (`nginx-exporter`) chuyên quét endpoint `/metrics` của Nginx qua HTTPS (bỏ qua kiểm tra chứng chỉ SSL tự ký bằng `--no-nginx.ssl-verify`) và dịch dữ liệu thô sang định dạng chuẩn Prometheus trên cổng `9113`.
  ```yaml
  nginx-exporter:
    image: nginx/nginx-prometheus-exporter:1.3.0
    command:
      - --nginx.scrape-uri=https://lb:443/metrics
      - --no-nginx.ssl-verify
    ports:
      - "9113:9113"
  ```

#### C. cAdvisor (Container Advisor)
* cAdvisor kết nối trực tiếp với Docker socket của Host để thu thập các chỉ số về CPU, RAM, Disk I/O, và Network I/O của toàn bộ các container đang chạy trong hệ thống mà không cần cài đặt thêm exporter bên trong từng container.
  ```yaml
  cadvisor:
    image: gcr.io/cadvisor/cadvisor:v0.49.1
    ports:
      - "8089:8080"
    volumes:
      - /:/rootfs:ro
      - /var/run:/var/run:ro
      - /sys:/sys:ro
      - /var/lib/docker/:/var/lib/docker:ro
  ```

---

### 3.2. Bộ thu thập dữ liệu: Prometheus Server
Prometheus được cấu hình qua file [prometheus.yml](file:///home/leeduy0403/agri-exercise/monitoring/prometheus/prometheus.yml):
* **Scrape Interval**: 5 giây (độ nhạy cao để phục vụ việc quan sát tải giả lập theo thời gian thực).
* **TLS Config**: Bật `insecure_skip_verify: true` cho Spring Boot target vì các node backend đang chạy SSL tự ký (Self-signed HTTPS).
```yaml
global:
  scrape_interval: 5s
  evaluation_interval: 5s

scrape_configs:
  - job_name: 'spring-boot'
    metrics_path: '/actuator/prometheus'
    scheme: https
    tls_config:
      insecure_skip_verify: true
    static_configs:
      - targets:
          - 'node1:8443'
          - 'node2:8443'
          - 'node3:8443'

  - job_name: 'nginx-exporter'
    static_configs:
      - targets: ['nginx-exporter:9113']

  - job_name: 'cadvisor'
    static_configs:
      - targets: ['cadvisor:8080']
```

---

### 3.3. Bộ trực quan hoá dữ liệu: Grafana
Grafana được cấu hình tự động (Provisioning) giúp người chạy không cần thao tác thiết lập thủ công sau khi khởi động.
* **Datasource**: Tự động liên kết với Prometheus chạy trong cùng mạng Docker thông qua `http://prometheus:9090`.
* **Dashboards**: Tự động nạp 3 dashboard được lưu trữ dưới dạng JSON trong thư mục [monitoring/grafana/dashboards](file:///home/leeduy0403/agri-exercise/monitoring/grafana/dashboards):
  1. **Application (Spring Boot) Monitoring** (`app_monitoring.json`): 
     - Giám sát tỉ lệ request thành công/thất bại (HTTP Status 2xx/4xx/5xx).
     - Giám sát lượng tài nguyên JVM (Heap/Non-heap Memory, Active Threads, CPU Usage của JVM).
     - Thời gian phản hồi trung bình (Response Latency).
  2. **System (Container Resource) Monitoring** (`system_monitoring.json`):
     - Hiển thị mức sử dụng CPU thực tế so với giới hạn cpus định nghĩa trong Docker Compose.
     - Hiển thị lượng RAM RSS sử dụng so với giới hạn memory limit của từng Node.
     - Giám sát dung lượng mạng truyền/nhận (Network RX/TX) của từng container.
  3. **Load Balancer (Nginx) Monitoring** (`lb_monitoring.json`):
     - Biểu đồ số lượng kết nối đang chờ (waiting), đang đọc (reading), đang viết (writing) và tổng số kết nối đang hoạt động.

---

### 3.4. Traffic Generator (Giả lập kịch bản giám sát)
Để hệ thống giám sát có ý nghĩa thực tế ngay khi khởi động, một dịch vụ `traffic-generator` được dựng sẵn bằng `curl` để liên tục bắn phá Load Balancer theo 5 kịch bản luân phiên:
1. Gửi request thông thường.
2. Gửi request kèm Cookie định danh (`name=Cuong Thieu`) để kiểm tra tính năng **Sticky Cookie** (luôn trỏ về `node2`).
3. Gửi request kèm Header điều hướng `X-Load-Balancer: weighted` để phân phối tải theo tỷ lệ cấu hình (1:2:3).
4. Giả lập request có độ trễ ngẫu nhiên (100ms - 800ms) bằng tham số `?delay=`.
5. Giả lập lỗi hệ thống ngẫu nhiên bằng tham số `?err=500` để vẽ biểu đồ lỗi trên Grafana.

---

### 3.5. Cảnh báo (Alerting Rules & Alertmanager)
Hệ thống tích hợp giám sát chủ động và phát hiện sự cố thông qua việc kết hợp giữa **Prometheus Alerting Rules** và **Alertmanager**:
* **Alerting Rules ([alert.rules.yml](file:///home/leeduy0403/agri-exercise/monitoring/prometheus/alert.rules.yml))**: Định nghĩa các luật cảnh báo dựa trên các truy vấn PromQL:
  * `InstanceDown`: Phát hiện một container trong docker-compose bị sập (dựa trên metric `up == 0` trong 10 giây).
  * `ContainerHighCpu`: Phát hiện container sử dụng vượt mức 80% quota giới hạn CPU được phân bổ trong 30 giây.
  * `ContainerHighMemory`: Phát hiện container sử dụng vượt mức 80% RAM giới hạn tối đa được cấp phép trong 30 giây.
  * `HighHttp5xxErrorRate`: Phát hiện tỷ lệ lỗi HTTP 5xx từ API vượt quá 5% tổng traffic trong vòng 15 giây.
* **Alertmanager Config ([alertmanager.yml](file:///home/leeduy0403/agri-exercise/monitoring/alertmanager/alertmanager.yml))**:
  * Định tuyến (routing) cảnh báo dựa trên độ nghiêm trọng (`severity: critical`).
  * Mặc định ghi nhận log của Alertmanager (`log-receiver`).
  * Có sẵn các cấu hình mẫu đã được comment để dễ dàng tích hợp gửi thông báo trực tiếp sang **Discord Webhook** hoặc **Slack Webhook**.

---

### 3.6. Bộ Lưu trữ Bền vững (Persistent Storage)
Để đảm bảo dữ liệu giám sát lịch sử không bị mất đi mỗi khi các container bị dừng hay khởi động lại (`docker compose down`), hai Docker Named Volumes đã được thiết lập:
* `prometheus_data`: Lưu trữ cơ sở dữ liệu chuỗi thời gian (TSDB) của Prometheus, được ánh xạ vào `/prometheus` trong container.
* `grafana_data`: Lưu trữ cấu hình người dùng, database nội bộ SQLite và trạng thái của Grafana, được ánh xạ vào `/var/lib/grafana` trong container.

---

## 4. Tổng kết Ưu điểm & Điểm cần Cải thiện (Để đạt chuẩn Sơ đồ Kiến trúc)

### Điểm mạnh:
* **End-to-End HTTPS**: Toàn bộ luồng thu thập dữ liệu (kể cả việc quét metric của các node Backend và Load Balancer) đều được mã hóa bằng HTTPS.
* **Tự động hóa hoàn toàn (GitOps ready)**: Grafana tự động nhận dạng Prometheus và nạp Dashboard, không yêu cầu thiết lập bằng tay.
* **Giả lập thực tế**: Có sẵn bộ sinh tải (Traffic Generator) với nhiều kịch bản khác nhau giúp kiểm thử hệ thống giám sát hoạt động ngay lập tức.
* **Hệ thống Cảnh báo & Lưu trữ Bền vững**: Đã hoàn thiện Alertmanager, Alerting Rules, và persistent storage cho các DB nội bộ.

### Điểm cần cải thiện (Để hoàn thiện giống sơ đồ kiến trúc chuẩn):
1. **Cơ chế Service Discovery tự động**:
   - Nếu triển khai hệ thống lên cụm Kubernetes hoặc Docker Swarm, cần chuyển cấu hình `static_configs` sang `kubernetes_sd_configs` hoặc `dns_sd_configs` để tự động cập nhật danh sách các node backend khi tiến hành scale up/down.
2. **Pushgateway cho Short-lived Jobs**:
   - Nếu dự án có thêm các công việc chạy ngắn hạn (ví dụ: các cronjob chạy backup dữ liệu rồi tự tắt), có thể tích hợp thêm Pushgateway để đẩy các metric kết quả trước khi job kết thúc.

