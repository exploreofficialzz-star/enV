import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ErrorBanner } from "@/components/tools/error-banner";
import { FileDropzone } from "@/components/tools/file-dropzone";
import { downloadBlob, formatFileSize } from "@/lib/utils";
import { extractMusicMetadata } from "@/lib/media/music-metadata";
import { createServerMediaAdapter } from "@/lib/media/media-backends";
import { MediaJobController } from "@/lib/media/media-runtime";

const MAX_INPUT_BYTES = 50 * 1024 * 1024;
const audioConverterJobs = new MediaJobController([createServerMediaAdapter()]);

const OUTPUT_FORMATS = [
  { value: "mp3", label: "MP3", description: "Compressed, widely compatible" },
  { value: "wav", label: "WAV", description: "Uncompressed PCM" },
  { value: "flac", label: "FLAC", description: "Lossless compression" },
  { value: "ogg", label: "OGG Vorbis", description: "Open compressed audio" },
  { value: "m4a", label: "M4A / AAC", description: "AAC in an MP4 audio container" },
  { value: "opus", label: "Opus", description: "Efficient speech and music codec" },
  { value: "aiff", label: "AIFF", description: "Uncompressed PCM audio" },
] as const;

type OutputFormat = typeof OUTPUT_FORMATS[number]["value"];
type MetadataDraft = {
  title: string; artist: string; album: string; albumArtist: string; year: string; genre: string;
  trackNumber: string; discNumber: string; composer: string; publisher: string; copyright: string;
  bpm: string; comment: string; lyrics: string; language: string; grouping: string;
  description: string; encodedBy: string;
};

const EMPTY_METADATA: MetadataDraft = {
  title: "", artist: "", album: "", albumArtist: "", year: "", genre: "",
  trackNumber: "", discNumber: "", composer: "", publisher: "", copyright: "",
  bpm: "", comment: "", lyrics: "", language: "", grouping: "", description: "", encodedBy: "",
};

const MAIN_FIELDS: Array<{ key: keyof MetadataDraft; label: string }> = [
  { key: "title", label: "Title" }, { key: "artist", label: "Artist" },
  { key: "album", label: "Album" }, { key: "albumArtist", label: "Album artist" },
  { key: "year", label: "Year" }, { key: "genre", label: "Genre" },
  { key: "trackNumber", label: "Track number" }, { key: "discNumber", label: "Disc number" },
  { key: "composer", label: "Composer" },
];

const EXTRA_FIELDS: Array<{ key: keyof MetadataDraft; label: string }> = [
  { key: "publisher", label: "Publisher / label" }, { key: "copyright", label: "Copyright" },
  { key: "bpm", label: "BPM" }, { key: "language", label: "Language" },
  { key: "grouping", label: "Grouping" }, { key: "description", label: "Description" },
  { key: "encodedBy", label: "Encoded by" },
];

function removeExtension(name: string) {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

function safeFileStem(value: string) {
  const safe = value.trim().replaceAll("/", "-").replaceAll(String.fromCharCode(92), "-").replace(/[<>:"|?*]/g, "-").slice(0, 100);
  return safe || "converted-audio";
}

function fieldClass() {
  return "mt-1 block min-h-10 w-full min-w-0 rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring";
}

export function AudioConverterEngine() {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [sourceUrl, setSourceUrl] = useState("");
  const [outputName, setOutputName] = useState("converted-audio");
  const [format, setFormat] = useState<OutputFormat>("mp3");
  const [bitrate, setBitrate] = useState("192");
  const [sampleRate, setSampleRate] = useState("source");
  const [channels, setChannels] = useState("source");
  const [metadata, setMetadata] = useState<MetadataDraft>(EMPTY_METADATA);
  const [clearMetadata, setClearMetadata] = useState(false);
  const [isReadingTags, setIsReadingTags] = useState(false);
  const [isConverting, setIsConverting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!sourceFile) {
      setSourceUrl("");
      return;
    }
    const url = URL.createObjectURL(sourceFile);
    setSourceUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [sourceFile]);

  const updateMetadata = (key: keyof MetadataDraft, value: string) => {
    setMetadata((current) => ({ ...current, [key]: value }));
  };

  const chooseSource = async (file: File) => {
    setError("");
    setNotice("");
    if (file.size <= 0) {
      setError("Choose a non-empty audio file.");
      return;
    }
    if (file.size > MAX_INPUT_BYTES) {
      setError("This tool accepts audio files up to 50 MB per conversion.");
      return;
    }
    setSourceFile(file);
    setOutputName(removeExtension(file.name) || "converted-audio");
    setIsReadingTags(true);
    try {
      const tags = extractMusicMetadata(new Uint8Array(await file.arrayBuffer()), file.name);
      setMetadata({
        title: tags.title ?? "", artist: tags.artist ?? "", album: tags.album ?? "",
        albumArtist: tags.albumArtist ?? "", year: tags.year ?? "", genre: tags.genre ?? "",
        trackNumber: tags.trackNumber ?? "", discNumber: tags.discNumber ?? "",
        composer: tags.composer ?? "", publisher: tags.publisher ?? "", copyright: tags.copyright ?? "",
        bpm: tags.bpm ?? "", comment: tags.comment ?? "", lyrics: "", language: "",
        grouping: "", description: "", encodedBy: "",
      });
      setNotice("Tags were read on this device. Nothing is uploaded until you choose Convert.");
    } catch {
      setMetadata({ ...EMPTY_METADATA, title: removeExtension(file.name) });
      setNotice("The audio file was selected. Existing embedded tags could not be read.");
    } finally {
      setIsReadingTags(false);
    }
  };

  const convert = async () => {
    if (!sourceFile) {
      setError("Choose an audio file first.");
      return;
    }
    setError("");
    setNotice("");
    setIsConverting(true);
    const filename = safeFileStem(outputName) + "." + format;
    try {
      const result = await audioConverterJobs.run({
        toolId: "general-audio-converter",
        operation: "server-media:audio-convert",
        preferredRuntime: "server",
        inputBytes: sourceFile.size,
        inputMime: sourceFile.type || "application/octet-stream",
        params: {
          input: sourceFile, fileName: sourceFile.name, outputName: filename, format,
          bitrate: Number(bitrate), sampleRate: sampleRate === "source" ? 0 : Number(sampleRate),
          channels: channels === "source" ? 0 : Number(channels), clearMetadata, ...metadata,
        },
      });
      downloadBlob(result.blob, filename);
      setNotice("Converted file ready · " + formatFileSize(result.blob.size) + " · original file unchanged.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Audio conversion failed.");
    } finally {
      setIsConverting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">General Audio Converter</h2>
        <p className="text-sm text-subtle">Choose a file, pick an output format, edit its tags, then export a separate converted copy.</p>
      </div>

      <FileDropzone
        accept="audio/*,.mp3,.wav,.flac,.ogg,.oga,.opus,.m4a,.aac,.aiff,.aif,.webm"
        label="Drop an audio file here or browse"
        disabled={isConverting || isReadingTags}
        onFiles={(selected) => { const file = selected[0]; if (file) void chooseSource(file); }}
      />

      {sourceFile ? (
        <div className="space-y-2 rounded-xl border border-border bg-surface-2 p-3">
          <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <p className="min-w-0 break-all text-sm font-medium">{sourceFile.name}</p>
            <span className="shrink-0 text-xs text-subtle">{formatFileSize(sourceFile.size)}</span>
          </div>
          {sourceUrl ? <audio className="block w-full max-w-full" controls preload="metadata" src={sourceUrl}>Audio preview is not supported by this browser.</audio> : null}
          {isReadingTags ? <p className="text-xs text-subtle" role="status">Reading embedded tags locally…</p> : null}
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block min-w-0 text-sm font-medium">
          Output format
          <select className={fieldClass()} value={format} onChange={(event) => setFormat(event.target.value as OutputFormat)}>
            {OUTPUT_FORMATS.map((item) => <option key={item.value} value={item.value}>{item.label} · {item.description}</option>)}
          </select>
        </label>
        <label className="block min-w-0 text-sm font-medium">
          Output file name
          <div className="mt-1 flex min-w-0 items-center rounded-lg border border-border bg-surface">
            <input className="min-h-10 min-w-0 flex-1 bg-transparent px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" value={outputName} onChange={(event) => setOutputName(event.target.value)} aria-label="Output file name without extension" />
            <span className="shrink-0 pr-3 text-xs text-subtle">.{format}</span>
          </div>
        </label>
        {["mp3", "ogg", "m4a", "opus"].includes(format) ? (
          <label className="block text-sm font-medium">
            Audio bitrate
            <select className={fieldClass()} value={bitrate} onChange={(event) => setBitrate(event.target.value)}>
              {[96, 128, 160, 192, 256, 320].map((rate) => <option key={rate} value={rate}>{rate} kbps</option>)}
            </select>
          </label>
        ) : null}
        <label className="block text-sm font-medium">
          Sample rate
          <select className={fieldClass()} value={sampleRate} onChange={(event) => setSampleRate(event.target.value)}>
            <option value="source">Keep source rate</option>
            {[22050, 32000, 44100, 48000, 88200, 96000].map((rate) => <option key={rate} value={rate}>{rate.toLocaleString()} Hz</option>)}
          </select>
        </label>
        <label className="block text-sm font-medium">
          Channels
          <select className={fieldClass()} value={channels} onChange={(event) => setChannels(event.target.value)}>
            <option value="source">Keep source layout</option>
            <option value="1">Mono</option>
            <option value="2">Stereo</option>
          </select>
        </label>
      </div>

      <section className="space-y-3 rounded-xl border border-border p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">Embedded metadata</h3>
            <p className="text-xs text-subtle">{isReadingTags ? "Reading source tags…" : "Common fields are prefilled when the source format exposes them."}</p>
          </div>
          <span className="text-xs text-subtle">Edited on this device</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {MAIN_FIELDS.map(({ key, label }) => (
            <label key={key} className="block min-w-0 text-sm">
              {label}
              <input className={fieldClass()} value={metadata[key]} onChange={(event) => updateMetadata(key, event.target.value)} maxLength={512} />
            </label>
          ))}
        </div>
        <details className="rounded-lg border border-border px-3 py-2">
          <summary className="cursor-pointer text-sm font-medium">More tags</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {EXTRA_FIELDS.map(({ key, label }) => (
              <label key={key} className="block min-w-0 text-sm">
                {label}
                <input className={fieldClass()} value={metadata[key]} onChange={(event) => updateMetadata(key, event.target.value)} maxLength={512} />
              </label>
            ))}
            <label className="block min-w-0 text-sm sm:col-span-2">
              Comment
              <textarea className={fieldClass()} rows={2} value={metadata.comment} onChange={(event) => updateMetadata("comment", event.target.value)} maxLength={512} />
            </label>
            <label className="block min-w-0 text-sm sm:col-span-2">
              Lyrics
              <textarea className={fieldClass()} rows={4} value={metadata.lyrics} onChange={(event) => updateMetadata("lyrics", event.target.value)} maxLength={8000} />
            </label>
          </div>
        </details>
        <label className="flex items-start gap-2 text-xs text-subtle">
          <input className="mt-0.5 size-4 shrink-0 accent-current" type="checkbox" checked={clearMetadata} onChange={(event) => setClearMetadata(event.target.checked)} />
          <span>Remove source tags that are not shown above. Leave this off to preserve other metadata where the output format supports it.</span>
        </label>
      </section>

      <div className="space-y-2 rounded-xl border border-border bg-surface-2 p-3">
        <p className="text-xs text-subtle">Conversion uses the enV media processor. Your selected audio is uploaded only when you press Convert; files up to 50 MB are accepted. The original file is never replaced. Tag support varies by output format.</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => void convert()} disabled={!sourceFile || isConverting || isReadingTags}>
            {isConverting ? "Converting…" : "Convert & download"}
          </Button>
          <Button type="button" variant="ghost" disabled={isConverting} onClick={() => { setSourceFile(null); setMetadata(EMPTY_METADATA); setError(""); setNotice(""); setOutputName("converted-audio"); }}>
            Reset
          </Button>
        </div>
      </div>

      {notice ? <p className="text-sm text-subtle" role="status">{notice}</p> : null}
      <ErrorBanner message={error} />
    </div>
  );
};
