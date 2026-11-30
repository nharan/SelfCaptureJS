#!/bin/bash
# Regression check: with selfCapture and freePawns off, the patched engine must
# search exactly the same tree as the unmodified one. Compares bench node counts.
#   bench-compare.sh [patched binary in engine/bin, default fsf-selfcapture]
patched="${1:-fsf-selfcapture}"
cd "$(dirname "$0")/../bin"
status=0
for v in chess crazyhouse atomic; do
  a=$(./fsf-base bench $v 2>&1 | grep "Nodes searched" | awk '{print $4}')
  b=$(./$patched bench $v 2>&1 | grep "Nodes searched" | awk '{print $4}')
  if [ "$a" = "$b" ]; then echo "same       $v: $a nodes"; else echo "DIFFERENT  $v: base=$a $patched=$b"; status=1; fi
done
exit $status
