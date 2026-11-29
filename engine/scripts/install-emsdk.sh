#!/bin/bash
# Installs the Emscripten SDK into ~/emsdk (inside WSL, no admin rights).
# Remove it again by deleting that folder.
set -e
cd ~
[ -d emsdk ] || git clone --depth 1 https://github.com/emscripten-core/emsdk.git
cd emsdk
./emsdk install latest
./emsdk activate latest
source ./emsdk_env.sh
emcc --version | head -1
