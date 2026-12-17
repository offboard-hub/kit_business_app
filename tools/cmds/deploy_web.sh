#!/usr/bin/env bash
# ============================================================================
#  Déploiement web e-booklive : build Flutter web -> serveur -> reload Caddy.
#  Prérequis (GitHub Secrets ou variables d'environnement, jamais dans le code) :
#    DEPLOY_HOST, DEPLOY_USER, DEPLOY_SSH_KEY (chemin de la clé privée)
#  Le serveur doit déjà contenir /opt/e-booklive/server.js, admin-auth.env,
#  admin-mfa-qr.png et le relais (non écrasés par ce script).
# ============================================================================
set -euo pipefail
: "${DEPLOY_HOST:?DEPLOY_HOST manquant}"
: "${DEPLOY_USER:?DEPLOY_USER manquant}"
: "${DEPLOY_SSH_KEY:?DEPLOY_SSH_KEY manquant}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

echo "== 1) Build Flutter web =="
export PATH="/opt/flutter/bin:$PATH"
flutter pub get
flutter analyze
flutter test
flutter build web --release --no-wasm-dry-run \
  --dart-define=FLUTTER_WEB_CANVASKIT_URL=/canvaskit/ \
  --dart-define=SITE_URL=https://e-booklive.offboard-hub.com \
  --dart-define=WHATSAPP_AIDE_NUMBER=212691601509

echo "== 2) Envoi des fichiers statiques =="
SSH_OPTS=(-i "$DEPLOY_SSH_KEY" -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15)
rsync -az --delete --exclude '.well-known' -e "ssh ${SSH_OPTS[*]}" build/web/ "$DEPLOY_USER@$DEPLOY_HOST:/var/www/e-booklive/"

echo "== 3) Permissions + Caddy (validate puis reload) + services =="
ssh "${SSH_OPTS[@]}" "$DEPLOY_USER@$DEPLOY_HOST" 'set -euo pipefail
  chown -R www-data:www-data /var/www/e-booklive
  caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
  systemctl reload caddy
  systemctl restart e-booklive
  sleep 2
  systemctl is-active caddy e-booklive relay
  curl -fsS -o /dev/null -w "site=%{http_code}\n" https://e-booklive.offboard-hub.com/
  curl -fsS -o /dev/null -w "app=%{http_code}\n" https://e-booklive.offboard-hub.com/app
'

echo "Déploiement web terminé. (APK : workflow GitHub Actions build-apk.yml.)"
