#!/bin/bash
# Script tự động lấy Telegram Chat ID và cấu hình Alertmanager

TOKEN="${TELEGRAM_BOT_TOKEN:?Set TELEGRAM_BOT_TOKEN env var before running}"
ALERTMANAGER_CONFIG_PATH="monitoring/alertmanager/alertmanager.yml"

echo "======================================================================"
echo "Cấu hình Telegram Alerts cho Alertmanager"
echo "======================================================================"
echo ""
echo "👉 BƯỚC 1: Vui lòng truy cập Telegram bot của bạn tại link:"
echo "   👉 https://t.me/Agribank_alert_bot"
echo "   và nhấn nút [START] (hoặc nhắn bất kỳ tin gì cho bot)."
echo ""
echo "🔄 Đang chờ bạn gửi tin nhắn tới Bot (tối đa 60 giây)..."

CHAT_ID=""
for i in {1..30}; do
  RESPONSE=$(curl -s "https://api.telegram.org/bot$TOKEN/getUpdates")
  # Sử dụng grep/sed hoặc node/python để parse JSON
  # Vì python3 thường có sẵn trên Ubuntu/WSL, ta dùng python3 để parse chat_id
  CHAT_ID=$(echo "$RESPONSE" | python3 -c "import sys, json; data=json.load(sys.stdin); print(data['result'][-1]['message']['chat']['id'] if data['result'] else '')" 2>/dev/null)
  
  if [ -n "$CHAT_ID" ]; then
    USER_NAME=$(echo "$RESPONSE" | python3 -c "import sys, json; data=json.load(sys.stdin); msg=data['result'][-1]['message']; print(msg['from'].get('first_name', '') + ' ' + msg['from'].get('last_name', ''))" 2>/dev/null)
    echo ""
    echo "🎉 Phát hiện thấy người dùng: $USER_NAME"
    echo "🔑 Chat ID của bạn là: $CHAT_ID"
    break
  fi
  
  printf "."
  sleep 2
done

if [ -z "$CHAT_ID" ]; then
  echo ""
  echo "❌ Hết thời gian chờ. Không tìm thấy tin nhắn nào gửi tới Bot."
  echo "Vui lòng chạy lại script sau khi đã bấm /start trên Telegram bot!"
  exit 1
fi

echo ""
echo "2. Đang cập nhật tệp biến môi trường .env..."

# Tạo/Ghi đè nội dung tệp .env
cat <<EOF > .env
# Telegram Alert Bot Configuration
TELEGRAM_BOT_TOKEN=$TOKEN
TELEGRAM_CHAT_ID=$CHAT_ID
EOF

echo "✅ Đã cập nhật tệp .env"

echo ""
echo "3. Đang khởi động lại Alertmanager với cấu hình biến môi trường mới..."
docker compose up -d --force-recreate alertmanager

echo ""
echo "4. Đang gửi một tin nhắn Alert thử nghiệm chào mừng tới Telegram..."
WELCOME_MESSAGE="🎉 <b>Cấu hình Alertmanager Telegram thành công!</b>%0A%0ABot đã được kết nối với hệ thống giám sát của Agribank thông qua tệp cấu hình <b>.env</b>. Bạn sẽ nhận được các thông báo cảnh báo sự cố thời gian thực tại đây."
curl -s -X POST "https://api.telegram.org/bot$TOKEN/sendMessage" -d "chat_id=$CHAT_ID&text=$WELCOME_MESSAGE&parse_mode=HTML" > /dev/null

echo "======================================================================"
echo "🎉 TẤT CẢ ĐÃ HOÀN TẤT!"
echo "Mở Telegram của bạn để kiểm tra tin nhắn chào mừng từ Bot!"
echo "======================================================================"

