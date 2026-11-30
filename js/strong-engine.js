// The strong computer opponent: a patched Fairy-Stockfish compiled to
// WebAssembly, running in a web worker (js/engine/worker.js) so that the page
// stays responsive while it thinks.

export class StrongEngine {
  // options.hash: hash table size in MB (the worker's default is 64)
  constructor(variant = "selfcapture", options = {}) {
    this.variant = variant;
    this.options = options;
    this.pending = new Map();
    this.nextId = 1;
    this.failed = false;
    this.start();
  }

  start() {
    try {
      // The number is set by tools/set-version.js along with the page's others
      this.worker = new Worker("js/engine/worker.js?v=11");
    } catch (error) {
      this.fail(error);
      return;
    }
    this.worker.onmessage = (event) => {
      const request = this.pending.get(event.data.id);
      if (!request) return;
      this.pending.delete(event.data.id);
      if (event.data.error) request.reject(new Error(event.data.error));
      else request.resolve(event.data);
    };
    // The worker itself could not be loaded or crashed
    this.worker.onerror = (event) => this.fail(new Error(event.message || "engine worker failed"));
  }

  fail(error) {
    this.failed = true;
    console.warn("Strong engine unavailable:", error);
    for (const request of this.pending.values()) request.reject(error);
    this.pending.clear();
  }

  get busy() {
    return this.pending.size > 0;
  }

  // Abandons the searches in progress, e.g. when the game is reset. A running
  // search can not be interrupted, so the worker is replaced; the abandoned
  // promises are rejected.
  cancel() {
    if (this.failed || !this.pending.size) return;
    this.worker.terminate();
    const error = new Error("search cancelled");
    for (const request of this.pending.values()) request.reject(error);
    this.pending.clear();
    this.start();
  }

  request(fen, limits) {
    if (this.failed) return Promise.reject(new Error("engine unavailable"));
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ id, variant: this.variant, position: "fen " + fen, hash: this.options.hash, ...limits });
    });
  }

  // Resolves to { best, score, depth, pv } for the position given as a FEN.
  // 'best' is a move like "e2e4" or "e7e8q", or null if there is no legal move.
  // 'skill' is the playing strength from -20 to 20 (see worker.js); left out,
  // the engine plays at full strength.
  search(fen, movetimeMs, skill) {
    return this.request(fen, { movetime: movetimeMs, skill });
  }

  // Like search(), with more control: { movetime, depth, multipv, searchmoves }.
  // Resolves to the same reply; 'lines' holds one { move, pv, score, depth }
  // for each of the 'multipv' best moves, best first.
  analyse(fen, limits = {}) {
    return this.request(fen, limits);
  }
}
