#!/usr/bin/env bash
#
# Build the extended MoonBit ESM kernel bridge and publish it as the
# zero-dependency runtime artifact consumed by `liweneval-dsh`.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
KERNEL_DIR="${ROOT_DIR}/kernel"
RUNTIME_DIR="${ROOT_DIR}/runtime"
TARGET_FILE="${RUNTIME_DIR}/liweneval-kernel.mjs"

if ! command -v moon >/dev/null 2>&1; then
  echo "error: the 'moon' MoonBit toolchain is not installed or not on PATH" >&2
  exit 1
fi

echo "==> Building MoonBit kernel bridge (js, release)"
cd "${KERNEL_DIR}"
moon build --target js --release src

echo "==> Locating compiled ESM artifact"
JS_SRC=""
for search_root in "${ROOT_DIR}/_build" "${KERNEL_DIR}/_build"; do
  if [ -d "${search_root}/js/release/build" ]; then
    found="$(find "${search_root}/js/release/build" -type f \
      -path "*liweneval_dsh_kernel*" -name "*.js" | head -n 1)"
    if [ -n "${found}" ]; then
      JS_SRC="${found}"
      break
    fi
  fi
done

if [ -z "${JS_SRC}" ]; then
  echo "error: could not locate the compiled kernel .js artifact" >&2
  exit 1
fi

echo "==> Publishing ${TARGET_FILE}"
mkdir -p "${RUNTIME_DIR}"
cp "${JS_SRC}" "${TARGET_FILE}"
chmod 0644 "${TARGET_FILE}"
ls -lh "${TARGET_FILE}"
