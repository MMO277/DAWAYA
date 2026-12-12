/**
 * Room ambience for the open world hospital.
 *
 * Everything here is synthesised in WebAudio: a few oscillators, one noise
 * buffer and scheduled blips. There are no audio files to download, so this
 * costs nothing in bundle size and nothing to decode on a phone.
 *
 * The graph is
 *
 *   zone sources -> zone gain -> zone low-pass -> master -> duck -> output
 *
 * Each room zone keeps its own sources running, and only the gain changes when
 * the player walks: the room they are in plays at full level, the rooms next to
 * it at a quarter through a heavy low-pass so they read as muffled through the
 * walls, and everything else is silent. Moving between rooms crossfades.
 */

export type AmbienceZone = 'er' | 'ward' | 'corridor' | 'pharmacy' | 'lab' | 'radiology';

export interface AmbienceSettings {
  enabled: boolean;
  muted: boolean;
  volume: number;
}

export interface AmbienceHandle {
  /** Called from a user gesture: creates or resumes the AudioContext. */
  resume: () => Promise<string>;
  setZone: (zone: AmbienceZone) => void;
  setDucked: (ducked: boolean) => void;
  setMuted: (muted: boolean) => void;
  setVolume: (volume: number) => void;
  /** 0..1 loudness of what is currently audible, for verification. */
  level: () => number;
  contextState: () => string;
  dispose: () => void;
}

interface BedSpec {
  /** Lowest hum frequency in Hz, 0 for no hum. */
  hum: number;
  humGain: number;
  /** Filtered noise for distant voices and room wash. */
  murmur: number;
  murmurLow: number;
  murmurHigh: number;
  /** Monitor blip: [min, max] seconds between beeps, 0 for none. */
  beepEvery: [number, number];
  beepFreq: number;
  beepGain: number;
  /** Short high clinks, seconds between them, 0 for none. */
  clinkEvery: [number, number];
  clinkGain: number;
  /** Trolley and footstep rattles, seconds between them, 0 for none. */
  rattleEvery: [number, number];
  rattleGain: number;
}

const BEDS: Record<AmbienceZone, BedSpec> = {
  // The ER is the busiest room, but the beeps still leave gaps: a student sits
  // in here for twenty minutes and a beep every second is torture.
  er: { hum: 55, humGain: 0.18, murmur: 0.14, murmurLow: 220, murmurHigh: 1400, beepEvery: [4, 7], beepFreq: 1046, beepGain: 0.07, clinkEvery: [0, 0], clinkGain: 0, rattleEvery: [18, 34], rattleGain: 0.07 },
  ward: { hum: 60, humGain: 0.09, murmur: 0.02, murmurLow: 140, murmurHigh: 700, beepEvery: [8, 12], beepFreq: 880, beepGain: 0.04, clinkEvery: [0, 0], clinkGain: 0, rattleEvery: [40, 70], rattleGain: 0.015 },
  corridor: { hum: 0, humGain: 0, murmur: 0.15, murmurLow: 200, murmurHigh: 1200, beepEvery: [0, 0], beepFreq: 0, beepGain: 0, clinkEvery: [0, 0], clinkGain: 0, rattleEvery: [9, 18], rattleGain: 0.09 },
  pharmacy: { hum: 90, humGain: 0.15, murmur: 0.02, murmurLow: 120, murmurHigh: 500, beepEvery: [0, 0], beepFreq: 0, beepGain: 0, clinkEvery: [6, 14], clinkGain: 0.045, rattleEvery: [0, 0], rattleGain: 0 },
  lab: { hum: 70, humGain: 0.12, murmur: 0.03, murmurLow: 160, murmurHigh: 900, beepEvery: [15, 25], beepFreq: 1320, beepGain: 0.03, clinkEvery: [10, 22], clinkGain: 0.03, rattleEvery: [0, 0], rattleGain: 0 },
  radiology: { hum: 50, humGain: 0.11, murmur: 0.02, murmurLow: 120, murmurHigh: 600, beepEvery: [20, 30], beepFreq: 700, beepGain: 0.03, clinkEvery: [0, 0], clinkGain: 0, rattleEvery: [0, 0], rattleGain: 0 },
};

/** Rooms you can hear from the room you are standing in. */
const NEIGHBOURS: Record<AmbienceZone, AmbienceZone[]> = {
  er: ['corridor', 'pharmacy'],
  ward: ['corridor'],
  corridor: ['er', 'pharmacy', 'lab', 'radiology', 'ward'],
  pharmacy: ['er', 'corridor'],
  lab: ['corridor', 'radiology'],
  radiology: ['corridor', 'lab'],
};

const FADE = 0.6;

interface Zone {
  gain: GainNode;
  filter: BiquadFilterNode;
  /** Schedule clocks for the blips. */
  timers: number[];
}

function pinkNoise(ctx: AudioContext): AudioBuffer {
  const seconds = 2;
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < length; i += 1) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99765 * b0 + white * 0.099046;
    b1 = 0.963 * b1 + white * 0.2965164;
    b2 = 0.57 * b2 + white * 1.0526913;
    data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.22;
  }
  return buffer;
}

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

export function createAmbience(settings: AmbienceSettings): AmbienceHandle {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let duck: GainNode | null = null;
  let analyser: AnalyserNode | null = null;
  let noise: AudioBuffer | null = null;
  const zones = new Map<AmbienceZone, Zone>();
  let currentZone: AmbienceZone = 'corridor';
  let ducked = false;
  let muted = settings.muted;
  let volume = settings.volume;

  const buildZone = (c: AudioContext, spec: BedSpec, zoneName: AmbienceZone): Zone => {
    const gain = c.createGain();
    gain.gain.value = 0;
    const filter = c.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 16000;
    filter.Q.value = 0.4;
    gain.connect(filter);
    filter.connect(master!);
    const timers: number[] = [];

    if (spec.hum > 0) {
      // A hum plus its octave, with a slow wobble so it never sits perfectly
      // still. Real plant noise breathes.
      [1, 2, 3].forEach((harmonic, index) => {
        const osc = c.createOscillator();
        osc.type = index === 0 ? 'sine' : 'triangle';
        osc.frequency.value = spec.hum * harmonic;
        const g = c.createGain();
        g.gain.value = spec.humGain / (index + 1.6);
        const wobble = c.createOscillator();
        wobble.type = 'sine';
        wobble.frequency.value = 0.05 + index * 0.017;
        const wobbleGain = c.createGain();
        wobbleGain.gain.value = spec.humGain * 0.12;
        wobble.connect(wobbleGain);
        wobbleGain.connect(g.gain);
        osc.connect(g);
        g.connect(gain);
        osc.start();
        wobble.start();
      });
    }

    if (spec.murmur > 0 && noise) {
      const src = c.createBufferSource();
      src.buffer = noise;
      src.loop = true;
      const band = c.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = (spec.murmurLow + spec.murmurHigh) / 2;
      band.Q.value = 0.8;
      const g = c.createGain();
      g.gain.value = spec.murmur;
      const swell = c.createOscillator();
      swell.type = 'sine';
      swell.frequency.value = 0.08;
      const swellGain = c.createGain();
      swellGain.gain.value = spec.murmur * 0.4;
      swell.connect(swellGain);
      swellGain.connect(g.gain);
      src.connect(band);
      band.connect(g);
      g.connect(gain);
      src.start();
      swell.start();
    }

    const schedule = (every: [number, number], play: () => void) => {
      if (every[0] <= 0) return;
      const tick = () => {
        play();
        timers.push(window.setTimeout(tick, rand(every[0], every[1]) * 1000));
      };
      timers.push(window.setTimeout(tick, rand(every[0], every[1]) * 1000));
    };

    // Monitor blip: two short tones, the way a bedside monitor actually sounds.
    schedule(spec.beepEvery, () => {
      if (!ctx || muted) return;
      const t = ctx.currentTime;
      [0, 0.16].forEach((offset) => {
        const osc = ctx!.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = spec.beepFreq;
        const g = ctx!.createGain();
        g.gain.setValueAtTime(0, t + offset);
        g.gain.linearRampToValueAtTime(spec.beepGain, t + offset + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + offset + 0.12);
        osc.connect(g);
        g.connect(gain);
        osc.start(t + offset);
        osc.stop(t + offset + 0.16);
      });
    });

    // Glass and vials in the pharmacy, test tubes in the lab.
    schedule(spec.clinkEvery, () => {
      if (!ctx || muted) return;
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = rand(1900, 3200);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(spec.clinkGain, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      osc.connect(g);
      g.connect(gain);
      osc.start(t);
      osc.stop(t + 0.2);
    });

    // Footsteps in the corridor, a trolley being wheeled in the ER.
    schedule(spec.rattleEvery, () => {
      if (!ctx || muted || !noise) return;
      const t = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = noise;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = zoneName === 'corridor' ? rand(400, 900) : rand(250, 600);
      band.Q.value = 1.1;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(spec.rattleGain, t + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
      src.connect(band);
      band.connect(g);
      g.connect(gain);
      src.start(t);
      src.stop(t + 0.8);
    });

    return { gain, filter, timers };
  };

  const applyMix = () => {
    if (!ctx) return;
    const now = ctx.currentTime;
    const near = new Set<AmbienceZone>([currentZone, ...NEIGHBOURS[currentZone]]);
    zones.forEach((zone, name) => {
      const isCurrent = name === currentZone;
      const isNeighbour = !isCurrent && near.has(name);
      const target = muted ? 0 : isCurrent ? 1 : isNeighbour ? 0.25 : 0;
      zone.gain.gain.setTargetAtTime(target, now, FADE / 3);
      // Neighbouring rooms arrive muffled, as if through a wall.
      zone.filter.frequency.setTargetAtTime(isCurrent ? 16000 : 700, now, FADE / 3);
    });
  };

  return {
    resume: async () => {
      if (!ctx) {
        const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        ctx = new Ctor();
        noise = pinkNoise(ctx);
        master = ctx.createGain();
        master.gain.value = volume;
        duck = ctx.createGain();
        duck.gain.value = ducked ? 0.3 : 1;
        analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        master.connect(duck);
        duck.connect(analyser);
        analyser.connect(ctx.destination);
        (Object.keys(BEDS) as AmbienceZone[]).forEach((name) => {
          zones.set(name, buildZone(ctx!, BEDS[name], name));
        });
        applyMix();
      }
      if (ctx.state === 'suspended') await ctx.resume();
      return ctx.state;
    },
    setZone: (zone) => {
      if (zone === currentZone) return;
      currentZone = zone;
      applyMix();
    },
    setDucked: (next) => {
      if (next === ducked) return;
      ducked = next;
      if (!ctx || !duck) return;
      // Pull the room back so it never fights a dialog or a toast, then bring
      // it back gently.
      duck.gain.setTargetAtTime(next ? 0.28 : 1, ctx.currentTime, next ? 0.12 : 0.35);
    },
    setMuted: (next) => {
      muted = next;
      applyMix();
    },
    setVolume: (next) => {
      volume = Math.min(1, Math.max(0, next));
      if (master && ctx) master.gain.setTargetAtTime(volume, ctx.currentTime, 0.1);
    },
    level: () => {
      if (!ctx || !analyser || muted) return 0;
      const data = new Uint8Array(analyser.fftSize);
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i += 1) {
        const v = (data[i] - 128) / 128;
        sum += v * v;
      }
      return Math.sqrt(sum / data.length);
    },
    contextState: () => (ctx ? ctx.state : 'none'),
    dispose: () => {
      zones.forEach((zone) => zone.timers.forEach((t) => window.clearTimeout(t)));
      zones.clear();
      if (ctx) {
        void ctx.close();
        ctx = null;
      }
    },
  };
}
