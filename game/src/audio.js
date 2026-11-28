// All sound is synthesised here with WebAudio: no audio files anywhere. Every call is cheap and
// silent until the first user gesture opens the context, which browsers require.

export function createAudio() {
  let context = null;
  let master = null;
  let muted = false;
  let noise = null;

  function ensure() {
    if (!context) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return null;
      context = new Ctor();
      master = context.createGain();
      master.gain.value = 0.32;
      master.connect(context.destination);
      const frames = Math.floor(context.sampleRate * 0.4);
      noise = context.createBuffer(1, frames, context.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < frames; i += 1) data[i] = Math.random() * 2 - 1;
    }
    if (context.state === 'suspended') context.resume();
    return context;
  }

  function tone(frequency, duration, options = {}) {
    const ctx = ensure();
    if (!ctx || muted) return;
    const {
      type = 'sine',
      gain = 0.5,
      slideTo = null,
      delay = 0,
      attack = 0.008,
    } = options;
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, start);
    if (slideTo !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), start + duration);
    env.gain.setValueAtTime(0.0001, start);
    env.gain.exponentialRampToValueAtTime(gain, start + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(env).connect(master);
    osc.start(start);
    osc.stop(start + duration + 0.05);
  }

  function burst(duration, frequency, gain, type = 'bandpass') {
    const ctx = ensure();
    if (!ctx || muted) return;
    const source = ctx.createBufferSource();
    source.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = 1.1;
    const env = ctx.createGain();
    const now = ctx.currentTime;
    env.gain.setValueAtTime(gain, now);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    source.connect(filter).connect(env).connect(master);
    source.start(now);
    source.stop(now + duration + 0.02);
  }

  return {
    unlock() {
      ensure();
    },
    get muted() {
      return muted;
    },
    toggleMute() {
      muted = !muted;
      if (master) master.gain.value = muted ? 0 : 0.32;
      return muted;
    },
    breakPop() {
      burst(0.16, 900 + Math.random() * 500, 0.5, 'highpass');
      tone(180 + Math.random() * 60, 0.12, { type: 'triangle', gain: 0.28, slideTo: 90 });
    },
    placeThunk() {
      burst(0.1, 420, 0.35, 'lowpass');
      tone(140, 0.14, { type: 'sine', gain: 0.4, slideTo: 90 });
    },
    shardChime() {
      [880, 1174.7, 1568].forEach((f, i) => tone(f, 0.55, { type: 'sine', gain: 0.22, delay: i * 0.07 }));
    },
    tideSwell(seconds = 5) {
      const ctx = ensure();
      if (!ctx || muted) return;
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sawtooth';
      const now = ctx.currentTime;
      osc.frequency.setValueAtTime(46, now);
      osc.frequency.linearRampToValueAtTime(132, now + seconds);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.09, now + seconds * 0.85);
      env.gain.linearRampToValueAtTime(0.0001, now + seconds + 0.5);
      osc.connect(env).connect(master);
      osc.start(now);
      osc.stop(now + seconds + 0.6);
    },
    tideRise() {
      burst(0.9, 300, 0.5, 'lowpass');
      tone(96, 1.0, { type: 'sine', gain: 0.4, slideTo: 40 });
    },
    winFanfare() {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, 0.7, { type: 'triangle', gain: 0.26, delay: i * 0.13 }));
      tone(1568, 1.6, { type: 'sine', gain: 0.2, delay: 0.6 });
    },
    loseDescent() {
      tone(320, 1.7, { type: 'sine', gain: 0.3, slideTo: 42 });
      tone(160, 1.9, { type: 'triangle', gain: 0.2, slideTo: 34, delay: 0.1 });
    },
    splash() {
      burst(0.5, 700, 0.45, 'lowpass');
    },
  };
}
