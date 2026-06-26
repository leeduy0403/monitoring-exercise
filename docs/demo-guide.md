# Kịch bản Demo & Hướng dẫn Thuyết trình Hệ thống HTTPS Load Balancing & Monitoring

Tài liệu này cung cấp các kịch bản demo từng bước (step-by-step) dành cho buổi thuyết trình/bảo vệ dự án. Kịch bản được thiết kế để trình bày trực quan luồng đi của dữ liệu, khả năng chịu lỗi, điều phối tải nâng cao và hệ thống giám sát chủ động.

---

## Chuẩn bị trước khi thuyết trình (Setup check)
Đảm bảo toàn bộ hệ thống đã chạy ổn định:
```bash
# Khởi động cụm container
docker compose up -d --build
```
Kiểm tra các đường dẫn dịch vụ trên trình duyệt:
* **Ứng dụng chính (React + Nginx):** [https://localhost:8000](https://localhost:8000) (Chấp nhận cảnh báo SSL tự ký)
* **Grafana (Giám sát trực quan):** [http://localhost:3000](http://localhost:3000) (Tài khoản: `admin` / `admin`)
* **Prometheus (Cơ sở dữ liệu):** [http://localhost:9090](http://localhost:9090)
* **Alertmanager (Cảnh báo sự cố):** [http://localhost:9093](http://localhost:9093)

---

## KỊCH BẢN 1: Điều phối tải & Thuật toán Routing (Load Balancing & Sticky Session)
* **Mục tiêu:** Chứng minh Nginx Load Balancer phân phối tải thông minh qua HTTPS và hỗ trợ phiên làm việc cố định (Sticky Session).

### Các bước trình diễn:
1. **Bước 1: Phân phối Round Robin mặc định**
   - Truy cập trang web chính [https://localhost:8000](https://localhost:8000).
   - Nhấn nút **Send 100 requests** (Gửi 100 requests đồng thời).
   - *Kết quả trực quan trên giao diện Web:* Biểu đồ hiển thị tải được phân phối đều khoảng **33% - 34%** cho mỗi Node (Node 1, Node 2, Node 3).
   - *Kết quả trên Grafana:* Mở dashboard **Application Monitoring**, chỉ vào panel **Throughput (RPS) by Node** để thấy đồ thị 3 đường chạy song song tiệm cận nhau.

2. **Bước 2: Sử dụng Sticky Session (Cookie Routing)**
   - Trên giao diện Web React, gạt nút bật tính năng **"Set cookie name=Cuong Thieu"**.
   - Nhấn tiếp **Send 100 requests**.
   - *Kết quả trực quan trên giao diện Web:* Toàn bộ 100 requests mới đều được chuyển hướng 100% đến **Node 2** (trả về nội dung `"Cận thị"`).
   - *Kết quả trên Grafana:* Panel **Throughput (RPS) by Node** sẽ thấy đường biểu diễn của `Node 2` vọt lên cao, trong khi `Node 1` và `Node 3` giảm sâu về 0.
   - *Giải thích kỹ thuật:* Nginx đã đọc Cookie `name` từ client, khớp với cấu hình `map` trong `nginx.conf` và điều tuyến trực tiếp tới upstream `node2_only`.

3. **Bước 3: Phân phối tải theo Trọng số (Weighted Load Balancing)**
   - Trên giao diện Web, kích hoạt tùy chọn **Weighted Header (1:2:3)**.
   - Tắt chế độ Cookie và nhấn **Send 100 requests**.
   - *Kết quả trực quan trên giao diện Web:* Số lượng request phân phối tương ứng tỉ lệ khoảng **16% (Node 1) - 33% (Node 2) - 50% (Node 3)**.
   - *Giải thích kỹ thuật:* Header `X-Load-Balancer: weighted` gửi đi được Nginx bắt và định tuyến sang upstream `backend_weighted` với trọng số được khai báo sẵn (Node 1 weight=1, Node 2 weight=2, Node 3 weight=3).

---

## KỊCH BẢN 2: Giả lập Độ trễ & Lỗi hệ thống (Incident Simulation)
* **Mục tiêu:** Cho hội đồng thấy hệ thống giám sát thời gian thực (Real-time Monitoring) phát hiện lỗi dịch vụ ngay lập tức.

### Các bước trình diễn:
1. **Bước 1: Giả lập Độ trễ Mạng (Latency Spike)**
   - Bật tab **Application Monitoring** trên Grafana để làm màn hình chính.
   - Trên trình duyệt hoặc terminal, gửi request giả lập thêm độ trễ 500ms:
     ```bash
     curl -k "https://localhost:8000/api?delay=500"
     ```
   - (Hoặc để bộ `traffic-generator` tự động gửi tải delay ngẫu nhiên).
   - *Kết quả trên Grafana:* Panel **Average Response Time by Node** sẽ lập tức vẽ một đỉnh nhọn (spike) tăng vọt lên mức 500ms cho node bị tác động.

2. **Bước 2: Giả lập Lỗi hệ thống (Error Spike - HTTP 500)**
   - **Tạm dừng bộ sinh traffic nền** (để tránh làm loãng tỷ lệ lỗi, giúp demo trực quan hơn):
     ```bash
     docker compose stop traffic-generator
     ```
   - **Gửi đồng thời 100 requests lỗi 500** (sử dụng chạy song song `&` để tạo đỉnh nhọn ngay lập tức):
     ```bash
     for i in {1..200}; do curl -sk "https://localhost:8000/api?err=500" > /dev/null & done; wait
     ```
   - *Kết quả trên Grafana:* 
     - Dashboard **Application Monitoring** $\rightarrow$ Panel **HTTP Status Code Distribution** sẽ có đường màu đỏ dựng đứng (HTTP 500).
     - Panel **System Success Rate (%)** sẽ đột ngột tụt thẳng đứng xuống **0%**.
   - *Kết quả trên Prometheus & Alertmanager (Cảnh báo chủ động):*
     - **Prometheus:** Truy cập [http://localhost:9090/alerts](http://localhost:9090/alerts), cảnh báo `HighHttp5xxErrorRate` chuyển sang màu đỏ rực (**Firing**) sau 15 giây.
     - **Alertmanager:** Truy cập [http://localhost:9093](http://localhost:9093), cảnh báo đã được gửi và hiển thị ở trạng thái **Active**.
   - **Khởi động lại traffic nền** sau khi demo xong để hệ thống tự phục hồi về 100%:
     ```bash
     docker compose start traffic-generator
     ```

---

## KỊCH BẢN 3: Giới hạn Tài nguyên Container (Resource Limits)
* **Mục tiêu:** Chứng minh khả năng cô lập tài nguyên (Resource Isolation) của Docker và cách giám sát hạ tầng.

### Các bước trình diễn:
1. **Bước 1: Khắc phục hiển thị cAdvisor (Chỉ cần nếu chạy trên Docker Desktop WSL2/macOS)**
   - *Giải thích vấn đề:* Do Docker Desktop chạy Docker engine trong một Linux VM ẩn, cAdvisor chạy từ host WSL2 không tìm được đường dẫn `/var/lib/docker` thực để map metadata của container, dẫn đến tình trạng hiển thị **No data** trên Grafana.
   - *Cách xử lý:* Chạy script sau để tạo metadata ảo giúp cAdvisor nhận dạng các container đang chạy:
     ```bash
     bash scripts/fix-cadvisor.sh
     ```
2. Mở dashboard **System (Container Resource) Monitoring** trên Grafana.
3. Trỏ vào panel **CPU Usage (Cores) vs Limits** và **Memory RSS vs Limits**.
4. **Thuyết minh điểm nổi bật:**
   - Chỉ ra giới hạn cứng được cấu hình cho từng node trong `docker-compose.yml`:
     - **Node 1:** 0.25 CPUs, 256MB RAM (Container nhỏ nhất).
     - **Node 2:** 0.50 CPUs, 512MB RAM.
     - **Node 3:** 0.75 CPUs, 768MB RAM (Container lớn nhất).
   - Panel biểu diễn đồ thị đường sử dụng thực tế (được thu thập bởi **cAdvisor**) luôn chạy dưới và tiệm cận đường giới hạn (Limit) tương ứng, chứng minh Docker giới hạn tài nguyên thành công và cAdvisor vẽ chính xác.

---

## KỊCH BẢN 4: Chịu lỗi (Failover) & Cảnh báo Tự động (Active Alerting)
* **Mục tiêu:** Đây là phần **"Wow"** nhất của buổi thuyết trình. Trình diễn khả năng tự phục hồi của Load Balancer và hệ thống cảnh báo tự động gửi sự cố sang Prometheus & Alertmanager.

### Các bước trình diễn:
1. **Bước 1: Chuẩn bị giao diện**
   - Mở 3 tab trình duyệt cạnh nhau:
     1. Grafana Dashboard (mục Application & System).
     2. Prometheus Alerts: [http://localhost:9090/alerts](http://localhost:9090/alerts)
     3. Alertmanager: [http://localhost:9093](http://localhost:9093)

2. **Bước 2: Giết chết dịch vụ (Simulate Outage)**
   - Chạy lệnh tắt `node2`:
     ```bash
     docker compose stop node2
     ```
   - Nhấn nút **Send 100 requests** trên web liên tục.

3. **Bước 3: Quan sát Hiện tượng Chịu lỗi (Failover)**
   - *Trên trang Web React:* Ứng dụng vẫn hoạt động 100% bình thường, không xuất hiện bất kỳ lỗi kết nối nào từ phía người dùng. Số request gửi đi giờ chỉ chia đều cho Node 1 và Node 3.
   - *Giải thích kỹ thuật:* Nginx cấu hình `max_fails=1 fail_timeout=5s` và `proxy_next_upstream`. Khi thấy Node 2 không phản hồi, Nginx tự động chuyển hướng request sang các node khoẻ mạnh khác ngay lập tức (Zero-downtime).

4. **Bước 4: Quan sát Cơ chế Cảnh báo (Alerting) trên Telegram**
   - *Tại tab Prometheus Alerts:* F5 lại sau 10 giây. Luật `InstanceDown` chuyển sang màu vàng (`Pending`) rồi đỏ (`Firing`).
   - *Tại điện thoại/máy tính cá nhân:* Bạn sẽ lập tức nhận được tin nhắn từ Telegram Bot **Agribank_alert_bot** với tiêu đề đỏ 🔥 **[FIRING] 1 Cảnh báo đang hoạt động** chi tiết về việc dịch vụ `node2` bị sập.
   - *Thuyết minh:* Alertmanager được tích hợp trực tiếp webhook của Telegram Bot, tự động bắn thông báo tức thì đến nhóm chat quản trị viên ngay khi phát hiện sự cố hệ thống.

5. **Bước 5: Khôi phục dịch vụ (Auto-Resolve)**
   - Bật lại Node 2:
     ```bash
     docker compose start node2
     ```
   - *Kết quả:* Sau vài giây, cảnh báo biến mất trên Alertmanager (Resolved) và trạng thái rule trên Prometheus chuyển lại màu xanh (`Inactive`). Nginx tự động đưa Node 2 vào lại pool để chia sẻ tải. Đồng thời, bạn sẽ nhận được tin nhắn màu xanh ✅ **[RESOLVED] 1 Sự cố đã được khắc phục** trên Telegram báo hiệu dịch vụ đã online trở lại!

---

## KỊCH BẢN 5: Lưu trữ Bền vững (Persistent Storage)
* **Mục tiêu:** Chứng minh hệ thống sẵn sàng cho Producton, dữ liệu cấu hình và lịch sử không bị mất khi bảo trì hệ thống.

### Các bước trình diễn:
1. Đăng nhập vào Grafana, tiến hành tạo một Dashboard mới hoặc đổi mật khẩu tài khoản admin mặc định.
2. Thực hiện hạ toàn bộ hệ thống bằng lệnh:
   ```bash
   docker compose down
   ```
   *(Lưu ý: Không dùng cờ `-v` để giữ lại volume)*.
3. Khởi động lại hệ thống:
   ```bash
   docker compose up -d
   ```
4. Quay lại Grafana, đăng nhập bằng thông tin mới thay đổi ở Bước 1.
5. *Kết quả:* Đăng nhập thành công và Dashboard tạo thử vẫn còn nguyên vẹn.
6. *Giải thích kỹ thuật:* Nhờ định cấu hình Named Volumes (`prometheus_data` và `grafana_data`), dữ liệu chuỗi thời gian TSDB và database SQLite được ghi thẳng xuống ổ đĩa bền vững của Host, không bị bay màu cùng vòng đời container.
