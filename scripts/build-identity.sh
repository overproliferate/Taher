#!/usr/bin/env bash
# Build and sign the per-user sparse identity package used for notification access.
# The private key stays in the build directory and is not shipped.
set -euo pipefail
trap 'echo "Identity build failed at line $LINENO" >&2' ERR
# Git for Windows keeps openssl in usr/bin, which npm's shell does not always include.
export PATH="/usr/bin:/bin:$PATH"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/resources/identity"
WORK="$(mktemp -d)"
export PATH="$HOME/.local/bin:$PATH"

python_works() {
  command -v "$1" >/dev/null 2>&1 && "$1" -c "import sys" >/dev/null 2>&1
}

python_bin() {
  # Windows ships a python3.exe stub that is on PATH but does not run Python.
  if python_works python3; then
    command -v python3
  elif python_works python; then
    command -v python
  else
    echo "Python is required to build the identity package." >&2
    exit 1
  fi
}

PYTHON="$(python_bin)"
if ! command -v openappx >/dev/null 2>&1; then
  "$PYTHON" -m pip install 'openappx[sign]'
  export PATH="$HOME/.local/bin:$PATH"
  # pip puts console scripts next to the interpreter on Windows.
  PY_SCRIPTS="$("$PYTHON" -c "import sysconfig; print(sysconfig.get_path('scripts'))")"
  export PATH="$PY_SCRIPTS:$PATH"
fi
if ! command -v openappx >/dev/null 2>&1; then
  echo "openappx is required to pack the identity package." >&2
  exit 1
fi

render_logo() {
  local size="$1"
  local dest="$2"
  if command -v rsvg-convert >/dev/null 2>&1; then
    rsvg-convert -w "$size" -h "$size" "$ROOT/assets/icon.svg" -o "$dest"
    return
  fi
  # Windows runners do not ship rsvg-convert. Resize the existing PNG instead.
  "$PYTHON" - "$ROOT/assets/icon.png" "$dest" "$size" <<'PY'
import sys
src, dest, size = sys.argv[1], sys.argv[2], int(sys.argv[3])
try:
    from PIL import Image
except ImportError:
    sys.exit("Pillow is required to resize the icon when rsvg-convert is missing")
image = Image.open(src).convert("RGBA")
image.resize((size, size), Image.Resampling.LANCZOS).save(dest)
PY
}

rm -rf "$OUT"
mkdir -p "$OUT" "$WORK/layout/Assets"
cp "$ROOT/build/identity/AppxManifest.xml" "$WORK/layout/AppxManifest.xml"
render_logo 50 "$WORK/layout/Assets/StoreLogo.png"
render_logo 44 "$WORK/layout/Assets/Square44x44Logo.png"
render_logo 150 "$WORK/layout/Assets/Square150x150Logo.png"
# Sparse packages resolve these logo paths from the external location, which is the app folder.
rm -rf "$ROOT/resources/identity-assets"
mkdir -p "$ROOT/resources/identity-assets"
cp "$WORK/layout/Assets/"*.png "$ROOT/resources/identity-assets/"
openssl req -x509 -newkey rsa:2048 -keyout "$WORK/key.pem" -out "$WORK/cert.pem" -days 3650 -nodes -subj "/CN=Taher" >/dev/null
openssl pkcs12 -export -out "$WORK/taher-identity.pfx" -inkey "$WORK/key.pem" -in "$WORK/cert.pem" -passout pass:taher-identity >/dev/null
cp "$WORK/cert.pem" "$OUT/taher-identity.cer"
# openappx expects a DER or PEM public cert; also write a DER copy for Import-Certificate.
openssl x509 -in "$WORK/cert.pem" -outform DER -out "$OUT/taher-identity.cer"
openappx pack --root "$WORK/layout" --out "$WORK/Taher.Identity.msix" --allow-missing
OPENAPPX_PFX_PASSWORD=taher-identity openappx sign --package "$WORK/Taher.Identity.msix" --pfx "$WORK/taher-identity.pfx" --pfx-password taher-identity
cp "$WORK/Taher.Identity.msix" "$OUT/Taher.Identity.msix"
rm -rf "$WORK"
echo "Wrote $OUT/Taher.Identity.msix"
