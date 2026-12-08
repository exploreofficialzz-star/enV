/**
 * Scene Studio voice picker and download status. Controller behavior and speech synthesis stay in the tested voice modules.
 */
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { VOICE_PREFERENCE_KEY, VoiceController, detectVoiceEnvironment, parseVoicePreference, serializeVoicePreference, voiceSupport } from "@/lib/scene-studio/voice-controller";
import type { VoicePreference, VoiceState } from "@/lib/scene-studio/voice-controller";
import { defaultVoiceBackendFactory } from "@/lib/scene-studio/voice-headtts-backend";
import { DEFAULT_KOKORO_VOICE, KOKORO_VOICES } from "@/lib/scene-studio/voice-kokoro";

function readSavedPreference(): VoicePreference {
  try {
    return parseVoicePreference(window.localStorage.getItem(VOICE_PREFERENCE_KEY));
  } catch {
    return parseVoicePreference(null); // private windows and blocked storage can throw; the voice then simply starts off
  }
}

function savePreference(preference: VoicePreference): void {
  try {
    window.localStorage.setItem(VOICE_PREFERENCE_KEY, serializeVoicePreference(preference));
  } catch {
    // not being able to remember the choice is not worth an error
  }
}

/**
 * Makes the voice controller after the page has loaded in the browser (never on the server, where there is no
 * browser to ask), and tidies it up when the screen goes away. Null until then.
 */
export function useVoiceController(): VoiceController | null {
  const [controller, setController] = useState<VoiceController | null>(null);
  useEffect(() => {
    const made = new VoiceController({
      backendFactory: defaultVoiceBackendFactory,
      support: voiceSupport(detectVoiceEnvironment()),
      preference: readSavedPreference(),
      onPreferenceChange: savePreference,
    });
    setController(made);
    // The voice runtime is lazy at the feature boundary: download it only after Scene Studio opens,
    // but finish preparing the full catalogue before the user needs to switch between listed voices.
    void made.preloadVoiceCatalogue().catch(() => undefined);
    return () => made.dispose();
  }, []);
  return controller;
}

export function VoiceControls({ controller }: { controller: VoiceController | null }) {
  const [state, setState] = useState<VoiceState | null>(null);
  const [preference, setPreference] = useState<VoicePreference | null>(null);
  const [testing, setTesting] = useState(false);
  const [testMessage, setTestMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!controller) return;
    setState(controller.state);
    setPreference(controller.currentPreference);
    return controller.subscribe((next) => {
      setState(next);
      setPreference(controller.currentPreference);
    });
  }, [controller]);

  // A saved opt-in reconnects the worker from the browser cache on the next visit.
  useEffect(() => {
    if (controller && preference?.enabled && state?.status === "not-installed") {
      void controller.install().catch(() => undefined);
    }
  }, [controller, preference?.enabled, state?.status]);

  const activeState = state ?? controller?.state ?? null;
  const activePreference = preference ?? controller?.currentPreference ?? null;
  const selectedVoice = activePreference?.voice ?? "auto";
  const unsupported = activeState?.status === "unsupported";
  const busy = activeState?.status === "installing";
  const statusText =
    !controller || !activeState || !activePreference ? "Preparing voice controls…" :
    activeState.status === "ready" ? "Ready" :
    activeState.status === "installing" && activeState.fraction >= 1 ? "Starting voice engine…" :
    activeState.status === "installing" ? `Downloading ${Math.round(activeState.fraction * 100)}%` :
    activeState.status === "failed" ? "Failed" :
    activeState.status === "unsupported" ? "Unavailable" :
    activeState.status === "off" && controller.isPrepared ? "Voices ready · Off" :
    activeState.status === "off" ? "Off" : "Loading";

  const playVoiceSample = async () => {
    if (!controller) {
      setTestMessage("Voice controls are still preparing.");
      return;
    }
    let audioContext: AudioContext | null = null;
    let source: AudioBufferSourceNode | null = null;
    setTesting(true);
    setTestMessage(null);
    try {
      const AudioContextConstructor = window.AudioContext;
      if (typeof AudioContextConstructor !== "function") throw new Error("Audio playback is unavailable in this browser.");
      audioContext = new AudioContextConstructor();
      await audioContext.resume();
      const engine = controller.engine();
      if (!engine) throw new Error("Voice is not ready.");
      const spoken = await engine.speak({
        text: "This is a test of the Scene Studio voice.",
        voice: selectedVoice === "auto" ? DEFAULT_KOKORO_VOICE : selectedVoice,
        speed: 1,
        sampleRate: 24000,
        speaker: "Scene Studio sample",
      });
      if (!spoken || spoken.samples.length === 0) throw new Error("No audio was generated.");
      let peak = 0;
      for (const sample of spoken.samples) peak = Math.max(peak, Math.abs(sample));
      if (peak < 0.00001) throw new Error("The generated audio is silent.");
      const buffer = audioContext.createBuffer(1, spoken.samples.length, spoken.sampleRate);
      buffer.getChannelData(0).set(spoken.samples);
      source = audioContext.createBufferSource();
      source.buffer = buffer;
      source.connect(audioContext.destination);
      await new Promise<void>((resolve) => {
        source!.onended = () => resolve();
        source!.start();
      });
      setTestMessage("Played");
    } catch (error) {
      setTestMessage(error instanceof Error ? error.message : String(error));
    } finally {
      source?.disconnect();
      if (audioContext && audioContext.state !== "closed") await audioContext.close().catch(() => undefined);
      setTesting(false);
    }
  };

  return (
    <div className="space-y-3">
      <label htmlFor="scene-studio-voice" className="sr-only">Voice</label>
      <Select
        id="scene-studio-voice"
        aria-label="Voice"
        className="w-full"
        value={selectedVoice}
        disabled={!controller}
        onChange={(event) => controller?.setVoice(event.target.value)}
      >
        <option value="auto">Automatic</option>
        {KOKORO_VOICES.map((voice) => (
          <option key={voice.id} value={voice.id}>{voice.label}</option>
        ))}
      </Select>

      <details className="rounded-xl border border-border bg-surface-2">
        <summary className="cursor-pointer select-none px-3 py-2 text-sm font-medium text-fg">
          Browse all {KOKORO_VOICES.length} voices
        </summary>
        <div className="grid max-h-56 grid-cols-1 gap-1 overflow-y-auto p-2 sm:grid-cols-2">
          {KOKORO_VOICES.map((voice) => (
            <Button
              key={voice.id}
              type="button"
              size="sm"
              variant={selectedVoice === voice.id ? "secondary" : "ghost"}
              className="min-h-9 w-full justify-start px-2 text-left text-xs"
              disabled={!controller}
              aria-pressed={selectedVoice === voice.id}
              onClick={() => controller?.setVoice(voice.id)}
            >
              {voice.label}
            </Button>
          ))}
        </div>
      </details>

      {busy && (
        <div
          className="h-2 overflow-hidden rounded-full bg-surface-2"
          role="progressbar"
          aria-label="Voice setup"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round((activeState?.fraction ?? 0) * 100)}
        >
          <div
            className="h-full rounded-full bg-accent transition-[width]"
            style={{ width: `${Math.round((activeState?.fraction ?? 0) * 100)}%` }}
          />
        </div>
      )}

      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted" role="status" aria-live="polite">{statusText}</span>
        <div className="flex items-center gap-2">
          {activeState?.status === "ready" && (
            <Button size="sm" variant="outline" disabled={testing} onClick={() => void playVoiceSample()}>
              {testing ? "Playing…" : "Test"}
            </Button>
          )}
          {activeState?.status === "failed" && (
            <Button size="sm" variant="outline" onClick={() => void controller?.install().catch(() => undefined)}>Retry</Button>
          )}
          {activePreference?.enabled && !busy && controller && (
            <Button size="sm" variant="ghost" onClick={() => controller.setEnabled(false)}>Off</Button>
          )}
        </div>
      </div>

      {testMessage && (
        <p role="status" aria-live="polite" className="text-xs text-muted">{testMessage}</p>
      )}

      {(unsupported || activeState?.status === "failed") && (
        <details className="text-xs text-muted">
          <summary className="cursor-pointer">Details</summary>
          <p className="mt-2 whitespace-pre-wrap">{activeState?.message ?? "Voice controls are being prepared."}</p>
        </details>
      )}
    </div>
  );
}
