/**
 * The voice switch for the Scene Studio screen: a checkbox, a voice picker and the download progress.
 * All rules live in src/lib/scene-studio/voice-controller.ts (tested in Node); this file only shows them.
 */
import { useEffect, useState } from "react";
import { Mic } from "lucide-react";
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
    return () => made.dispose();
  }, []);
  return controller;
}

export function VoiceControls({ controller, alwaysShowVoicePicker = false }: { controller: VoiceController | null; alwaysShowVoicePicker?: boolean }) {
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

  // A saved opt-in means the person wants voice available on this visit too. Reconnect the
  // worker from the browser cache rather than leaving the checkbox on with no usable engine.
  useEffect(() => {
    if (controller && preference?.enabled && state?.status === "not-installed") {
      void controller.install().catch(() => undefined);
    }
  }, [controller, preference?.enabled, state?.status]);

  if (!controller || !state || !preference) return null;
  const unsupported = state.status === "unsupported";
  const busy = state.status === "installing";

  const playVoiceSample = async () => {
    let audioContext: AudioContext | null = null;
    let source: AudioBufferSourceNode | null = null;
    setTesting(true);
    setTestMessage("Generating a voice sample…");
    try {
      const AudioContextConstructor = window.AudioContext;
      if (typeof AudioContextConstructor !== "function") throw new Error("This browser cannot play generated audio.");
      // Create/resume the audio context inside the button gesture so mobile browsers allow playback.
      audioContext = new AudioContextConstructor();
      await audioContext.resume();
      const engine = controller.engine();
      if (!engine) throw new Error("The voice engine is not ready yet.");
      const spoken = await engine.speak({
        text: "This is a test of the Scene Studio voice.",
        voice: preference.voice === "auto" ? DEFAULT_KOKORO_VOICE : preference.voice,
        speed: 1,
        sampleRate: 24000,
        speaker: "Scene Studio sample",
      });
      if (!spoken || spoken.samples.length === 0) throw new Error("The speech engine returned no audio. Check its model files and the selected voice.");
      let peak = 0;
      for (const sample of spoken.samples) peak = Math.max(peak, Math.abs(sample));
      if (peak < 0.00001) throw new Error("The voice returned silence.");
      const buffer = audioContext.createBuffer(1, spoken.samples.length, spoken.sampleRate);
      buffer.getChannelData(0).set(spoken.samples);
      source = audioContext.createBufferSource();
      source.buffer = buffer;
      source.connect(audioContext.destination);
      const ended = new Promise<void>((resolve) => {
        source!.onended = () => resolve();
      });
      source.start();
      setTestMessage("Playing voice sample…");
      await ended;
      setTestMessage("Voice test played successfully.");
    } catch (error) {
      setTestMessage(error instanceof Error ? error.message : String(error));
    } finally {
      source?.disconnect();
      if (audioContext && audioContext.state !== "closed") await audioContext.close().catch(() => undefined);
      setTesting(false);
    }
  };

  return (
    <div className="space-y-2 rounded-lg bg-surface-2 p-3">
      <label className="flex items-start gap-2 text-sm text-fg">
        <input
          type="checkbox"
          className="mt-0.5 size-4 accent-[var(--accent,currentColor)]"
          checked={preference.enabled && !unsupported}
          disabled={unsupported}
          onChange={(e) => controller.setEnabled(e.target.checked)}
        />
        <span>
          <Mic className="mr-1 inline size-3.5" />
          Speak the dialogue with a voice
          <span className="block text-xs text-muted">English dialogue is synthesized in this browser. First use downloads the speech engine and model; the words are not sent to a speech API.</span>
        </span>
      </label>
      {(preference.enabled || alwaysShowVoicePicker) && !unsupported && (
        <div className="space-y-2">
          <label htmlFor="scene-studio-voice" className="block text-xs text-muted">
            Voice for speakers the scene does not give their own voice
          </label>
          <Select id="scene-studio-voice" className="w-full" value={preference.voice} onChange={(e) => controller.setVoice(e.target.value)}>
            <option value="auto">Automatic: a different voice for each speaker</option>
            {KOKORO_VOICES.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </Select>
        </div>
      )}
      {busy && (
        <div className="h-2 overflow-hidden rounded-full bg-surface" aria-hidden="true">
          <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${Math.round(state.fraction * 100)}%` }} />
        </div>
      )}
      <p role="status" aria-live="polite" className="text-xs text-muted">
        {state.message}
      </p>
      {state.status === "ready" && (
        <Button size="sm" variant="outline" disabled={testing} onClick={() => void playVoiceSample()}>
          {testing ? "Testing voice…" : "Play voice sample"}
        </Button>
      )}
      {testMessage && (
        <p role="status" aria-live="polite" className="text-xs text-muted">
          {testMessage}
        </p>
      )}
      {state.status === "failed" && (
        <Button size="sm" variant="outline" onClick={() => controller.install().catch(() => undefined)}>
          Try again
        </Button>
      )}
    </div>
  );
}
