#!/bin/bash
# Builds the patched Fairy-Stockfish as a single-threaded WebAssembly module
# (no SharedArrayBuffer, so it runs on any static host) into js/engine/.
# Needs the Emscripten SDK in ~/emsdk (see install-emsdk.sh).
#   build-wasm.sh [output dir, default js/engine]
set -e
root="$(cd "$(dirname "$0")/../.." && pwd)"
out="${1:-$root/js/engine}"
source ~/emsdk/emsdk_env.sh > /dev/null 2>&1

# Compile from a copy on the Linux file system: far faster than on /mnt/c
work=~/fsf-wasm-build
rm -rf "$work" && mkdir -p "$work"
cp -r "$root/engine/fairy-stockfish/src/." "$work/"
cd "$work"

SRCS="benchmark.cpp bitbase.cpp bitboard.cpp endgame.cpp evaluate.cpp main.cpp \
  material.cpp misc.cpp movegen.cpp movepick.cpp pawns.cpp position.cpp psqt.cpp \
  search.cpp thread.cpp timeman.cpp tt.cpp uci.cpp ucioption.cpp tune.cpp syzygy/tbprobe.cpp \
  nnue/evaluate_nnue.cpp nnue/features/half_ka_v2.cpp nnue/features/half_ka_v2_variants.cpp \
  partner.cpp parser.cpp piece.cpp variant.cpp xboard.cpp"

mkdir -p "$out"
em++ -std=c++17 -O3 -flto -fno-exceptions -DNDEBUG \
  -DNNUE_EMBEDDING_OFF -DSINGLE_THREADED -DIS_64BIT -DUSE_POPCNT \
  $SRCS -o "$out/fairy-stockfish.js" \
  -sENVIRONMENT=worker,node -sMODULARIZE=1 -sEXPORT_NAME=FairyStockfish \
  -sEXPORTED_FUNCTIONS=_main,_uci_command -sEXPORTED_RUNTIME_METHODS=ccall,FS \
  -sSTACK_SIZE=8MB -sINITIAL_MEMORY=64MB -sALLOW_MEMORY_GROWTH=1 \
  > /tmp/fsf-wasm-build.log 2>&1 \
  || { grep -n "error" /tmp/fsf-wasm-build.log | head -40; echo "BUILD FAILED (log: /tmp/fsf-wasm-build.log)"; exit 1; }
grep -n "warning:" /tmp/fsf-wasm-build.log | head -10 || true

# Ship the variant definitions and the exact source changes with the binary
cp "$root/engine/selfcapture.ini" "$out/variants.ini"
git -C "$root/engine/fairy-stockfish" diff > "$out/fairy-stockfish.patch"
git -C "$root/engine/fairy-stockfish" rev-parse HEAD > "$out/fairy-stockfish.base-commit"
ls -la "$out"
