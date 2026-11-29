// Every sound in Tideforge is synthesised here with WebAudio: there is not one audio file in the
// project. The context stays closed until the first user gesture (browsers require it), and every
// call is safe to make while silent or muted.
//
// The palette is deliberately two-sided: warm bell and brass tones for the forge, the shards and the
// Beacon, low filtered noise for the sea and the tide. A run's whole story is audible.

export function createAudio() {
  let context = null;
  let master = null;
  let noiseBuffer = null;
  let muted = false;

  function ensure() {
    if (!context) {
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return null;
      context = new AudioCtor();
      master = context.createGain();
      master.gain.value = 0.32;
      // A compressor keeps a tide rise, a shard chime and a forge clang from clipping when they land
      // together, which is exactly when they do.
      const limiter = context.createDynamicsCompressor();
      limiter.threshold.value = -12;
      limiter.knee.value = 18;
      limiter.ratio.value = 4;
      limiter.attack.value = 0.004;
      limiter.release.value = 0.16;
      master.connect(limiter).connect(context.destination);

      const frames = Math.floor(context.sampleRate * 0.4);
      noiseBuffer = context.createBuffer(1, frames, context.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < frames; i += 1) data[i] = Math.random() * 2 - 1;
    }
    if (context.state === 'suspended') context.resume();
    return context;
  }

  /** A short envelope-shaped oscillator note, optionally sliding to another frequency. */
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
    const oscillator = ctx.createOscillator();
    const envelope = ctx.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    if (slideTo !== null) {
      oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), start + duration);
    }
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.exponentialRampToValueAtTime(gain, start + attack);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(envelope).connect(master);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.05);
  }

  /** A filtered burst of white noise: the thud and splash half of the kit. */
  function noise(duration, frequency, gain, type = 'bandpass', delay = 0) {
    const ctx = ensure();
    if (!ctx || muted) return;

    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = 1.1;
    const envelope = ctx.createGain();
    const now = ctx.currentTime + delay;
    envelope.gain.setValueAtTime(gain, now);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    source.connect(filter).connect(envelope).connect(master);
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
      noise(0.16, 900 + Math.random() * 500, 0.5, 'highpass');
      tone(180 + Math.random() * 60, 0.12, { type: 'triangle', gain: 0.28, slideTo: 90 });
    },
    placeThunk() {
      noise(0.1, 420, 0.35, 'lowpass');
      tone(140, 0.14, { type: 'sine', gain: 0.4, slideTo: 90 });
    },
    /** The little spark a freshly placed block makes as it sets into Sunstone. */
    hardenSpark() {
      [1046.5, 1396.9, 2093].forEach((frequency, index) => {
        tone(frequency, 0.22, { type: 'sine', gain: 0.08, delay: index * 0.03 });
      });
    },
    shardChime() {
      [880, 1174.7, 1568].forEach((frequency, index) => {
        tone(frequency, 0.55, { type: 'sine', gain: 0.22, delay: index * 0.07 });
      });
      tone(261.6, 0.4, { type: 'triangle', gain: 0.12 });
    },
    /** An anvil: brass thump plus a bright ring, for a successful craft. */
    forgeClang() {
      noise(0.13, 2400, 0.34, 'bandpass');
      tone(392, 0.5, { type: 'triangle', gain: 0.24, slideTo: 300 });
      tone(784, 0.6, { type: 'sine', gain: 0.16, delay: 0.02 });
      tone(1046.5, 0.42, { type: 'sine', gain: 0.1, delay: 0.04 });
    },
    deny() {
      tone(196, 0.16, { type: 'square', gain: 0.1, slideTo: 150 });
    },
    /** The charm's chant: a rising fifth that settles, while the sea holds still. */
    charmChant(seconds = 20) {
      [392, 523.25, 659.25, 783.99].forEach((frequency, index) => {
        tone(frequency, Math.min(1.6, seconds * 0.1), {
          type: 'sine',
          gain: 0.16,
          delay: index * 0.09,
        });
      });
      noise(0.7, 520, 0.2, 'lowpass');
    },
    tideSwell(seconds = 5) {
      const ctx = ensure();
      if (!ctx || muted) return;
      const oscillator = ctx.createOscillator();
      const envelope = ctx.createGain();
      oscillator.type = 'sawtooth';
      const now = ctx.currentTime;
      oscillator.frequency.setValueAtTime(46, now);
      oscillator.frequency.linearRampToValueAtTime(132, now + seconds);
      envelope.gain.setValueAtTime(0.0001, now);
      envelope.gain.linearRampToValueAtTime(0.09, now + seconds * 0.85);
      envelope.gain.linearRampToValueAtTime(0.0001, now + seconds + 0.5);
      oscillator.connect(envelope).connect(master);
      oscillator.start(now);
      oscillator.stop(now + seconds + 0.6);
    },
    tideResume() {
      noise(0.5, 260, 0.3, 'lowpass');
      tone(58, 0.8, { type: 'sawtooth', gain: 0.12, slideTo: 40 });
    },
    tideRise() {
      noise(0.9, 300, 0.5, 'lowpass');
      tone(96, 1.0, { type: 'sine', gain: 0.4, slideTo: 40 });
      noise(1.2, 1200, 0.22, 'highpass', 0.05);
    },
    /** The Beacon's flat, cold answer when the shards are not all there. */
    beaconCold() {
      tone(174.6, 0.7, { type: 'sine', gain: 0.16, slideTo: 130 });
      tone(130.8, 0.9, { type: 'triangle', gain: 0.12 });
    },
    winFanfare() {
      [523.25, 659.25, 783.99, 1046.5].forEach((frequency, index) => {
        tone(frequency, 0.7, { type: 'triangle', gain: 0.26, delay: index * 0.13 });
      });
      tone(1568, 1.6, { type: 'sine', gain: 0.2, delay: 0.6 });
      tone(261.6, 1.8, { type: 'sine', gain: 0.18, delay: 0.1 });
    },
    loseDescent() {
      tone(320, 1.7, { type: 'sine', gain: 0.3, slideTo: 42 });
      tone(160, 1.9, { type: 'triangle', gain: 0.2, slideTo: 34, delay: 0.1 });
    },
    splash() {
      noise(0.5, 700, 0.45, 'lowpass');
      noise(0.7, 300, 0.3, 'bandpass', 0.06);
    },
  };
}
