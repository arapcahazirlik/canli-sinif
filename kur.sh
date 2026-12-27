#!/usr/bin/env bash
# Canlı Sınıf'ı Ubuntu veya Debian sunucuya kurar. Yeniden çalıştırmak güvenlidir: ayarlar ve dersler korunur.
set -euo pipefail
cd "$(dirname "$0")"
[ "$(id -u)" = 0 ] || { echo "Bu komutu root olarak çalıştır: sudo bash kur.sh"; exit 1; }

if [ ! -f .env ]; then
  read -rp "Alan adı (örnek: ders.ornek.com): " domain
  [[ "$domain" =~ ^[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]] || { echo "Alan adı geçersiz. https:// yazmadan gir."; exit 1; }
  read -rsp "Öğretmen şifresi (en az 10 karakter): " password; echo
  [ "${#password}" -ge 10 ] || { echo "Şifre en az 10 karakter olmalı."; exit 1; }
  [[ "$password" != *"'"* && "$password" != *'\'* ]] || { echo "Şifrede ' veya \\ kullanma."; exit 1; }
  umask 077
  cat > .env <<ENV
DOMAIN=$domain
TEACHER_PASSWORD='$password'
SESSION_SECRET=$(openssl rand -hex 32)
LIVEKIT_API_SECRET=$(openssl rand -hex 32)
ENV
fi

if ! docker compose version >/dev/null 2>&1; then
  echo "Docker kuruluyor…"
  apt-get update -q && apt-get install -yq curl ca-certificates
  curl -fsSL https://get.docker.com | sh
fi

if command -v ufw >/dev/null && ufw status | grep -q '^Status: active'; then
  for port in 80/tcp 443 7881/tcp 7882/udp; do ufw allow "$port" >/dev/null; done
fi

docker compose up -d --build
echo "Hazır: https://$(sed -n 's/^DOMAIN=//p' .env)"
