import { Button } from "@/components/ui/button";
import {
  READING_FONTS,
  READING_FONT_LABELS,
  READING_LINE_HEIGHT_RANGE,
  READING_MARGINS,
  READING_SIZE_RANGE,
  READING_THEMES,
  READING_THEME_LABELS,
  type ReadingMargin,
  type ReadingMode,
  type ReadingPrefs,
} from "@/lib/a-book/reading";

type Props = {
  prefs: ReadingPrefs;
  onPrefs: (next: ReadingPrefs) => void;
  mode: ReadingMode;
  onMode: (mode: ReadingMode) => void;
  canHighlight: boolean;
  onHighlight: () => void;
  annotationCount: number;
  onExportAnnotations: () => void;
  speechAvailable: boolean;
  speaking: boolean;
  onToggleSpeech: () => void;
  speechMessage: string;
};

const SWATCH: Record<string, string> = {
  paper: "linear-gradient(135deg,#fbf7ee 50%,#eadfc4 50%)",
  white: "linear-gradient(135deg,#ffffff 50%,#e6e6e6 50%)",
  sepia: "linear-gradient(135deg,#f1e4c8 50%,#cdb88c 50%)",
  night: "linear-gradient(135deg,#14181b 50%,#3a4249 50%)",
};

const MARGIN_LABELS: Record<ReadingMargin, string> = { narrow: "Narrow", normal: "Normal", wide: "Wide" };

export function ABookReadingBar(props: Props) {
  const { prefs, onPrefs, mode, onMode } = props;
  const segment = (active: boolean) =>
    "min-h-10 rounded-md px-3 text-xs font-medium transition " + (active ? "bg-surface text-fg shadow-sm" : "text-muted hover:text-fg");

  return (
    <div className="abook-toolbar space-y-2" role="toolbar" aria-label="Reading tools">
      <div className="flex flex-wrap items-center gap-2">
        <div className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-surface-2 p-1" role="group" aria-label="Page mode">
          <button type="button" aria-pressed={mode === "write"} className={segment(mode === "write")} onClick={() => onMode("write")}>Write</button>
          <button type="button" aria-pressed={mode === "read"} className={segment(mode === "read")} onClick={() => onMode("read")}>Read</button>
        </div>

        <div className="flex items-center gap-1" role="group" aria-label="Page colour">
          {READING_THEMES.map((theme) => (
            <button
              key={theme}
              type="button"
              aria-pressed={prefs.theme === theme}
              aria-label={READING_THEME_LABELS[theme] + " page"}
              title={READING_THEME_LABELS[theme]}
              onClick={() => onPrefs({ ...prefs, theme })}
              className={"abook-swatch " + (prefs.theme === theme ? "is-active" : "")}
              style={{ background: SWATCH[theme] }}
            />
          ))}
        </div>

        <details className="abook-typography relative">
          <summary className="inline-flex min-h-10 cursor-pointer list-none items-center rounded-md border border-border bg-surface-2 px-3 text-xs font-semibold">Aa · Text</summary>
          <div className="abook-popover space-y-3">
            <label className="block text-xs">
              <span className="mb-1 block font-medium">Typeface</span>
              <select
                value={prefs.font}
                onChange={(event) => onPrefs({ ...prefs, font: event.target.value as ReadingPrefs["font"] })}
                className="min-h-10 w-full rounded-md border border-border bg-surface px-2 text-sm"
              >
                {READING_FONTS.map((font) => <option key={font} value={font}>{READING_FONT_LABELS[font]}</option>)}
              </select>
            </label>
            <label className="block text-xs">
              <span className="mb-1 flex justify-between font-medium"><span>Text size</span><span>{prefs.size}px</span></span>
              <input
                type="range"
                min={READING_SIZE_RANGE.min}
                max={READING_SIZE_RANGE.max}
                step={1}
                value={prefs.size}
                onChange={(event) => onPrefs({ ...prefs, size: Number(event.target.value) })}
                className="h-8 w-full"
              />
            </label>
            <label className="block text-xs">
              <span className="mb-1 flex justify-between font-medium"><span>Line spacing</span><span>{prefs.lineHeight.toFixed(2)}</span></span>
              <input
                type="range"
                min={READING_LINE_HEIGHT_RANGE.min}
                max={READING_LINE_HEIGHT_RANGE.max}
                step={0.05}
                value={prefs.lineHeight}
                onChange={(event) => onPrefs({ ...prefs, lineHeight: Number(event.target.value) })}
                className="h-8 w-full"
              />
            </label>
            <div className="text-xs">
              <span className="mb-1 block font-medium">Margins</span>
              <div className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-surface-2 p-1" role="group" aria-label="Page margins">
                {READING_MARGINS.map((margin) => (
                  <button key={margin} type="button" aria-pressed={prefs.margin === margin} className={segment(prefs.margin === margin)} onClick={() => onPrefs({ ...prefs, margin })}>{MARGIN_LABELS[margin]}</button>
                ))}
              </div>
            </div>
          </div>
        </details>

        {mode === "write" ? (
          <Button type="button" size="sm" variant="outline" disabled={!props.canHighlight} onClick={props.onHighlight} title="Select text in the page, then highlight it (select it again to remove)">Highlight</Button>
        ) : null}
        <Button type="button" size="sm" variant="outline" disabled={props.annotationCount < 1} onClick={props.onExportAnnotations}>
          Export notes{props.annotationCount ? " (" + props.annotationCount + ")" : ""}
        </Button>
        {props.speechAvailable ? (
          <Button type="button" size="sm" variant="outline" aria-pressed={props.speaking} onClick={props.onToggleSpeech}>{props.speaking ? "Stop listening" : "Listen"}</Button>
        ) : null}
      </div>
      {props.speechMessage ? <p role="status" className="text-xs text-muted">{props.speechMessage}</p> : null}
    </div>
  );
}
