import { Unzip, UnzipInflate } from "fflate";

const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_ARCHIVE_BYTES = 250 * 1024 * 1024;
const MAX_ARCHIVE_AUDIO_BYTES = 250 * 1024 * 1024;

const AUDIO_EXTENSIONS = new Set([
  "mp3", "mp2", "wav", "wave", "flac", "ogg", "oga", "opus",
  "m4a", "m4b", "aac", "aiff", "aif", "aifc", "wma", "amr",
  "ape", "ac3", "dts", "caf", "au", "snd", "mka", "wv", "tta",
  "ra", "webm",
]);

const AUDIO_MIME_TYPES: Record<string, string> = {
  mp3: "audio/mpeg", mp2: "audio/mpeg", wav: "audio/wav", wave: "audio/wav",
  flac: "audio/flac", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg",
  m4a: "audio/mp4", m4b: "audio/mp4", aac: "audio/aac",
  aiff: "audio/aiff", aif: "audio/aiff", aifc: "audio/aiff",
  wma: "audio/x-ms-wma", amr: "audio/amr", ape: "audio/ape",
  ac3: "audio/ac3", dts: "audio/vnd.dts", caf: "audio/x-caf",
  au: "audio/basic", snd: "audio/basic", mka: "audio/x-matroska",
  wv: "audio/wavpack", tta: "audio/x-tta", ra: "audio/vnd.rn-realaudio",
  webm: "audio/webm",
};

export const AUDIO_INPUT_ACCEPT = [
  "audio/*", ".mp3", ".mp2", ".wav", ".wave", ".flac", ".ogg", ".oga",
  ".opus", ".m4a", ".m4b", ".aac", ".aiff", ".aif", ".aifc", ".wma",
  ".amr", ".ape", ".ac3", ".dts", ".caf", ".au", ".snd", ".mka",
  ".wv", ".tta", ".ra", ".webm", ".zip",
].join(",");

export function isZipAudioArchive(file: File): boolean {
  return file.name.toLowerCase().endsWith(".zip")
    || file.type === "application/zip"
    || file.type === "application/x-zip-compressed";
}

export function isSupportedAudioFile(file: File): boolean {
  const extension = file.name.toLowerCase().split(".").pop() ?? "";
  return file.type.toLowerCase().startsWith("audio/") || AUDIO_EXTENSIONS.has(extension);
}

function mimeForAudioFile(name: string): string {
  const extension = name.toLowerCase().split(".").pop() ?? "";
  return AUDIO_MIME_TYPES[extension] ?? "application/octet-stream";
}

export type AudioArchiveImport = {
  files: File[];
  skippedOversized: number;
  skippedUnsupportedCompression: number;
  skippedBeyondQueueLimit: number;
};

export async function extractAudioFilesFromZip(
  archive: File,
  availableSlots: number,
): Promise<AudioArchiveImport> {
  if (!isZipAudioArchive(archive)) throw new Error("Choose a ZIP archive.");
  if (archive.size <= 0) throw new Error("The ZIP archive is empty.");
  if (archive.size > MAX_ARCHIVE_BYTES) {
    throw new Error("The ZIP archive is larger than 250 MB. Split it into smaller archives and try again.");
  }
  if (availableSlots <= 0) throw new Error("The queue already contains 50 songs.");

  const bytes = new Uint8Array(await archive.arrayBuffer());
  const files: File[] = [];
  let totalAudioBytes = 0;
  let skippedOversized = 0;
  let skippedUnsupportedCompression = 0;
  let skippedBeyondQueueLimit = 0;
  let extractionError: Error | null = null;

  const unzipper = new Unzip((entry) => {
    const normalizedPath = entry.name.replace(/\\/g, "/");
    if (!normalizedPath || normalizedPath.endsWith("/")) return;
    const name = normalizedPath.split("/").pop() ?? "";
    const extension = name.toLowerCase().split(".").pop() ?? "";
    if (!AUDIO_EXTENSIONS.has(extension)) return;

    if (files.length >= availableSlots) {
      skippedBeyondQueueLimit += 1;
      return;
    }
    if (entry.originalSize !== undefined && entry.originalSize > MAX_FILE_BYTES) {
      skippedOversized += 1;
      return;
    }
    if (entry.compression !== 0 && entry.compression !== 8) {
      skippedUnsupportedCompression += 1;
      return;
    }

    const chunks: ArrayBuffer[] = [];
    let currentFileBytes = 0;
    let rejected = false;

    entry.ondata = (error, chunk, final) => {
      if (error) {
        rejected = true;
        extractionError = new Error("Could not extract " + name + " from the ZIP archive.");
        return;
      }
      if (chunk?.byteLength) {
        const nextFileBytes = currentFileBytes + chunk.byteLength;
        if (nextFileBytes > MAX_FILE_BYTES || totalAudioBytes + nextFileBytes > MAX_ARCHIVE_AUDIO_BYTES) {
          rejected = true;
          skippedOversized += 1;
          entry.terminate();
          return;
        }
        const filePart = new ArrayBuffer(chunk.byteLength);
        new Uint8Array(filePart).set(chunk);
        chunks.push(filePart);
        currentFileBytes = nextFileBytes;
      }
      if (final && !rejected && currentFileBytes > 0) {
        totalAudioBytes += currentFileBytes;
        files.push(new File(chunks, name, {
          type: mimeForAudioFile(name),
          lastModified: archive.lastModified,
        }));
      }
    };

    try {
      entry.start();
    } catch {
      skippedUnsupportedCompression += 1;
    }
  });

  unzipper.register(UnzipInflate);
  try {
    unzipper.push(bytes, true);
  } catch {
    throw new Error("This ZIP archive could not be read. Re-create it as a standard ZIP file and try again.");
  }

  if (extractionError) throw extractionError;
  if (!files.length) throw new Error("No supported audio files were found in this ZIP archive.");
  return { files, skippedOversized, skippedUnsupportedCompression, skippedBeyondQueueLimit };
}
