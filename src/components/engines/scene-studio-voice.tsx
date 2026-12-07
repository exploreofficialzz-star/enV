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
import { KOKORO_VOICES } from "@/lib/scene-studio/voice-kokoro";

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

export function VoiceControls({ controller }: { controller: VoiceController | null }) {
  const [state, setState] = useState<VoiceState | null>(null);
  const [preference, setPreference] = useState<VoicePreference | null>(null);

  useEffect(() => {
    if (!controller) return;
    setState(controller.state);
    setPreference(controller.currentPreference);
    return controller.subscribe((next) => {
      setState(next);
      setPreference(controller.currentPreference);
    });
  }, [controller]);

  if (!controller || !state || !preference) return null;
  const unsupported = state.status === "unsupported";
  const busy = state.status === "installing";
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
      {preference.enabled && !unsupported && (
        <div className="grid grid-cols-[1fr_auto] items-center gap-3">
          <label htmlFor="scene-studio-voice" className="text-xs text-muted">
            Voice for speakers the scene does not give their own voice
          </label>
          <Select id="scene-studio-voice" className="w-56" value={preference.voice} onChange={(e) => controller.setVoice(e.target.value)}>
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
      {state.status === "failed" && (
        <Button size="sm" variant="outline" onClick={() => controller.install().catch(() => undefined)}>
          Try again
        </Button>
      )}
    </div>
  );
}
