// Every sound in Tideforge is synthesised here with WebAudio: there is not one audio file in the
// project. The context stays closed until the first user gesture (browsers require it), and every
// call is safe to make while silent or muted.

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
      master.connect(context.destination);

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
  function noise(duration, frequency, gain, type = 'bandpass') {
    const ctx = ensure();
    if (!ctx || muted) return;

    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = 1.1;
    const envelope = ctx.createGain();
    const now = ctx.currentTime;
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
    shardChime() {
      [880, 1174.7, 1568].forEach((frequency, index) => {
        tone(frequency, 0.55, { type: 'sine', gain: 0.22, delay: index * 0.07 });
      });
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
    tideRise() {
      noise(0.9, 300, 0.5, 'lowpass');
      tone(96, 1.0, { type: 'sine', gain: 0.4, slideTo: 40 });
    },
    winFanfare() {
      [523.25, 659.25, 783.99, 1046.5].forEach((frequency, index) => {
        tone(frequency, 0.7, { type: 'triangle', gain: 0.26, delay: index * 0.13 });
      });
      tone(1568, 1.6, { type: 'sine', gain: 0.2, delay: 0.6 });
    },
    loseDescent() {
      tone(320, 1.7, { type: 'sine', gain: 0.3, slideTo: 42 });
      tone(160, 1.9, { type: 'triangle', gain: 0.2, slideTo: 34, delay: 0.1 });
    },
    splash() {
      noise(0.5, 700, 0.45, 'lowpass');
    },
  };
}
