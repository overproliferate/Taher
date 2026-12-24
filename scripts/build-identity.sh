#!/usr/bin/env bash
# Build and sign the per-user sparse identity package used for notification access.
# The private key stays in the build directory and is not shipped.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/resources/identity"
WORK="$(mktemp -d)"
export PATH="$HOME/.local/bin:$PATH"
if ! command -v openappx >/dev/null; then
  python3 -m pip install --user 'openappx[sign]'
  export PATH="$HOME/.local/bin:$PATH"
fi
rm -rf "$OUT"
mkdir -p "$OUT" "$WORK/layout/Assets"
cp "$ROOT/build/identity/AppxManifest.xml" "$WORK/layout/AppxManifest.xml"
rsvg-convert -w 50 -h 50 "$ROOT/assets/icon.svg" -o "$WORK/layout/Assets/StoreLogo.png"
rsvg-convert -w 44 -h 44 "$ROOT/assets/icon.svg" -o "$WORK/layout/Assets/Square44x44Logo.png"
rsvg-convert -w 150 -h 150 "$ROOT/assets/icon.svg" -o "$WORK/layout/Assets/Square150x150Logo.png"
# Sparse packages resolve these logo paths from the external location, which is the app folder.
rm -rf "$ROOT/resources/identity-assets"
mkdir -p "$ROOT/resources/identity-assets"
cp "$WORK/layout/Assets/"*.png "$ROOT/resources/identity-assets/"
openssl req -x509 -newkey rsa:2048 -keyout "$WORK/key.pem" -out "$WORK/cert.pem" -days 3650 -nodes -subj "/CN=Taher" >/dev/null 2>&1
openssl pkcs12 -export -out "$WORK/taher-identity.pfx" -inkey "$WORK/key.pem" -in "$WORK/cert.pem" -passout pass:taher-identity >/dev/null 2>&1
cp "$WORK/cert.pem" "$OUT/taher-identity.cer"
# openappx expects a DER or PEM public cert; also write a DER copy for Import-Certificate.
openssl x509 -in "$WORK/cert.pem" -outform DER -out "$OUT/taher-identity.cer"
openappx pack --root "$WORK/layout" --out "$WORK/Taher.Identity.msix" --allow-missing
OPENAPPX_PFX_PASSWORD=taher-identity openappx sign --package "$WORK/Taher.Identity.msix" --pfx "$WORK/taher-identity.pfx" --pfx-password taher-identity
cp "$WORK/Taher.Identity.msix" "$OUT/Taher.Identity.msix"
rm -rf "$WORK"
echo "Wrote $OUT/Taher.Identity.msix"
