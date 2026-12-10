/**
 * Scene Studio voice picker and download status. Controller behavior and speech synthesis stay in the tested voice modules.
 */
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { DEFAULT_VOICE_PREFERENCE, LEGACY_VOICE_PREFERENCE_KEY, VOICE_PREFERENCE_KEY, VoiceController, detectVoiceEnvironment, parseVoicePreference, serializeVoicePreference, voiceSupport } from "@/lib/scene-studio/voice-controller";
import type { VoicePreference, VoiceState } from "@/lib/scene-studio/voice-controller";
import { defaultVoiceBackendFactory } from "@/lib/scene-studio/voice-headtts-backend";
import { DEFAULT_KOKORO_VOICE, KOKORO_VOICES } from "@/lib/scene-studio/voice-kokoro";

function readSavedPreference(): VoicePreference {
  try {
    const current = window.localStorage.getItem(VOICE_PREFERENCE_KEY);
    if (current !== null) return parseVoicePreference(current);
    const legacy = window.localStorage.getItem(LEGACY_VOICE_PREFERENCE_KEY);
    if (legacy === null) return DEFAULT_VOICE_PREFERENCE;
    const previous = parseVoicePreference(legacy);
    const migrated = { ...previous, enabled: true };
    window.localStorage.setItem(VOICE_PREFERENCE_KEY, serializeVoicePreference(migrated));
    return migrated;
  } catch {
    return DEFAULT_VOICE_PREFERENCE;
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
    // Opening Scene Studio starts the model and exactly two defaults. Other packs stay offline until Download is tapped.
    void made.preloadVoiceCatalogue().catch(() => undefined);
    return () => made.dispose();
  }, []);
  return controller;
}

export function VoiceControls({ controller }: { controller: VoiceController | null }) {
  const [state, setState] = useState<VoiceState | null>(null);
  const [preference, setPreference] = useState<VoicePreference | null>(null);
  const [testing, setTesting] = useState(false);
  const [downloadingVoice, setDownloadingVoice] = useState(false);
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

  // A page refresh creates a new worker, but the verified voice bytes remain in the browser cache.
  // Rehydrate a previously downloaded selection once the shared model worker is ready so Test and
  // scene preflight use the cached voice instead of asking the person to download it again.
  useEffect(() => {
    if (!controller || !preference?.enabled || state?.status !== "ready" || selectedVoice === "auto") return;
    if (!controller.isVoiceInstalled(selectedVoice) || controller.isVoicePrepared(selectedVoice)) return;
    setDownloadingVoice(true);
    setTestMessage("Restoring this downloaded voice from the browser cache…");
    void controller.downloadVoice(selectedVoice)
      .then(() => setTestMessage("Voice restored from cache and verified. You can test it now."))
      .catch((error) => setTestMessage(error instanceof Error ? error.message : String(error)))
      .finally(() => setDownloadingVoice(false));
  }, [controller, preference?.enabled, selectedVoice, state?.status]);

  const unsupported = activeState?.status === "unsupported";
  const busy = activeState?.status === "installing";
  const selectedVoiceReady = selectedVoice === "auto" || !!controller?.isVoicePrepared(selectedVoice);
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
      if (audioContext.state !== "running") {
        throw new Error("The browser audio output did not become active. Tap Test again and allow audio playback.");
      }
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
      for (const sample of spoken.samples) {
        if (!Number.isFinite(sample)) throw new Error("The voice returned invalid audio samples.");
        peak = Math.max(peak, Math.abs(sample));
      }
      if (peak < 0.00001) throw new Error("The generated audio is silent.");
      const buffer = audioContext.createBuffer(1, spoken.samples.length, spoken.sampleRate);
      buffer.getChannelData(0).set(spoken.samples);
      source = audioContext.createBufferSource();
      source.buffer = buffer;
      source.connect(audioContext.destination);
      await new Promise<void>((resolve, reject) => {
        const timeoutMs = Math.max(5_000, Math.ceil(buffer.duration * 1_000) + 5_000);
        const timer = window.setTimeout(() => {
          reject(new Error("Audio was generated, but browser playback did not finish. Check the output device and try Test again."));
        }, timeoutMs);
        source!.onended = () => {
          window.clearTimeout(timer);
          resolve();
        };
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

  const downloadSelectedVoice = async () => {
    if (!controller || selectedVoice === "auto" || downloadingVoice) return;
    setDownloadingVoice(true);
    setTestMessage(null);
    try {
      await controller.downloadVoice(selectedVoice);
      setTestMessage("Voice downloaded and synthesis verified. You can test it now.");
    } catch (error) {
      setTestMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setDownloadingVoice(false);
    }
  };

  return (
    <div className="w-full min-w-0 space-y-2">
      <label htmlFor="scene-studio-voice" className="sr-only">Voice</label>
      <Select
        id="scene-studio-voice"
        aria-label="Voice"
        className="h-9 w-full max-w-full rounded-lg px-3 pr-8 text-sm"
        value={selectedVoice}
        disabled={!controller}
        onChange={(event) => {
          controller?.setVoice(event.target.value);
          setTestMessage(null);
        }}
      >
        <option value="auto">Automatic</option>
        {KOKORO_VOICES.map((voice) => (
          <option key={voice.id} value={voice.id}>{voice.label}</option>
        ))}
      </Select>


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
          {activeState?.status === "ready" && selectedVoice !== "auto" && (
            <Button
              size="sm"
              variant="outline"
              disabled={downloadingVoice || selectedVoiceReady}
              onClick={() => void downloadSelectedVoice()}
            >
              {downloadingVoice ? "Restoring…" : selectedVoiceReady ? "Downloaded" : controller?.isVoiceInstalled(selectedVoice) ? "Restore" : "Download"}
            </Button>
          )}
          {activeState?.status === "ready" && (
            <Button
              size="sm"
              variant="outline"
              disabled={testing || downloadingVoice || !selectedVoiceReady}
              onClick={() => void playVoiceSample()}
            >
              {testing ? "Testing…" : "Test"}
            </Button>
          )}
          {activeState?.status === "failed" && (
            <Button size="sm" variant="outline" onClick={() => void controller?.install().catch(() => undefined)}>Retry</Button>
          )}
          {activePreference?.enabled && !busy && controller && (
            <Button size="sm" variant="ghost" onClick={() => controller.setEnabled(false)}>Off</Button>
          )}
          {activePreference && !activePreference.enabled && !busy && controller && !unsupported && (
            <Button size="sm" variant="ghost" onClick={() => controller.setEnabled(true)}>On</Button>
          )}
        </div>
      </div>

      {selectedVoice === "auto" && activeState?.status === "ready" && (
        <p className="text-xs text-muted">Automatic uses the two prepared defaults. Other voices stay offline until you choose Download.</p>
      )}
      {selectedVoice !== "auto" && !selectedVoiceReady && activeState?.status === "ready" && !testMessage && (
        <p className="text-xs text-muted">Download this voice before using it. Test becomes available after its download finishes.</p>
      )}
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
