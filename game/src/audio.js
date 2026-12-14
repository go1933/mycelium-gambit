// audio.js — tiny synthesized sound effects with WebAudio. No audio files,
// no network. Starts lazily on the first user gesture; M toggles mute.

let context = null;
let muted = false;

export function isMuted() { return muted; }
export function toggleMute() { muted = !muted; return muted; }

function ensureContext() {
  if (context) return context;
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtor) return null;
  context = new AudioCtor();
  return context;
}

function tone(freq, seconds, type, gain, slideTo, delay) {
  if (muted) return;
  const ctx = ensureContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') ctx.resume();
  const start = ctx.currentTime + (delay || 0);
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type || 'sine';
  osc.frequency.setValueAtTime(freq, start);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, start + seconds);
  amp.gain.setValueAtTime(gain || 0.08, start);
  amp.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
  osc.connect(amp).connect(ctx.destination);
  osc.start(start);
  osc.stop(start + seconds + 0.02);
}

// One named blip per game event kind; unknown kinds stay silent.
export function playSound(kind) {
  switch (kind) {
    case 'select': tone(660, 0.07, 'sine', 0.05); break;
    case 'move': tone(330, 0.12, 'sine', 0.05, 440); break;
    case 'dash': tone(440, 0.16, 'sine', 0.05, 880); break;
    case 'attack': tone(180, 0.14, 'square', 0.06, 90); break;
    case 'damage': tone(140, 0.16, 'sawtooth', 0.05, 70); break;
    case 'death': tone(520, 0.35, 'triangle', 0.07, 60); break;
    case 'push': case 'shoved': tone(120, 0.18, 'square', 0.07, 60); break;
    case 'collision': tone(90, 0.22, 'square', 0.09, 50); break;
    case 'grow': tone(523, 0.14, 'sine', 0.05, 784); break;
    case 'heal': tone(659, 0.2, 'sine', 0.05, 988); break;
    case 'bloom':
      [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.28, 'triangle', 0.07, null, i * 0.09));
      break;
    case 'bloom-gain': tone(880, 0.1, 'sine', 0.04, 1175); break;
    case 'ignite': tone(220, 0.3, 'sawtooth', 0.04, 440); break;
    case 'cut': tone(980, 0.12, 'square', 0.05, 300); break;
    case 'spawn': tone(196, 0.2, 'triangle', 0.06, 147); break;
    case 'douse': case 'doused': tone(700, 0.25, 'sine', 0.05, 200); break;
    case 'trap': case 'trap-set': tone(1047, 0.12, 'square', 0.04, 523); break;
    case 'block': tone(262, 0.15, 'triangle', 0.06); break;
    case 'gambit': tone(784, 0.12, 'triangle', 0.07, 1568); break;
    case 'harvest': tone(784, 0.12, 'sine', 0.05, 1047); break;
    case 'victory':
      [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.4, 'triangle', 0.07, null, i * 0.13));
      break;
    case 'defeat':
      [392, 330, 262, 196].forEach((f, i) => tone(f, 0.45, 'triangle', 0.07, null, i * 0.18));
      break;
    default: break;
  }
}
