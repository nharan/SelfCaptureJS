# Engine source

`fairy-stockfish.js` and `fairy-stockfish.wasm` are a WebAssembly build of
[Fairy-Stockfish](https://github.com/fairy-stockfish/Fairy-Stockfish), a chess
variant engine derived from Stockfish, with modifications for this project.

Fairy-Stockfish is free software licensed under the GNU General Public License
version 3 (GPL-3.0). That licence, not the licence of the rest of this
repository, applies to these two files and to the modifications.

The complete corresponding source is:

- the upstream repository at the commit named in `fairy-stockfish.base-commit`
- plus the changes in `fairy-stockfish.patch` (apply with `git apply`)

The build is produced by `engine/scripts/build-wasm.sh` with the Emscripten
SDK. `variants.ini` defines the rule sets the engine is asked to play.

What the modifications do:

- `selfCapture` variant option: pieces may capture pieces of their own side,
  except the king, with the search treating such moves as sacrifices
- `freePawns` variant option: pawns may also step one square sideways or
  backwards onto an empty square. The pawn stays the engine's own pawn, so
  its evaluation of pawns still applies; endgame knowledge that assumes
  pawns only go forward is switched off
- a single-threaded mode (`SINGLE_THREADED`) in which UCI commands are executed
  one at a time through an exported `uci_command` function
- custom pawn types count as pawns when judging drawish endgames
