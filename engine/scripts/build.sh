#!/bin/bash
# Clean build of the patched Fairy-Stockfish into engine/bin/<name>.
#   build.sh <name> [extra make args, e.g. debug=yes]
# A clean build is forced because make's timestamp checks are unreliable on
# a Windows drive mounted in WSL.
set -e
name="$1"; shift
cd "$(dirname "$0")/../fairy-stockfish/src"
make objclean > /dev/null 2>&1 || true
make -j"$(nproc)" build ARCH=x86-64-modern "$@" > "/tmp/fsf-build-$name.log" 2>&1 \
  || { grep -n "error" "/tmp/fsf-build-$name.log" | head -40; echo "BUILD FAILED"; exit 1; }
grep -n "warning:" "/tmp/fsf-build-$name.log" | grep -v "Clock skew" | head -20 || true
mkdir -p ../../bin
cp stockfish "../../bin/$name"
echo "built engine/bin/$name"
