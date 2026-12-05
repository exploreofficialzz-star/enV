import { useState, type ComponentType, type MouseEvent } from "react";
import {
  Archive, ArchiveRestore, ArrowLeft, Bookmark, BookmarkCheck, Eye, FileDown, FilePlus2, HardDriveDownload,
  Highlighter, List, Paperclip, Pencil, Square, Trash2, Type, Upload, Volume2, XCircle, RotateCcw,
} from "lucide-react";
import {
  READING_FONTS, READING_FONT_LABELS, READING_LINE_HEIGHT_RANGE, READING_MARGINS, READING_SIZE_RANGE,
  READING_THEMES, READING_THEME_LABELS, type ReadingMargin, type ReadingMode, type ReadingPrefs,
} from "@/lib/a-book/reading";

type IconType = ComponentType<{ className?: string; size?: number; strokeWidth?: number; "aria-hidden"?: boolean | "true" | "false" }>;

type Props = {
  onClose: () => void;
  onContents: () => void;
  contentsActive: boolean;
  onNew: () => void;
  hasPage: boolean;
  trashed: boolean;
  pinned: boolean;
  archived: boolean;
  onPin: () => void;
  onArchive: () => void;
  onTrash: () => void;
  onRestore: () => void;
  onDelete: () => void;
  mode: ReadingMode;
  onMode: (mode: ReadingMode) => void;
  onHighlight: () => void;
  annotationCount: number;
  onExportAnnotations: () => void;
  speechAvailable: boolean;
  speaking: boolean;
  onToggleSpeech: () => void;
  prefs: ReadingPrefs;
  onPrefs: (next: ReadingPrefs) => void;
  pocketOpen: boolean;
  pocketCount: number;
  onPocket: () => void;
  onExportBackup: () => void;
  onImportBackup: () => void;
  onExportPage: () => void;
  message: string;
};

const SWATCH: Record<string, string> = {
  paper: "linear-gradient(135deg,#fbf5e8 50%,#e6d9b8 50%)",
  white: "linear-gradient(135deg,#ffffff 50%,#dcdcdc 50%)",
  sepia: "linear-gradient(135deg,#f1e4c8 50%,#cdb88c 50%)",
  night: "linear-gradient(135deg,#14181b 50%,#39424a 50%)",
};
const MARGIN_LABELS: Record<ReadingMargin, string> = { narrow: "Narrow", normal: "Normal", wide: "Wide" };

function Tool(props: {
  label: string; icon: IconType; onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  pressed?: boolean; disabled?: boolean; className?: string; badge?: number; open?: boolean;
}) {
  const Icon = props.icon;
  return (
    <button
      type="button"
      className={"abook-tool " + (props.className ?? "")}
      aria-label={props.label}
      title={props.label}
      aria-pressed={props.pressed}
      data-open={props.open ? "true" : undefined}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
      {props.badge ? <span className="abook-badge" aria-hidden="true">{props.badge > 99 ? "99+" : props.badge}</span> : null}
    </button>
  );
}

/** Icon tools set into the leather board around the pages. No captions: every control has an accessible name and tooltip. */
export function ABookRail(props: Props) {
  const { prefs, onPrefs } = props;
  const [pop, setPop] = useState<{ id: "text" | "backup"; x: number; y: number; up: boolean } | null>(null);

  function openPop(id: "text" | "backup", event: MouseEvent<HTMLButtonElement>) {
    if (pop?.id === id) { setPop(null); return; }
    const rect = event.currentTarget.getBoundingClientRect();
    const width = Math.min(340, window.innerWidth - 16);
    const up = rect.top > window.innerHeight / 2;
    setPop({
      id,
      x: Math.round(Math.min(Math.max(8, rect.left + rect.width / 2 - width / 2), window.innerWidth - width - 8)),
      y: Math.round(up ? window.innerHeight - rect.top + 8 : rect.bottom + 8),
      up,
    });
  }
  const close = () => setPop(null);
  const run = (action: () => void) => () => { close(); action(); };
  const popStyle = pop ? { left: pop.x, ...(pop.up ? { bottom: pop.y } : { top: pop.y }) } : undefined;

  return (
    <div className="abook-rail" role="toolbar" aria-label="Book tools" onKeyDown={(event) => { if (event.key === "Escape") close(); }}>
      <div className="abook-rail-scroll">
        <div className="abook-group">
          <Tool label="Close book" icon={ArrowLeft} onClick={props.onClose} />
          <Tool label="Contents" icon={List} className="abook-only-compact" pressed={props.contentsActive} onClick={props.onContents} />
          <Tool label="New page" icon={FilePlus2} onClick={props.onNew} />
        </div>
        <div className="abook-group">
          <Tool label="Write" icon={Pencil} pressed={props.mode === "write"} disabled={!props.hasPage} onClick={() => props.onMode("write")} />
          <Tool label="Read" icon={Eye} pressed={props.mode === "read"} disabled={!props.hasPage} onClick={() => props.onMode("read")} />
          {props.mode === "write" ? <Tool label="Highlight" icon={Highlighter} disabled={!props.hasPage || props.trashed} onClick={props.onHighlight} /> : null}
          <Tool label="Page colour and text" icon={Type} open={pop?.id === "text"} onClick={(event) => openPop("text", event)} />
          {props.speechAvailable ? <Tool label={props.speaking ? "Stop listening" : "Listen"} icon={props.speaking ? Square : Volume2} pressed={props.speaking} disabled={!props.hasPage} onClick={props.onToggleSpeech} /> : null}
          <Tool label="Export highlights and quotes" icon={FileDown} badge={props.annotationCount} disabled={props.annotationCount < 1} onClick={props.onExportAnnotations} />
        </div>
        {props.hasPage ? (
          <div className="abook-group">
            {props.trashed ? (
              <>
                <Tool label="Restore page" icon={RotateCcw} onClick={props.onRestore} />
                <Tool label="Delete page forever" icon={XCircle} onClick={props.onDelete} />
              </>
            ) : (
              <>
                <Tool label={props.pinned ? "Remove bookmark" : "Bookmark page"} icon={props.pinned ? BookmarkCheck : Bookmark} pressed={props.pinned} onClick={props.onPin} />
                <Tool label={props.archived ? "Unarchive page" : "Archive page"} icon={props.archived ? ArchiveRestore : Archive} onClick={props.onArchive} />
                <Tool label="Move page to trash" icon={Trash2} onClick={props.onTrash} />
              </>
            )}
          </div>
        ) : null}
        <div className="abook-group grow">
          <Tool label="Pocket: files and history" icon={Paperclip} pressed={props.pocketOpen} badge={props.pocketCount} disabled={!props.hasPage} onClick={props.onPocket} />
          <Tool label="Backup" icon={HardDriveDownload} open={pop?.id === "backup"} onClick={(event) => openPop("backup", event)} />
        </div>
      </div>

      {props.message ? <p role="status" className="abook-note mt-2">{props.message}</p> : null}

      {pop ? <button type="button" className="abook-pop-backdrop" aria-label="Close" tabIndex={-1} onClick={close} /> : null}
      {pop?.id === "text" ? (
        <div className="abook-pop" style={popStyle} role="dialog" aria-label="Page colour and text">
          <div className="abook-swatches" role="group" aria-label="Page colour">
            {READING_THEMES.map((theme) => (
              <button key={theme} type="button" className="abook-swatch" style={{ background: SWATCH[theme] }} aria-pressed={prefs.theme === theme} aria-label={READING_THEME_LABELS[theme]} title={READING_THEME_LABELS[theme]} onClick={() => onPrefs({ ...prefs, theme })} />
            ))}
          </div>
          <label>Typeface
            <select value={prefs.font} onChange={(event) => onPrefs({ ...prefs, font: event.target.value as ReadingPrefs["font"] })}>
              {READING_FONTS.map((font) => <option key={font} value={font}>{READING_FONT_LABELS[font]}</option>)}
            </select>
          </label>
          <label>Size · {prefs.size}
            <input type="range" min={READING_SIZE_RANGE.min} max={READING_SIZE_RANGE.max} step={1} value={prefs.size} onChange={(event) => onPrefs({ ...prefs, size: Number(event.target.value) })} />
          </label>
          <label>Spacing · {prefs.lineHeight.toFixed(2)}
            <input type="range" min={READING_LINE_HEIGHT_RANGE.min} max={READING_LINE_HEIGHT_RANGE.max} step={0.05} value={prefs.lineHeight} onChange={(event) => onPrefs({ ...prefs, lineHeight: Number(event.target.value) })} />
          </label>
          <div className="row-label">Margins
            <div className="abook-seg" role="group" aria-label="Margins">
              {READING_MARGINS.map((margin) => <button key={margin} type="button" aria-pressed={prefs.margin === margin} onClick={() => onPrefs({ ...prefs, margin })}>{MARGIN_LABELS[margin]}</button>)}
            </div>
          </div>
        </div>
      ) : null}
      {pop?.id === "backup" ? (
        <div className="abook-pop" style={popStyle} role="menu" aria-label="Backup">
          <button type="button" role="menuitem" className="abook-pop-item" onClick={run(props.onExportBackup)}><HardDriveDownload size={18} aria-hidden="true" />Export backup</button>
          <button type="button" role="menuitem" className="abook-pop-item" onClick={run(props.onImportBackup)}><Upload size={18} aria-hidden="true" />Import backup</button>
          <button type="button" role="menuitem" className="abook-pop-item" disabled={!props.hasPage} onClick={run(props.onExportPage)}><FileDown size={18} aria-hidden="true" />Export page as Markdown</button>
        </div>
      ) : null}
    </div>
  );
}
