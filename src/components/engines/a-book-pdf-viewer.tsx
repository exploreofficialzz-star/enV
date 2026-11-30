import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type TouchEvent as ReactTouchEvent } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { computeABookPdfBackingScale } from "@/lib/a-book/pdf-viewer-utils";
import { clampPage, readingPrefsStyle, DEFAULT_READING_PREFS, recallPdfPage, rememberPdfPage, type ReadingTheme } from "@/lib/a-book/reading";
import { speechSupported, startSpeaking, stopSpeaking } from "@/lib/a-book/speech";

type PdfViewport = { width: number; height: number };
type PdfPageProxy = {
  getViewport(options: { scale: number }): PdfViewport;
  render(options: { canvasContext: CanvasRenderingContext2D; viewport: PdfViewport }): {
    promise: Promise<void>;
    cancel(): void;
  };
  getTextContent(): Promise<{ items: unknown[] }>;
  cleanup(): void;
};
type PdfDocumentProxy = {
  numPages: number;
  getPage(pageNumber: number): Promise<PdfPageProxy>;
  destroy(): Promise<void>;
};
type PdfLoadingTask = {
  promise: Promise<PdfDocumentProxy>;
  destroy(): Promise<void>;
};

function extractPageText(items: unknown[]): string {
  const lines: string[] = [];
  for (const value of items) {
    if (!value || typeof value !== "object" || !("str" in value)) continue;
    const item = value as { str?: unknown; hasEOL?: unknown };
    if (typeof item.str !== "string" || !item.str) continue;
    lines.push(item.str + (item.hasEOL === true ? "\n" : " "));
  }
  return lines.join("").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

const TRIM_FRACTION = 0.07;
const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

type RenderTarget = { pageNo: number; canvas: HTMLCanvasElement | null; wrap: HTMLDivElement | null };

function safeStorage(): Storage | null {
  try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; }
}

function pdfThemeFilter(theme: ReadingTheme): string | undefined {
  if (theme === "night") return "invert(0.9) hue-rotate(180deg)";
  if (theme === "sepia") return "sepia(0.45) contrast(0.95)";
  return undefined;
}

export function ABookPdfViewer({
  src,
  fileName,
  storageKey,
  theme = "paper",
  onQuote,
}: {
  src: string;
  fileName: string;
  /** Stable key (note + file) used to remember the last page read on this device. */
  storageKey?: string;
  theme?: ReadingTheme;
  onQuote?: (quote: { text: string; page: number }) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const canvas2Ref = useRef<HTMLCanvasElement>(null);
  const wrap1Ref = useRef<HTMLDivElement>(null);
  const wrap2Ref = useRef<HTMLDivElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const textRef = useRef<HTMLPreElement>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const storageKeyRef = useRef(storageKey);
  const wasFocused = useRef(false);
  const listeningRef = useRef(false);
  const viewportRef = useRef<HTMLDivElement>(null);
  const documentRef = useRef<PdfDocumentProxy | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [containerWidth, setContainerWidth] = useState(720);
  const [pageText, setPageText] = useState("");
  const [loading, setLoading] = useState(true);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState("");
  const [focus, setFocus] = useState(false);
  const [spread, setSpread] = useState(true);
  const [trim, setTrim] = useState(false);
  const [jump, setJump] = useState("");
  const [listening, setListening] = useState(false);
  const [quoteMessage, setQuoteMessage] = useState("");
  const [speechOk, setSpeechOk] = useState(false);
  const showSpread = focus && spread && pageCount > 1 && containerWidth >= 900;
  const step = showSpread ? 2 : 1;

  useEffect(() => { storageKeyRef.current = storageKey; }, [storageKey]);
  useEffect(() => { setSpeechOk(speechSupported()); }, []);

  useEffect(() => {
    const element = viewportRef.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (typeof width === "number" && width > 0) setContainerWidth(width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [focus]);

  useEffect(() => {
    let cancelled = false;
    let loadTimedOut = false;
    let loadingTask: PdfLoadingTask | null = null;
    const timeout = window.setTimeout(() => {
      if (cancelled) return;
      loadTimedOut = true;
      setError("Local PDF viewing exceeded the two-minute safety limit. Reopen the PDF to try again.");
      setLoading(false);
      void loadingTask?.destroy();
    }, 120_000);
    documentRef.current = null;
    setLoading(true);
    setRendering(false);
    setError("");
    setPageText("");
    setPageCount(0);
    setPageNumber(1);

    void (async () => {
      try {
        if (typeof Worker === "undefined") {
          throw new Error("This browser does not support isolated local PDF viewing. Enable Web Workers or use a supported browser.");
        }
        const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
        const workerAsset = await import("pdfjs-dist/legacy/build/pdf.worker.mjs?url");
        pdfjs.GlobalWorkerOptions.workerSrc = workerAsset.default;
        if (cancelled || loadTimedOut) return;
        loadingTask = pdfjs.getDocument({
          url: src,
          useSystemFonts: true,
          enableXfa: false,
          verbosity: 0,
        }) as unknown as PdfLoadingTask;
        const document = await loadingTask.promise;
        if (cancelled) { await document.destroy(); return; }
        if (!Number.isSafeInteger(document.numPages) || document.numPages < 1) {
          throw new Error("This PDF has no readable pages.");
        }
        documentRef.current = document;
        const storage = storageKeyRef.current ? safeStorage() : null;
        setPageNumber(storage && storageKeyRef.current ? clampPage(recallPdfPage(storage, storageKeyRef.current), document.numPages) : 1);
        setPageCount(document.numPages);
        setLoading(false);
        setError("");
      } catch (cause) {
        if (!cancelled) {
          setError(loadTimedOut
            ? "Local PDF viewing exceeded the two-minute safety limit. Reopen the PDF to try again."
            : cause instanceof Error ? cause.message : "This PDF could not be opened locally.");
          setLoading(false);
        }
      } finally {
        window.clearTimeout(timeout);
      }
    })();

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      const document = documentRef.current;
      documentRef.current = null;
      if (document) void document.destroy();
      else if (loadingTask) void loadingTask.destroy();
    };
  }, [src]);

  useEffect(() => {
    if (!storageKey || pageCount < 1) return;
    const storage = safeStorage();
    if (storage) rememberPdfPage(storage, storageKey, pageNumber);
  }, [storageKey, pageCount, pageNumber]);

  useEffect(() => {
    if (!focus) return;
    wasFocused.current = true;
    const previous = window.document.body.style.overflow;
    window.document.body.style.overflow = "hidden";
    sectionRef.current?.focus();
    const onEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setFocus(false); };
    window.addEventListener("keydown", onEscape);
    return () => {
      window.document.body.style.overflow = previous;
      window.removeEventListener("keydown", onEscape);
    };
  }, [focus]);

  useEffect(() => {
    if (!focus && wasFocused.current) {
      wasFocused.current = false;
      toggleRef.current?.focus();
    }
  }, [focus]);

  useEffect(() => {
    // Reading aloud belongs to the page on screen: stop when the page, file or viewer changes.
    return () => {
      if (listeningRef.current) {
        listeningRef.current = false;
        stopSpeaking();
      }
    };
  }, [pageNumber, src]);

  useEffect(() => { setJump(String(pageNumber)); setQuoteMessage(""); setListening(false); }, [pageNumber, src]);

  useEffect(() => {
    const document = documentRef.current;
    const targets: RenderTarget[] = [{ pageNo: pageNumber, canvas: canvasRef.current, wrap: wrap1Ref.current }];
    if (showSpread && pageNumber + 1 <= pageCount) {
      targets.push({ pageNo: pageNumber + 1, canvas: canvas2Ref.current, wrap: wrap2Ref.current });
    }
    if (!document || !targets[0]?.canvas || pageCount < 1 || pageNumber < 1 || pageNumber > pageCount) return;

    let cancelled = false;
    const pages: PdfPageProxy[] = [];
    const tasks: Array<{ cancel(): void }> = [];
    let renderTimeout: number | undefined;
    let renderTimedOut = false;
    setRendering(true);
    setError("");
    setPageText("");

    const draw = async (target: RenderTarget): Promise<string> => {
      const canvas = target.canvas;
      if (!canvas) return "";
      const page = await document.getPage(target.pageNo);
      pages.push(page);
      if (cancelled) return "";
      const base = page.getViewport({ scale: 1 });
      if (!Number.isFinite(base.width) || !Number.isFinite(base.height) || base.width <= 0 || base.height <= 0) {
        throw new Error("This PDF page has invalid dimensions.");
      }
      const crop = trim ? TRIM_FRACTION : 0;
      const available = showSpread ? (containerWidth - 40) / 2 : containerWidth - 24;
      const fitScale = Math.min(focus ? 1.8 : 1, Math.max(0.2, available / (base.width * (1 - 2 * crop))));
      const desiredScale = Math.min(2.5, Math.max(0.35, fitScale * zoom));
      const pixelRatio = Math.min(Math.max(window.devicePixelRatio || 1, 1), 2);
      // Bound each backing canvas to ~48 MB and 8,192 pixels on either edge.
      const backingScale = computeABookPdfBackingScale(base.width, base.height, desiredScale, pixelRatio);
      const scale = backingScale / pixelRatio;
      const cssViewport = page.getViewport({ scale });
      const renderViewport = page.getViewport({ scale: backingScale });
      const context = canvas.getContext("2d", { alpha: false });
      if (!context) throw new Error("This browser could not create a local PDF canvas.");
      canvas.width = Math.ceil(renderViewport.width);
      canvas.height = Math.ceil(renderViewport.height);
      const cssWidth = Math.ceil(cssViewport.width);
      const cssHeight = Math.ceil(cssViewport.height);
      canvas.style.width = cssWidth + "px";
      canvas.style.height = cssHeight + "px";
      // Trim margins: crop an even border off every side with CSS only; the PDF itself is untouched.
      canvas.style.marginLeft = crop ? -Math.round(cssWidth * crop) + "px" : "";
      canvas.style.marginTop = crop ? -Math.round(cssHeight * crop) + "px" : "";
      if (target.wrap) {
        target.wrap.style.width = crop ? Math.ceil(cssWidth * (1 - 2 * crop)) + "px" : "";
        target.wrap.style.height = crop ? Math.ceil(cssHeight * (1 - 2 * crop)) + "px" : "";
      }
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);

      const contentPromise = page.getTextContent();
      const renderTask = page.render({ canvasContext: context, viewport: renderViewport });
      tasks.push(renderTask);
      const [content] = await Promise.all([contentPromise, renderTask.promise]);
      return extractPageText(content.items);
    };

    void (async () => {
      try {
        renderTimeout = window.setTimeout(() => {
          if (cancelled) return;
          renderTimedOut = true;
          tasks.forEach((task) => task.cancel());
          void document.destroy();
          documentRef.current = null;
          setPageCount(0);
        }, 45_000);
        const texts = await Promise.all(targets.map((target) => draw(target)));
        if (!cancelled) setPageText(texts.filter(Boolean).join("\n\n"));
      } catch (cause) {
        if (!cancelled) {
          setError(renderTimedOut
            ? "Local PDF page rendering exceeded the 45-second safety limit. Reopen the PDF to try again."
            : cause instanceof Error ? cause.message : "This PDF page could not be rendered locally.");
        }
      } finally {
        if (renderTimeout !== undefined) window.clearTimeout(renderTimeout);
        pages.forEach((page) => page.cleanup());
        if (!cancelled) setRendering(false);
      }
    })();

    return () => {
      cancelled = true;
      if (renderTimeout !== undefined) window.clearTimeout(renderTimeout);
      tasks.forEach((task) => task.cancel());
      pages.forEach((page) => page.cleanup());
    };
  }, [pageCount, pageNumber, zoom, containerWidth, src, showSpread, trim, focus]);

  function goTo(page: number) {
    if (pageCount < 1) return;
    setPageNumber(clampPage(page, pageCount));
  }

  function commitJump() {
    const requested = Number.parseInt(jump, 10);
    if (Number.isFinite(requested)) goTo(requested);
    else setJump(String(pageNumber));
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
    const target = event.target as HTMLElement;
    const root = sectionRef.current;
    if (event.key === "Tab" && focus && root) {
      const items: HTMLElement[] = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE));
      const first = items[0];
      const last = items[items.length - 1];
      const active = window.document.activeElement;
      if (first && last) {
        if (event.shiftKey && (active === first || active === root)) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && active === last) { event.preventDefault(); first.focus(); }
      }
      return;
    }
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName) || loading) return;
    const paging = event.key === "PageDown" || event.key === "PageUp";
    if (!paging && zoom > 1) return; // arrow keys scroll a zoomed page
    if (event.key === "ArrowRight" || event.key === "PageDown") { event.preventDefault(); goTo(pageNumber + step); }
    else if (event.key === "ArrowLeft" || event.key === "PageUp") { event.preventDefault(); goTo(pageNumber - step); }
  }

  function handleTouchStart(event: ReactTouchEvent<HTMLElement>) {
    const touch = event.touches[0];
    touchStart.current = event.touches.length === 1 && touch ? { x: touch.clientX, y: touch.clientY } : null;
  }

  function handleTouchEnd(event: ReactTouchEvent<HTMLElement>) {
    const start = touchStart.current;
    const touch = event.changedTouches[0];
    touchStart.current = null;
    if (!start || !touch || zoom > 1) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 2) goTo(pageNumber + (dx < 0 ? step : -step));
  }

  function quoteSelection() {
    const selection = typeof window === "undefined" ? null : window.getSelection();
    const holder = textRef.current;
    const text = selection && !selection.isCollapsed && holder && selection.anchorNode && holder.contains(selection.anchorNode) ? selection.toString() : "";
    if (!text.trim()) { setQuoteMessage("Select some text in the box above first, or quote the whole page."); return; }
    onQuote?.({ text, page: pageNumber });
    setQuoteMessage("Quote added to your note.");
  }

  function quotePage() {
    if (!pageText.trim()) return;
    onQuote?.({ text: pageText, page: pageNumber });
    setQuoteMessage("Page text added to your note as a quote.");
  }

  async function toggleListening() {
    if (listening) { listeningRef.current = false; stopSpeaking(); setListening(false); return; }
    listeningRef.current = true;
    setListening(true);
    const result = await startSpeaking(pageText, { onEnd: () => { listeningRef.current = false; setListening(false); } });
    if (!result.ok) { listeningRef.current = false; setListening(false); setQuoteMessage(result.message); }
  }

  const filter = pdfThemeFilter(theme);
  const pageLabel = showSpread && pageNumber + 1 <= pageCount ? pageNumber + "–" + (pageNumber + 1) : String(pageNumber);

  const gutterShade = (side: "left" | "right") => (
    <span
      aria-hidden="true"
      className={"pointer-events-none absolute inset-y-0 w-8 " + (side === "left" ? "right-0" : "left-0")}
      style={{ background: "linear-gradient(to " + (side === "left" ? "left" : "right") + ", rgb(60 40 10 / 0.28), transparent)" }}
    />
  );

  const reader = (
    <section
      ref={sectionRef}
      tabIndex={-1}
      role={focus ? "dialog" : undefined}
      aria-modal={focus ? true : undefined}
      aria-label="Local PDF reader"
      onKeyDown={handleKeyDown}
      className={focus
        ? "abook-portal fixed inset-0 z-[100] flex flex-col gap-3 overflow-hidden p-3 outline-none sm:p-5"
        : "space-y-3 rounded-lg border border-border bg-surface p-3 outline-none"}
      data-theme={focus ? theme : undefined}
      style={focus ? ({ ...readingPrefsStyle({ ...DEFAULT_READING_PREFS, theme }), background: "var(--abook-paper)", color: "var(--abook-ink)" } as CSSProperties) : undefined}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold">{fileName}</p>
          <p className="text-[11px] text-muted" role="status">
            {loading ? "Opening PDF locally…" : rendering ? "Rendering page locally…" : pageCount ? "Page " + pageLabel + " of " + pageCount : "PDF viewer"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <Button size="sm" variant="outline" disabled={loading || pageNumber <= 1} onClick={() => goTo(pageNumber - step)}>Previous</Button>
          <Button size="sm" variant="outline" disabled={loading || pageNumber + step > pageCount} onClick={() => goTo(pageNumber + step)}>Next</Button>
          <input
            value={jump}
            onChange={(event) => setJump(event.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
            onBlur={commitJump}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commitJump(); } }}
            inputMode="numeric"
            aria-label="Go to page"
            disabled={loading || pageCount < 1}
            className="min-h-8 w-14 rounded-md border border-border bg-surface px-2 text-center text-xs"
          />
          <Button size="sm" variant="outline" disabled={loading || zoom <= 0.5} onClick={() => setZoom((value) => Math.max(0.5, Number((value - 0.25).toFixed(2))))} aria-label="Zoom out">−</Button>
          <span className="min-w-10 text-center text-xs text-muted">{Math.round(zoom * 100)}%</span>
          <Button size="sm" variant="outline" disabled={loading || zoom >= 2} onClick={() => setZoom((value) => Math.min(2, Number((value + 0.25).toFixed(2))))} aria-label="Zoom in">+</Button>
          <Button size="sm" variant="outline" aria-pressed={trim} disabled={loading} onClick={() => setTrim((value) => !value)} title="Crop the blank page margins on screen">Trim margins</Button>
          {focus ? <Button size="sm" variant="outline" aria-pressed={spread} onClick={() => setSpread((value) => !value)} title="Show two pages side by side on wide screens">Two pages</Button> : null}
          <Button ref={toggleRef} size="sm" variant="outline" disabled={loading} onClick={() => setFocus((value) => !value)} aria-label={focus ? "Close full-screen reading" : "Read full screen"}>{focus ? "Close" : "Full screen"}</Button>
        </div>
      </div>
      {error ? <p role="alert" className="rounded-md border border-red-500/30 bg-red-500/5 p-2 text-xs text-red-700 dark:text-red-300">{error}</p> : null}
      <div
        ref={viewportRef}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className={focus ? "min-h-0 flex-1 overflow-auto rounded-md bg-surface-2 p-3" : "max-h-[640px] overflow-auto rounded-md bg-surface-2 p-3"}
      >
        <div className="flex min-w-0 justify-center">
          <div ref={wrap1Ref} className="relative overflow-hidden bg-white shadow-md" style={{ filter }}>
            <canvas ref={canvasRef} aria-label={fileName + " page " + pageNumber} className="block max-w-none bg-white" />
            {showSpread ? gutterShade("left") : null}
          </div>
          {showSpread && pageNumber + 1 <= pageCount ? (
            <div ref={wrap2Ref} className="relative overflow-hidden bg-white shadow-md" style={{ filter }}>
              <canvas ref={canvas2Ref} aria-label={fileName + " page " + (pageNumber + 1)} className="block max-w-none bg-white" />
              {gutterShade("right")}
            </div>
          ) : null}
        </div>
        {loading ? <p className="py-16 text-center text-xs text-muted">Loading local PDF…</p> : null}
        {!loading && pageCount === 0 && !error ? <p className="py-16 text-center text-xs text-muted">No pages available.</p> : null}
      </div>
      {pageText && !loading ? <details className="shrink-0 rounded-md border border-border p-2">
        <summary className="cursor-pointer text-xs font-semibold">Selectable text on this page</summary>
        <pre ref={textRef} className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words text-xs leading-relaxed">{pageText}</pre>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {onQuote ? <>
            <Button size="sm" variant="outline" onMouseDown={(event) => event.preventDefault()} onClick={quoteSelection}>Quote selection to note</Button>
            <Button size="sm" variant="outline" onClick={quotePage}>Quote whole page</Button>
          </> : null}
          {speechOk ? <Button size="sm" variant="outline" aria-pressed={listening} onClick={() => void toggleListening()}>{listening ? "Stop listening" : "Listen to this page"}</Button> : null}
        </div>
        {quoteMessage ? <p role="status" className="mt-2 text-xs text-muted">{quoteMessage}</p> : null}
      </details> : null}
      <p className="text-[11px] text-muted">PDF pages are rendered on this device. Scanned image-only pages need local OCR for searchable text.</p>
    </section>
  );

  // Full-screen reading is portaled to <body>: the book's page-turn transform would otherwise trap a fixed overlay.
  return focus && typeof window !== "undefined" ? createPortal(reader, window.document.body) : reader;
}
