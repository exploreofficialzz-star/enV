import { splitForSpeech } from "./reading";

// A book reads aloud only with voices installed on this device (voice.localService === true).
// Some browsers route non-local voices to a cloud service, which would break the local-only rule.

export type SpeechStart = { ok: true } | { ok: false; message: string };

let activeSession = 0;

function synthesis(): SpeechSynthesis | null {
  if (typeof window === "undefined" || !("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") return null;
  return window.speechSynthesis;
}

export function speechSupported(): boolean {
  return synthesis() !== null;
}

function loadVoices(synth: SpeechSynthesis, timeoutMs = 1500): Promise<SpeechSynthesisVoice[]> {
  const ready = synth.getVoices();
  if (ready.length) return Promise.resolve(ready);
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      synth.removeEventListener("voiceschanged", finish);
      resolve(synth.getVoices());
    };
    synth.addEventListener("voiceschanged", finish);
    window.setTimeout(finish, timeoutMs);
  });
}

function chooseLocalVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const local = voices.filter((voice) => voice.localService);
  if (!local.length) return null;
  const language = (typeof navigator !== "undefined" ? navigator.language : "en").toLowerCase();
  const primary = language.split("-")[0] ?? "en";
  return (
    local.find((voice) => voice.lang.toLowerCase() === language) ??
    local.find((voice) => voice.lang.toLowerCase().startsWith(primary)) ??
    local.find((voice) => voice.default) ??
    local[0] ??
    null
  );
}

export function stopSpeaking(): void {
  activeSession += 1;
  synthesis()?.cancel();
}

export async function startSpeaking(text: string, options: { rate?: number; onEnd?: () => void } = {}): Promise<SpeechStart> {
  const synth = synthesis();
  if (!synth) return { ok: false, message: "This browser cannot read aloud on-device." };
  const chunks = splitForSpeech(text);
  if (!chunks.length) return { ok: false, message: "There is no text to read aloud." };

  const session = ++activeSession;
  synth.cancel();
  const voice = chooseLocalVoice(await loadVoices(synth));
  if (session !== activeSession) return { ok: true }; // superseded or stopped while voices loaded
  if (!voice) {
    return { ok: false, message: "No on-device voice is installed, so reading aloud is unavailable. A book never sends your text to a cloud voice." };
  }

  const rate = Math.min(2, Math.max(0.5, options.rate ?? 1));
  chunks.forEach((chunk, index) => {
    const utterance = new SpeechSynthesisUtterance(chunk);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.rate = rate;
    if (index === chunks.length - 1) {
      const finish = () => { if (session === activeSession) options.onEnd?.(); };
      utterance.onend = finish;
      utterance.onerror = finish;
    } else {
      utterance.onerror = () => { if (session === activeSession) { synth.cancel(); options.onEnd?.(); } };
    }
    synth.speak(utterance);
  });
  return { ok: true };
}
