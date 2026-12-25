// The map's soundscape, placed around the camera so it pans and fades as
// students move the map. Zoomed in, they hear what is near: water by the
// river, birds over the woods and parks, machinery at pits, mines and lumber
// camps, hammering where a building just went up. Zoomed out, those fade
// into wind and a low hum of the towns, louder the more people live there.
// Under it all, a soft music bed follows how the city is doing. Every sound
// is synthesized (no files).
//
// The maths that places and mixes sounds is pure and tested; the Ambience
// class plays the result with Web Audio. It starts only after a click or key
// press on the page (browsers require one) and stays quiet while muted.

import { GROWTH_MIN_HAPPINESS } from "@cs/idle";

// Where the camera hears from: the point of the ground at the centre of the
// view, which way is "right" on screen, and how far it hears clearly (half
// the view's width, in world units; smaller when zoomed in).
export interface Listener {
  x: number;
  z: number;
  rightX: number;
  rightZ: number;
  hear: number;
}

export interface Placed {
  gain: number;
  pan: number;
}

export type Point = readonly [x: number, z: number];

// A sound at (x, z): full volume at the centre of the view, a third at its
// edge, fading after; panned by how far left or right of centre it is, never
// fully into one speaker.
export function placeSound(listener: Listener, x: number, z: number): Placed {
  const dx = x - listener.x;
  const dz = z - listener.z;
  const hear = Math.max(listener.hear, 0.5);
  const far = Math.hypot(dx, dz) / hear;
  const side = (dx * listener.rightX + dz * listener.rightZ) / hear;
  return {
    gain: 1 / (1 + 2 * far * far),
    pan: Math.min(Math.max(side, -1), 1) * 0.8,
  };
}

// Many sources of one sound (every water tile, say) heard as one: louder with
// more of them nearby but never above 1, panned toward where most of it is.
export function mixCluster(
  listener: Listener,
  points: readonly Point[],
): Placed {
  let quiet = 1;
  let weight = 0;
  let pan = 0;
  for (const [x, z] of points) {
    const placed = placeSound(listener, x, z);
    // Each tile alone is soft; together they add up.
    const g = placed.gain * 0.35;
    quiet *= 1 - g;
    weight += g;
    pan += placed.pan * g;
  }
  return { gain: 1 - quiet, pan: weight > 0 ? pan / weight : 0 };
}

// The music bed's voices, quietest city first: a drone and its fifth always,
// then a third, an octave and a high shimmer as the population passes each
// step. Below the happiness people need to move in, the third turns minor.
export const MUSIC_STEPS = [0, 0, 8, 15, 25] as const;

export interface MusicMix {
  // Gain 0..1 for each voice in MUSIC_STEPS order.
  voices: number[];
  minor: boolean;
  // 0..1: how open the pad's filter is.
  brightness: number;
}

export function musicMix(population: number, happiness: number): MusicMix {
  const people = Math.max(population, 0);
  return {
    voices: MUSIC_STEPS.map((step) => (people >= step ? 1 : 0)),
    minor: happiness < GROWTH_MIN_HAPPINESS,
    brightness: Math.min(people / 30, 1),
  };
}

export interface Soundscape {
  water: readonly Point[];
  // Each woods' tiles, and how many birds it still has (0..1).
  woods: readonly { points: readonly Point[]; life: number }[];
  parks: readonly Point[];
  // Pits, mines and lumber camps that ran on the last tick.
  machines: readonly Point[];
  // Buildings put up in the last few seconds.
  sites: readonly Point[];
  // Everyone on the map, for the hum of the towns.
  people: number;
  // The city the music follows.
  population: number;
  happiness: number;
}

export interface AmbienceMix {
  wind: number;
  hum: number;
  water: Placed;
  birds: Placed;
  machines: Placed;
  building: Placed;
  music: MusicMix;
}

// How zoomed in the camera is, 0 (the whole map) to 1 (a few tiles), eased
// so near and far sounds cross-fade smoothly.
export const NEAR_HEAR = 4;
export const FAR_HEAR = 12;

export function closeness(hear: number): number {
  const t = Math.min(
    Math.max((FAR_HEAR - hear) / (FAR_HEAR - NEAR_HEAR), 0),
    1,
  );
  return t * t * (3 - 2 * t);
}

// The hum of the towns, 0..1: grows with the people on the map, full at 100.
export function townHum(people: number): number {
  return Math.sqrt(Math.min(Math.max(people, 0) / 100, 1));
}

// Everything the player should hear from where the camera is now.
export function ambienceMix(
  listener: Listener,
  scape: Soundscape,
): AmbienceMix {
  const near = closeness(listener.hear);
  // Near sounds never quite vanish zoomed out; far ones fade in.
  const nearLevel = 0.2 + 0.8 * near;
  const scale = (placed: Placed): Placed => ({
    gain: placed.gain * nearLevel,
    pan: placed.pan,
  });
  let birds = mixCluster(listener, scape.parks);
  for (const woods of scape.woods) {
    const placed = mixCluster(listener, woods.points);
    const gain = placed.gain * Math.min(Math.max(woods.life, 0), 1);
    if (gain > birds.gain) birds = { gain, pan: placed.pan };
  }
  return {
    wind: 0.4 + 0.6 * (1 - near),
    hum: townHum(scape.people) * (1 - near),
    water: scale(mixCluster(listener, scape.water)),
    birds: scale(birds),
    machines: scale(mixCluster(listener, scape.machines)),
    building: scale(mixCluster(listener, scape.sites)),
    music: musicMix(scape.population, scape.happiness),
  };
}

// How long a new building keeps the hammers going, in seconds.
export const BUILDING_SECONDS = 10;

// Buildings first seen less than BUILDING_SECONDS ago.
export function buildingSites(
  firstSeen: ReadonlyMap<string, { at: number; point: Point }>,
  now: number,
): Point[] {
  const sites: Point[] = [];
  for (const { at, point } of firstSeen.values()) {
    if (now - at >= 0 && now - at < BUILDING_SECONDS) sites.push(point);
  }
  return sites;
}

// The device-wide mute the game's sound effects use (sound.ts), so a muted
// device stays silent here too.
const MUTE_KEY = "citysettlers:muted";

export function storedMute(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

// Loudest each layer gets, before the master volume. Quiet on purpose: a
// classroom may have 30 devices playing.
const LEVEL = {
  master: 0.9,
  wind: 0.035,
  water: 0.05,
  chirp: 0.022,
  knock: 0.04,
  machines: 0.05,
  hum: 0.03,
  voice: 0.011,
};
// Seconds a change in the mix takes to settle, so panning never jumps.
const GLIDE = 0.25;
// A low A, and the pad's intervals over it.
const ROOT = 110;
const VOICE_RATIOS = [1, 1.5, 0, 2, 2.245];
const MAJOR_THIRD = 1.26;
const MINOR_THIRD = 1.189;

interface Bus {
  gain: GainNode;
  pan: StereoPannerNode;
}

export class Ambience {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private wind: GainNode | null = null;
  private water: Bus | null = null;
  private birds: Bus | null = null;
  private building: Bus | null = null;
  private machines: Bus | null = null;
  private hum: GainNode | null = null;
  private voices: GainNode[] = [];
  private thirds: { major: GainNode; minor: GainNode } | null = null;
  private padFilter: BiquadFilterNode | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private mix: AmbienceMix | null = null;
  private on = false;
  private seed = 1;

  // Call from a click or key press: browsers only start audio from one.
  start(): void {
    if (this.context || typeof AudioContext === "undefined") return;
    try {
      this.build(new AudioContext());
    } catch {
      // No audio on this device; the map works without it.
      this.context = null;
    }
  }

  get started(): boolean {
    return this.context !== null;
  }

  // Asks the browser to play; true once it does. Until the page may make
  // sound the browser neither starts nor refuses, so this may never settle.
  async resume(): Promise<boolean> {
    const { context } = this;
    if (!context) return false;
    try {
      await context.resume();
    } catch {
      return false;
    }
    return context.state === "running";
  }

  setOn(on: boolean): void {
    this.on = on;
    const { context, master } = this;
    if (!context || !master) return;
    const now = context.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setTargetAtTime(on ? LEVEL.master : 0, now, 0.4);
    if (on && context.state === "suspended") context.resume().catch(() => {});
    if (!on) {
      // Suspend once faded, so a muted page costs no audio work.
      setTimeout(() => {
        if (!this.on && this.context?.state === "running") {
          this.context.suspend().catch(() => {});
        }
      }, 1500);
    }
  }

  // Pauses audio while the tab is hidden.
  setVisible(visible: boolean): void {
    const { context } = this;
    if (!context) return;
    if (visible && this.on) context.resume().catch(() => {});
    if (!visible) context.suspend().catch(() => {});
  }

  apply(mix: AmbienceMix): void {
    this.mix = mix;
    const { context } = this;
    if (!context || context.state !== "running") return;
    const now = context.currentTime;
    const set = (param: AudioParam, value: number) =>
      param.setTargetAtTime(value, now, GLIDE);
    if (this.wind) set(this.wind.gain, mix.wind * LEVEL.wind);
    if (this.water) {
      set(this.water.gain.gain, mix.water.gain * LEVEL.water);
      set(this.water.pan.pan, mix.water.pan);
    }
    if (this.hum) set(this.hum.gain, mix.hum * LEVEL.hum);
    if (this.machines) {
      set(this.machines.gain.gain, mix.machines.gain * LEVEL.machines);
      set(this.machines.pan.pan, mix.machines.pan);
    }
    if (this.birds) set(this.birds.pan.pan, mix.birds.pan);
    if (this.building) set(this.building.pan.pan, mix.building.pan);
    // Music changes slowly, like a mood.
    const slow = (param: AudioParam, value: number) =>
      param.setTargetAtTime(value, now, 2.5);
    mix.music.voices.forEach((on, i) => {
      const voice = this.voices[i];
      if (voice) slow(voice.gain, on * LEVEL.voice);
    });
    if (this.thirds) {
      const third = mix.music.voices[2] ?? 0;
      slow(this.thirds.major.gain, mix.music.minor ? 0 : third);
      slow(this.thirds.minor.gain, mix.music.minor ? third : 0);
    }
    if (this.padFilter) {
      slow(this.padFilter.frequency, 500 + 1300 * mix.music.brightness);
    }
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.context?.close().catch(() => {});
    this.context = null;
  }

  private build(context: AudioContext) {
    this.context = context;
    const master = context.createGain();
    master.gain.value = 0;
    master.connect(context.destination);
    this.master = master;

    // Two seconds of noise, looped, is the raw stuff of wind and water.
    const noise = context.createBuffer(
      1,
      context.sampleRate * 2,
      context.sampleRate,
    );
    const data = noise.getChannelData(0);
    let n = 0x2545f491;
    for (let i = 0; i < data.length; i++) {
      n ^= n << 13;
      n ^= n >>> 17;
      n ^= n << 5;
      data[i] = ((n >>> 0) / 4294967296) * 2 - 1;
    }
    const loop = (offset: number) => {
      const source = context.createBufferSource();
      source.buffer = noise;
      source.loop = true;
      source.start(0, offset);
      return source;
    };
    const lfo = (rate: number, depth: number, target: AudioParam) => {
      const osc = context.createOscillator();
      const amount = context.createGain();
      osc.frequency.value = rate;
      amount.gain.value = depth;
      osc.connect(amount).connect(target);
      osc.start();
    };
    const bus = (): Bus => {
      const gain = context.createGain();
      const pan = context.createStereoPanner();
      gain.gain.value = 0;
      gain.connect(pan).connect(master);
      return { gain, pan };
    };

    // Wind: noise through a band that slowly sweeps, like gusts.
    const windBand = context.createBiquadFilter();
    windBand.type = "bandpass";
    windBand.frequency.value = 420;
    windBand.Q.value = 0.8;
    lfo(0.08, 260, windBand.frequency);
    this.wind = context.createGain();
    this.wind.gain.value = 0;
    loop(0).connect(windBand).connect(this.wind).connect(master);

    // Water: low, rolling noise with a slow swell.
    const waterLow = context.createBiquadFilter();
    waterLow.type = "lowpass";
    waterLow.frequency.value = 650;
    lfo(0.23, 180, waterLow.frequency);
    this.water = bus();
    loop(0.7).connect(waterLow).connect(this.water.gain);

    // Machinery: a low rumble that chugs a few times a second.
    const rumble = context.createBiquadFilter();
    rumble.type = "lowpass";
    rumble.frequency.value = 260;
    const chug = context.createGain();
    chug.gain.value = 0.6;
    lfo(2.6, 0.4, chug.gain);
    this.machines = bus();
    loop(1.3).connect(rumble).connect(chug).connect(this.machines.gain);

    // The towns' hum: a deep tone over dark, distant noise.
    this.hum = context.createGain();
    this.hum.gain.value = 0;
    this.hum.connect(master);
    const humLow = context.createBiquadFilter();
    humLow.type = "lowpass";
    humLow.frequency.value = 140;
    loop(0.4).connect(humLow).connect(this.hum);
    const humTone = context.createOscillator();
    const humToneLevel = context.createGain();
    humTone.frequency.value = 55;
    humToneLevel.gain.value = 0.35;
    humTone.connect(humToneLevel).connect(this.hum);
    humTone.start();

    // Birds and hammers are short notes scheduled below.
    this.birds = bus();
    this.birds.gain.gain.value = 1;
    this.building = bus();
    this.building.gain.gain.value = 1;

    // The music bed: soft triangle voices through a slowly breathing filter.
    const pad = context.createBiquadFilter();
    pad.type = "lowpass";
    pad.frequency.value = 600;
    pad.Q.value = 0.5;
    lfo(0.05, 120, pad.frequency);
    pad.connect(master);
    this.padFilter = pad;
    const tone = (frequency: number, detune: number, into: AudioNode) => {
      const osc = context.createOscillator();
      osc.type = "triangle";
      osc.frequency.value = frequency;
      osc.detune.value = detune;
      osc.connect(into);
      osc.start();
    };
    const fader = (into: AudioNode) => {
      const gain = context.createGain();
      gain.gain.value = 0;
      gain.connect(into);
      return gain;
    };
    // One level per voice; the third's level feeds a major and a minor
    // third, and apply() fades between them.
    this.voices = VOICE_RATIOS.map(() => fader(pad));
    VOICE_RATIOS.forEach((ratio, i) => {
      if (ratio > 0) tone(ROOT * ratio, (i - 2) * 3, this.voices[i]!);
    });
    const major = fader(this.voices[2]!);
    const minor = fader(this.voices[2]!);
    tone(ROOT * MAJOR_THIRD, 0, major);
    tone(ROOT * MINOR_THIRD, 0, minor);
    this.thirds = { major, minor };

    this.timer = setInterval(() => this.schedule(), 200);
    this.setOn(this.on);
    if (this.mix) this.apply(this.mix);
  }

  // A tiny random generator for when birds sing and hammers knock.
  private random(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  private schedule() {
    const { context, mix } = this;
    if (!context || !mix || context.state !== "running" || !this.on) return;
    const now = context.currentTime;
    if (this.birds && mix.birds.gain > 0.02 && this.random() < 0.18) {
      const notes = 2 + Math.floor(this.random() * 3);
      const pitch = 2400 + this.random() * 1600;
      for (let i = 0; i < notes; i++) {
        this.chirp(now + i * 0.11, pitch * (1 + i * 0.04), mix.birds.gain);
      }
    }
    if (this.building && mix.building.gain > 0.02 && this.random() < 0.5) {
      this.knock(now, mix.building.gain);
      if (this.random() < 0.6) this.knock(now + 0.16, mix.building.gain * 0.8);
    }
  }

  private chirp(at: number, pitch: number, level: number) {
    const { context, birds } = this;
    if (!context || !birds) return;
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(pitch, at);
    osc.frequency.exponentialRampToValueAtTime(pitch * 1.45, at + 0.07);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(LEVEL.chirp * level, at + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.09);
    osc.connect(gain).connect(birds.gain);
    osc.start(at);
    osc.stop(at + 0.12);
  }

  private knock(at: number, level: number) {
    const { context, building } = this;
    if (!context || !building) return;
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(320, at);
    osc.frequency.exponentialRampToValueAtTime(140, at + 0.06);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(LEVEL.knock * level, at + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.1);
    osc.connect(gain).connect(building.gain);
    osc.start(at);
    osc.stop(at + 0.12);
  }
}

// What a browser may count as the click that allows sound. The end of a tap
// counts and its start (pointerdown) doesn't.
const GESTURES = ["pointerup", "touchend", "click", "keydown"] as const;

// Starts the engine as soon as the browser allows sound: now if the page has
// been used before (`used`), and otherwise on a tap, click or key press.
// Keeps trying until it plays, because some browsers only allow sound asked
// for inside the tap itself. Returns how to stop trying.
export function startWhenAllowed(
  engine: Pick<Ambience, "start" | "resume">,
  page: EventTarget,
  used: boolean,
): () => void {
  const begin = () => {
    engine.start();
    void engine.resume().then((playing) => {
      if (playing) stop();
    });
  };
  const stop = () => {
    for (const type of GESTURES) page.removeEventListener(type, begin);
  };
  for (const type of GESTURES) page.addEventListener(type, begin);
  if (used) begin();
  return stop;
}
