// Every sound in Tideforge is synthesised here with WebAudio: there is not one audio file in the
// project. The context stays closed until the first user gesture (browsers require it), and every
// call is safe to make while silent or muted.
//
// The palette is deliberately two-sided: warm bell and brass tones for the forge, the shards and the
// Beacon, low filtered noise for the sea and the tide. A run's whole story is audible.
//
// Under all of it sits an adaptive bed: two detuned oscillators and a filter that follow the stage and
// the clock. It starts quiet, sinks a little with every stage, and pushes forward in the last ten
// seconds before a rise — then drops to a hush while a Tide Charm holds the sea.
//
// The round's louder moments live here too: the shard chime climbs with the streak, the raging tide
// gets its own two-note klaxon and heavier wave, the anchor snaps when it spends itself, and the
// Beacon surge has an alarm that resolves into an open chord when it is survived.
//
// Mining has its own tier ladder in sound: each crack stage rises, the ore's tier sets the final
// pitch (Emberstone warm, Deepglass bright), and forging the Sunstone Pick answers with one clean
// brass note that is unlike any other craft.

export function createAudio() {
  let context = null;
  let master = null;
  let noiseBuffer = null;
  let muted = false;
  // The adaptive bed, built on the first mood call and then retuned in place.
  let pad = null;
  let mood = { stage: 1, urgency: 0, held: false };
  let moodKey = '';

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

  /** Build the ambient bed once: a low root, a fifth and a soft filter, faded in. */
  function ensurePad() {
    if (pad) return pad;
    const ctx = ensure();
    if (!ctx) return null;
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 340;
    gain.gain.value = 0.0001;
    gain.connect(filter).connect(master);
    const oscillators = [1, 1.5, 2].map((ratio, index) => {
      const oscillator = ctx.createOscillator();
      oscillator.type = index === 0 ? 'sine' : 'triangle';
      oscillator.frequency.value = 55 * ratio;
      oscillator.detune.value = index * 5 - 5;
      oscillator.connect(gain);
      oscillator.start();
      return { oscillator, ratio };
    });
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.045, now + 3);
    pad = { gain, filter, oscillators };
    return pad;
  }

  /**
   * Retune the bed to a stage/clock mood. Called every frame by the game; the work happens only when
   * the mood actually changes, so it costs nothing while nothing is happening.
   */
  function setMood(next) {
    const wanted = {
      stage: Math.max(1, Math.round(next.stage ?? 1)),
      urgency: Math.max(0, Math.min(2, Math.round(next.urgency ?? 0))),
      held: !!next.held,
    };
    const key = `${wanted.stage}:${wanted.urgency}:${wanted.held ? 1 : 0}`;
    mood = wanted;
    if (key === moodKey) return;
    moodKey = key;
    const built = ensurePad();
    const ctx = context;
    if (!built || !ctx) return;
    const now = ctx.currentTime;
    // A later stage sits a little lower; urgency opens the filter and lifts the bed.
    const root = Math.max(38, 55 / Math.pow(1.045, wanted.stage - 1));
    for (const voice of built.oscillators) voice.oscillator.frequency.setTargetAtTime(root * voice.ratio, now, 0.6);
    const level = wanted.held ? 0.02 : 0.04 + wanted.urgency * 0.022;
    built.gain.gain.setTargetAtTime(level, now, wanted.held ? 0.35 : 0.9);
    built.filter.frequency.setTargetAtTime(300 + wanted.urgency * 320, now, 0.7);
  }

  return {
    unlock() {
      ensure();
    },
    /** A new stage begins: retune the bed and ring one low, warm note. */
    setStage(stage) {
      mood = { stage: Math.max(1, Math.round(stage)), urgency: 0, held: false };
      moodKey = '';
      setMood(mood);
      tone(110, 1.4, { type: 'triangle', gain: 0.14, slideTo: 98 });
      tone(220, 1.1, { type: 'sine', gain: 0.07, delay: 0.12 });
    },
    setMood,
    /** The stage-clear flourish: a rising fourth and a bell over it, brighter than a shard chime. */
    stageClear() {
      [392, 523.25, 659.25, 1046.5].forEach((frequency, index) => {
        tone(frequency, 0.9, { type: 'triangle', gain: 0.2, delay: index * 0.12 });
      });
      tone(2093, 1.3, { type: 'sine', gain: 0.09, delay: 0.5 });
      noise(0.9, 1400, 0.14, 'highpass', 0.1);
    },
    get muted() {
      return muted;
    },
    /** What the adaptive bed is currently tuned to, for the console and the checks. */
    get mood() {
      return { ...mood };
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
    /** One crack stage of a block giving way: the pitch climbs with the stage and the ore's tier. */
    crackHit(stage = 1, tier = 1) {
      const lift = Math.pow(2, Math.min(3, Math.max(0, stage - 1)) / 12);
      noise(0.07, 1500 * lift + tier * 220, 0.22, 'bandpass');
      tone((300 + tier * 90) * lift, 0.08, { type: 'square', gain: 0.07, slideTo: 160 + tier * 40 });
    },
    /** A block breaking free: the higher the tier, the brighter the ring under the thud. */
    oreBreak(tier = 1) {
      noise(0.18, 700 + tier * 320, 0.42, 'highpass');
      tone(150 + tier * 60, 0.18, { type: 'triangle', gain: 0.26, slideTo: 85 + tier * 25 });
      if (tier > 1) tone(880 * tier, 0.2, { type: 'sine', gain: 0.08, delay: 0.02 });
    },
    /** The Sunstone Pick is forged: one clean brass note, then a picked harmonic over it. */
    pickForged() {
      noise(0.1, 2800, 0.22, 'bandpass');
      tone(523.25, 0.45, { type: 'triangle', gain: 0.24, slideTo: 659.25 });
      tone(1318.5, 0.55, { type: 'sine', gain: 0.1, delay: 0.06 });
    },
    /** The Deepglass Pick: the brass note a fifth higher, with a glassy ring that the first pick lacks. */
    deepglassPickForged() {
      noise(0.12, 3600, 0.24, 'bandpass');
      tone(783.99, 0.5, { type: 'triangle', gain: 0.22, slideTo: 987.77 });
      tone(1568, 0.9, { type: 'sine', gain: 0.12, delay: 0.05 });
      tone(2093, 0.7, { type: 'sine', gain: 0.07, delay: 0.13 });
      noise(0.5, 5200, 0.08, 'highpass', 0.08);
    },
    /** The Beacon Platform is forged: a low Sunstone thump and a flat, steadying fifth. */
    platformForged() {
      noise(0.14, 1800, 0.3, 'bandpass');
      tone(261.63, 0.6, { type: 'triangle', gain: 0.24, slideTo: 246.94 });
      tone(392, 0.8, { type: 'sine', gain: 0.12, delay: 0.04 });
    },
    /** A swing of the pick, pitched by tier: bare hands thud, the deep pick rings. */
    swing(tier = 0) {
      const level = Math.max(0, Math.min(2, Math.floor(Number(tier) || 0)));
      noise(0.06, 900 + level * 700, 0.12 + level * 0.03, 'bandpass');
      if (level > 0) tone(220 * (1 + level * 0.5), 0.07, { type: 'triangle', gain: 0.04, slideTo: 180 });
    },
    /** A Shield earned: two clean, rising notes, the collection reward's own sound. */
    shieldGain() {
      tone(659.25, 0.28, { type: 'sine', gain: 0.16, slideTo: 783.99 });
      tone(1046.5, 0.5, { type: 'sine', gain: 0.1, delay: 0.09 });
      noise(0.18, 2400, 0.12, 'bandpass', 0.02);
    },
    /** The Shield spends itself on a sea-fall: a bright crack, then a low wash-up. */
    shieldBreak() {
      noise(0.5, 1400, 0.4, 'highpass');
      tone(1318.5, 0.22, { type: 'square', gain: 0.12, slideTo: 392 });
      tone(98, 0.7, { type: 'sine', gain: 0.28, slideTo: 60, delay: 0.08 });
      noise(0.8, 320, 0.3, 'lowpass', 0.12);
    },
    /** A Beacon Platform set: a warm chime under the thunk, because it is a structure, not a wall. */
    platformSet() {
      noise(0.12, 420, 0.3, 'lowpass');
      tone(392, 0.35, { type: 'sine', gain: 0.16, slideTo: 523.25 });
      tone(783.99, 0.5, { type: 'sine', gain: 0.08, delay: 0.05 });
    },
    /** Discovering a named landmark: a short, soft two-note motif under the ambience. */
    landmarkFound() {
      tone(587.3, 0.5, { type: 'sine', gain: 0.09 });
      tone(880, 0.6, { type: 'sine', gain: 0.07, delay: 0.12 });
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
    /**
     * The pickup chime. Its pitch climbs a semitone per streak step, so a run of quick shards is
     * audible as a rising phrase rather than the same bell three times.
     */
    shardChime(streak = 1) {
      const lift = Math.pow(2, Math.min(7, Math.max(0, Math.round(streak) - 1)) / 12);
      [880, 1174.7, 1568].forEach((frequency, index) => {
        tone(frequency * lift, 0.55, { type: 'sine', gain: 0.22, delay: index * 0.07 });
      });
      tone(261.6 * lift, 0.4, { type: 'triangle', gain: 0.12 });
    },
    /** The anchor spends itself: a heavy snap and a low settle, so a held column is heard. */
    anchorHold() {
      noise(0.18, 520, 0.4, 'bandpass');
      tone(146.8, 0.5, { type: 'triangle', gain: 0.26, slideTo: 110 });
      tone(293.7, 0.35, { type: 'sine', gain: 0.1, delay: 0.05 });
    },
    /** Five seconds before a raging tide: a rising two-note klaxon, unlike the ordinary swell. */
    ragingWarn() {
      [233.1, 233.1, 349.2].forEach((frequency, index) => {
        tone(frequency, 0.34, { type: 'square', gain: 0.09, delay: index * 0.3 });
      });
      noise(0.45, 900, 0.16, 'bandpass', 0.3);
    },
    /** The double wave itself: a bigger, faster version of the ordinary rise. */
    ragingRise() {
      noise(1.3, 240, 0.6, 'lowpass');
      tone(72, 1.2, { type: 'sawtooth', gain: 0.32, slideTo: 32 });
      noise(0.9, 1600, 0.24, 'highpass', 0.12);
    },
    /** The Beacon's surge alarm: three urgent klaxons over a deep rumble. */
    surgeAlarm() {
      [0, 0.42, 0.84].forEach((delay) => {
        tone(392, 0.34, { type: 'square', gain: 0.12, delay });
        tone(261.6, 0.34, { type: 'sawtooth', gain: 0.1, delay: delay + 0.02 });
      });
      noise(2.2, 180, 0.4, 'lowpass');
    },
    /** The surge is survived: the alarm resolves into an open chord. */
    surgeClear() {
      [329.6, 415.3, 493.9, 659.3].forEach((frequency, index) => {
        tone(frequency, 1.2, { type: 'triangle', gain: 0.16, delay: index * 0.1 });
      });
    },
    /** A perfect stage: a bright little run over the stage-clear flourish. */
    perfectBonus() {
      [1046.5, 1318.5, 1568, 2093].forEach((frequency, index) => {
        tone(frequency, 0.6, { type: 'sine', gain: 0.12, delay: index * 0.08 });
      });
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
