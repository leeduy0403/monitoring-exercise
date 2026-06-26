#!/bin/bash
# Script khắc phục lỗi "No data" của cAdvisor trên Docker Desktop (WSL2/macOS)
# do không truy cập được thư mục /var/lib/docker thực tế trong VM.

echo "======================================================================"
echo "Khắc phục cAdvisor metadata cho Docker Desktop (WSL2)..."
echo "======================================================================"

# Lấy danh sách ID của toàn bộ container đang chạy
CONTAINER_IDS=$(docker ps -q --no-trunc | tr '\n' ' ')

if [ -z "$CONTAINER_IDS" ]; then
  echo "❌ Không tìm thấy container nào đang chạy. Vui lòng chạy 'docker compose up -d' trước!"
  exit 1
fi

echo "1. Đang tạo thư mục layerdb metadata giả lập trên host..."
# Chạy container tạm thời để ghi file vào /var/lib/docker của host thông qua quyền root của Docker daemon
docker run --rm -v /var/lib/docker:/host-docker alpine sh -c "
for id in $CONTAINER_IDS; do
  mkdir -p /host-docker/image/overlayfs/layerdb/mounts/\$id
  echo dummy > /host-docker/image/overlayfs/layerdb/mounts/\$id/mount-id
done
"

if [ $? -eq 0 ]; then
  echo "✅ Giả lập metadata thành công!"
else
  echo "❌ Giả lập metadata thất bại."
  exit 1
fi

echo "2. Đang khởi động lại cAdvisor container..."
docker compose restart cadvisor

echo "======================================================================"
echo "🎉 Hoàn tất! cAdvisor đã có thể nhận dạng các container."
echo "Hãy chờ khoảng 10-15 giây và tải lại Grafana Dashboard."
echo "======================================================================"
