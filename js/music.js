// Calm background music, made in the browser: a soft low drone and slow,
// bell-like notes from a five-note scale, with a long echo. Nothing is
// downloaded and it never repeats exactly.

const SCALE = [146.83, 164.81, 185.0, 220.0, 246.94, 293.66, 329.63, 369.99, 440.0, 493.88, 587.33];

export class Music {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.timer = null;
    this.drone = [];
    this.playing = false;
    this.last = 4;
  }

  get supported() {
    return !!(window.AudioContext || window.webkitAudioContext);
  }

  // Must be called from a click or key press: browsers only start sound then
  start() {
    if (this.playing || !this.supported) return this.playing;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!this.ctx) {
      const ctx = (this.ctx = new AudioContextClass());
      this.master = ctx.createGain();
      this.master.gain.value = 0;
      const tone = ctx.createBiquadFilter();
      tone.type = "lowpass";
      tone.frequency.value = 1800;
      // A long, quiet echo
      const delay = ctx.createDelay(2);
      delay.delayTime.value = 0.9;
      const feedback = ctx.createGain();
      feedback.gain.value = 0.42;
      this.master.connect(tone);
      tone.connect(ctx.destination);
      tone.connect(delay);
      delay.connect(feedback);
      feedback.connect(delay);
      feedback.connect(ctx.destination);
    }
    const ctx = this.ctx;
    ctx.resume();
    this.playing = true;
    const now = ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(this.master.gain.value, now);
    this.master.gain.linearRampToValueAtTime(0.55, now + 3);

    for (const [freq, level] of [[73.42, 0.1], [110.0, 0.06]]) {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq;
      const gain = ctx.createGain();
      gain.gain.value = level;
      // The drone breathes slowly
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.05 + Math.random() * 0.04;
      const depth = ctx.createGain();
      depth.gain.value = level * 0.5;
      lfo.connect(depth);
      depth.connect(gain.gain);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start();
      lfo.start();
      this.drone.push(osc, lfo);
    }

    const next = () => {
      if (!this.playing) return;
      this.note();
      this.timer = setTimeout(next, 2200 + Math.random() * 3200);
    };
    this.timer = setTimeout(next, 600);
    return true;
  }

  note() {
    const ctx = this.ctx;
    // A small step up or down the scale, now and then a leap
    const step = Math.random() < 0.2 ? Math.round(Math.random() * 6 - 3) : Math.round(Math.random() * 4 - 2);
    this.last = Math.max(0, Math.min(SCALE.length - 1, this.last + step));
    const freq = SCALE[this.last];
    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.9);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 6.5);
    gain.connect(this.master);
    for (const [type, mult, level] of [["sine", 1, 1], ["triangle", 2, 0.18]]) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq * mult;
      const part = ctx.createGain();
      part.gain.value = level;
      osc.connect(part);
      part.connect(gain);
      osc.start(now);
      osc.stop(now + 7);
    }
  }

  stop() {
    if (!this.playing) return;
    this.playing = false;
    clearTimeout(this.timer);
    const ctx = this.ctx;
    const now = ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(this.master.gain.value, now);
    this.master.gain.linearRampToValueAtTime(0, now + 1.2);
    const drone = this.drone;
    this.drone = [];
    for (const osc of drone) osc.stop(now + 1.3);
  }
}
