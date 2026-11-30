/** Local lyrics handling for the on-video karaoke overlay. Nothing is uploaded or looked up online. */

export interface LyricLine {
  /** Seconds from the start of the take. Null until a schedule is applied. */
  time: number | null;
  text: string;
}

export const MAX_LYRIC_CHARACTERS = 20000;
export const MAX_LYRIC_LINES = 400;

const TIMESTAMP = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

/**
 * Parse LRC ("[mm:ss.xx] text", several stamps per line allowed) or plain text (one line per row).
 * Metadata tags such as [ar:Artist] are ignored. Result is sorted by time when stamps exist.
 */
export function parseLyrics(source: string): LyricLine[] {
  const text = source.slice(0, MAX_LYRIC_CHARACTERS).replace(/\r\n?/g, "\n");
  const lines: LyricLine[] = [];
  for (const raw of text.split("\n")) {
    if (lines.length >= MAX_LYRIC_LINES) break;
    const stamps: number[] = [];
    TIMESTAMP.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = TIMESTAMP.exec(raw))) {
      const minutes = Number(match[1]);
      const seconds = Number(match[2]);
      const fraction = match[3] ? Number(`0.${match[3]}`) : 0;
      stamps.push(minutes * 60 + seconds + fraction);
    }
    const content = raw.replace(TIMESTAMP, "").trim();
    if (/^\[[a-z]{2,}:[^\]]*\]$/i.test(content)) continue;
    if (!content) continue;
    if (stamps.length) for (const time of stamps) lines.push({ time, text: content });
    else lines.push({ time: null, text: content });
  }
  if (lines.some((line) => line.time !== null)) {
    // Untimed lines in a partly-timed file inherit the previous line's time.
    let previous = 0;
    for (const line of lines) {
      if (line.time === null) line.time = previous;
      else previous = line.time;
    }
    lines.sort((a, b) => (a.time ?? 0) - (b.time ?? 0));
  }
  return lines;
}

export function hasTimestamps(lines: readonly LyricLine[]): boolean {
  return lines.length > 0 && lines.every((line) => line.time !== null);
}

/** Space untimed lines evenly, `secondsPerLine` apart, starting at `startSeconds`. */
export function scheduleEvenly(lines: readonly LyricLine[], secondsPerLine: number, startSeconds = 0): LyricLine[] {
  const step = Math.min(30, Math.max(0.5, Number.isFinite(secondsPerLine) ? secondsPerLine : 4));
  return lines.map((line, index) => ({ text: line.text, time: startSeconds + index * step }));
}

export interface ActiveLyrics {
  index: number;
  previous: string;
  current: string;
  next: string;
  /** 0–1 progress through the current line. */
  progress: number;
}

export function activeLyrics(lines: readonly LyricLine[], seconds: number): ActiveLyrics {
  const empty: ActiveLyrics = { index: -1, previous: "", current: "", next: lines[0]?.text ?? "", progress: 0 };
  if (!lines.length || !Number.isFinite(seconds)) return empty;
  let index = -1;
  for (let i = 0; i < lines.length; i++) {
    const time = lines[i]!.time;
    if (time === null || time > seconds) break;
    index = i;
  }
  if (index < 0) return empty;
  const start = lines[index]!.time ?? 0;
  const nextTime = lines[index + 1]?.time ?? start + 4;
  const span = Math.max(0.2, nextTime - start);
  return {
    index,
    previous: lines[index - 1]?.text ?? "",
    current: lines[index]!.text,
    next: lines[index + 1]?.text ?? "",
    progress: Math.min(1, Math.max(0, (seconds - start) / span)),
  };
}
