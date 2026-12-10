#!/usr/bin/env bash
set -euo pipefail



REPO="${SHAREBOX_REPO:-SunIBAS/file_driver_ai}"
RELEASE_BASE_URL="https://github.com/${REPO}/releases/latest/download"
APP_DIR="/opt/sharebox"
BIN_PATH="$APP_DIR/sharebox"
DATA_DIR="/var/lib/sharebox"
ENV_FILE="/etc/sharebox/sharebox.env"
SERVICE_FILE="/etc/systemd/system/sharebox.service"
TMP_DIR="$(mktemp -d)"
TMP_BIN="${TMP_DIR}/sharebox-linux-amd64"
TMP_SUMS="${TMP_DIR}/checksums.txt"

cleanup() {
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

if [[ "$(uname -s)" != "Linux" ]]; then
  echo "This installer supports Linux only."
  exit 1
fi

if [[ "$(uname -m)" != "x86_64" && "$(uname -m)" != "amd64" ]]; then
  echo "This installer currently supports amd64 only."
  exit 1
fi

if ! command -v curl >/dev/null 2>&1; then
  echo "curl is required."
  exit 1
fi
if ! command -v sha256sum >/dev/null 2>&1; then
  echo "sha256sum is required."
  exit 1
fi

echo "Downloading ShareBox release binary..."
curl -fsSL "${RELEASE_BASE_URL}/sharebox-linux-amd64" -o "$TMP_BIN"
curl -fsSL "${RELEASE_BASE_URL}/checksums.txt" -o "$TMP_SUMS"

EXPECTED_SHA="$(awk '/sharebox-linux-amd64$/ {print $1; exit}' "$TMP_SUMS" | sed 's/^sha256://')"
if [[ -z "${EXPECTED_SHA}" ]]; then
  echo "Could not find checksum for sharebox-linux-amd64 in checksums.txt"
  exit 1
fi

ACTUAL_SHA="$(sha256sum "$TMP_BIN" | awk '{print $1}')"
if [[ "${EXPECTED_SHA}" != "${ACTUAL_SHA}" ]]; then
  echo "Checksum verification failed."
  echo "Expected: ${EXPECTED_SHA}"
  echo "Actual:   ${ACTUAL_SHA}"
  exit 1
fi
echo "Checksum verified."

echo "Installing files..."
sudo mkdir -p "$APP_DIR" "$DATA_DIR" /etc/sharebox
sudo install -m 0755 "$TMP_BIN" "$BIN_PATH"

JWT_SECRET="$(openssl rand -hex 32)"

sudo tee "$ENV_FILE" >/dev/null <<ENV
SHAREBOX_PORT=8080
SHAREBOX_DATA_DIR=$DATA_DIR
SHAREBOX_JWT_SECRET=$JWT_SECRET
SHAREBOX_MAX_UPLOAD_MB=5120
SHAREBOX_CONFIG=$DATA_DIR/sharebox.json
ENV
sudo chmod 600 "$ENV_FILE"

sudo tee "$SERVICE_FILE" >/dev/null <<SERVICE
[Unit]
Description=ShareBox Service
After=network.target

[Service]
Type=simple
EnvironmentFile=$ENV_FILE
WorkingDirectory=$APP_DIR
ExecStart=$BIN_PATH
Restart=always
RestartSec=3
User=root
LimitNOFILE=65535

[Install]
WantedBy=multi-user.target
SERVICE

echo "Enabling and starting systemd service..."
sudo systemctl daemon-reload
sudo systemctl enable sharebox.service
sudo systemctl restart sharebox.service

sudo systemctl --no-pager --full status sharebox.service || true

echo
echo "ShareBox is installed and running in background via systemd."
echo "Open: http://localhost:8080/setup to create the administrator account"
echo "Logs: sudo journalctl -u sharebox -f"
