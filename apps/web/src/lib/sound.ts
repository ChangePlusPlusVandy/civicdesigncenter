// Little synthesized sounds, so there are no audio files to load. Quiet by
// design: a classroom may have 30 devices playing at once. Students can mute
// (remembered per device).

export type Sound =
  | "build"
  | "upgrade"
  | "coin"
  | "trade"
  | "goal"
  | "error"
  | "notify"
  | "bell"
  | "warning"
  // The projector's stings for the big moments (cinematic cues).
  | "season"
  | "meeting"
  | "finale";

type Note = [
  frequency: number,
  start: number,
  length: number,
  type?: OscillatorType,
];

const SOUNDS: Record<Sound, Note[]> = {
  build: [
    [523, 0, 0.12, "triangle"],
    [784, 0.08, 0.18, "triangle"],
  ],
  upgrade: [
    [523, 0, 0.1, "triangle"],
    [659, 0.08, 0.1, "triangle"],
    [988, 0.16, 0.22, "triangle"],
  ],
  coin: [
    [1319, 0, 0.06, "square"],
    [1760, 0.05, 0.12, "square"],
  ],
  trade: [
    [587, 0, 0.12, "sine"],
    [880, 0.1, 0.16, "sine"],
  ],
  goal: [
    [523, 0, 0.12, "triangle"],
    [659, 0.1, 0.12, "triangle"],
    [784, 0.2, 0.12, "triangle"],
    [1047, 0.3, 0.35, "triangle"],
  ],
  error: [[180, 0, 0.18, "sawtooth"]],
  notify: [
    [880, 0, 0.1, "sine"],
    [1175, 0.12, 0.14, "sine"],
  ],
  bell: [
    [659, 0, 0.6, "sine"],
    [988, 0, 0.5, "sine"],
  ],
  warning: [
    [440, 0, 0.18, "square"],
    [330, 0.2, 0.25, "square"],
  ],
  // A rising major chord that rings on: a new chapter.
  season: [
    [392, 0, 0.9, "sine"],
    [494, 0.12, 0.8, "sine"],
    [587, 0.24, 0.7, "sine"],
    [784, 0.36, 1.1, "triangle"],
  ],
  // Two low knocks, like a gavel.
  meeting: [
    [196, 0, 0.16, "triangle"],
    [196, 0.26, 0.22, "triangle"],
  ],
  // A short fanfare that resolves.
  finale: [
    [523, 0, 0.18, "triangle"],
    [523, 0.18, 0.18, "triangle"],
    [784, 0.36, 0.3, "triangle"],
    [659, 0.7, 0.22, "triangle"],
    [1047, 0.92, 1.2, "triangle"],
    [523, 0.92, 1.2, "sine"],
  ],
};

// How long a sound rings, in seconds, from its first note to the last one's
// end. The stings stay short so a moment never drags.
export function soundLength(sound: Sound): number {
  return Math.max(...SOUNDS[sound].map(([, start, length]) => start + length));
}

const MUTE_KEY = "citysettlers:muted";
const VOLUME = 0.08;
// The longest a sound may wait for the browser to allow audio.
const LATEST_MS = 500;

let context: AudioContext | null = null;
let mutedNow = readMuted();

export function isMuted(): boolean {
  return mutedNow;
}

function readMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setMuted(muted: boolean): void {
  try {
    localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
  } catch {
    // Storage blocked: the toggle still works until a refresh.
  }
  mutedNow = muted;
}

export function play(sound: Sound): void {
  if (mutedNow || typeof AudioContext === "undefined") return;
  try {
    context ??= new AudioContext();
    if (context.state !== "suspended") {
      ring(context, sound);
      return;
    }
    // Browsers keep audio suspended until the page has been clicked. A sound
    // whose moment has passed by then is dropped; otherwise a projector that
    // nobody clicked would play every sound it missed at once.
    const audio = context;
    const asked = Date.now();
    audio.resume().then(
      () => {
        if (Date.now() - asked <= LATEST_MS && !mutedNow) ring(audio, sound);
      },
      () => {},
    );
  } catch {
    // No audio on this device; the game works without it.
  }
}

// A page with no controls, like the projector, still gets clicked or typed
// on at the start. Starting audio inside a gesture lets later sounds play
// straight away, in browsers that only allow audio during one. iPad Safari
// only counts the end of a touch (pointerup, touchend, click) or a key as
// such a gesture, not pointerdown. Listening goes on until audio is running,
// so a tap while muted, or one the browser did not accept, does not use up
// the chance. Returns a function that stops listening.
export function unlockOnGesture(target: EventTarget): () => void {
  const events = ["pointerup", "touchend", "click", "keydown"];
  let listening = true;
  const stop = () => {
    listening = false;
    for (const event of events) target.removeEventListener(event, unlock);
  };
  function unlock() {
    if (!listening) return;
    if (mutedNow || typeof AudioContext === "undefined") return;
    try {
      context ??= new AudioContext();
      const audio = context;
      if (audio.state === "running") {
        stop();
        return;
      }
      audio.resume().then(
        () => {
          if (audio.state === "running") stop();
        },
        () => {},
      );
    } catch {
      // No audio on this device.
      stop();
    }
  }
  for (const event of events) target.addEventListener(event, unlock);
  return stop;
}

function ring(audio: AudioContext, sound: Sound): void {
  const now = audio.currentTime;
  for (const [frequency, start, length, type = "sine"] of SOUNDS[sound]) {
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, now + start);
    gain.gain.exponentialRampToValueAtTime(VOLUME, now + start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + start + length);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(now + start);
    oscillator.stop(now + start + length + 0.05);
  }
}
