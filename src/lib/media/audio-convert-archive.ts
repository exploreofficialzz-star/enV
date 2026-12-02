import { ZipWriter } from "@zip.js/zip.js";

export type AudioConvertArchiveEntry = {
  name: string;
  blob: Blob;
};

export type AudioConvertArchiveProgress = (
  completedBytes: number,
  totalBytes: number,
  currentName: string,
) => void;

/**
 * Writes the converted outputs to one ZIP using a streaming sink. Audio is
 * already encoded, so entries are stored without a second compression pass.
 */
export async function writeAudioConvertArchive(
  entries: readonly AudioConvertArchiveEntry[],
  destination: WritableStream<Uint8Array>,
  onProgress?: AudioConvertArchiveProgress,
): Promise<void> {
  if (!entries.length) throw new Error("There are no converted songs to package.");
  if (entries.length > 50) throw new Error("A batch ZIP can contain up to 50 converted songs.");

  const names = new Set<string>();
  for (const entry of entries) {
    const name = entry.name.trim();
    if (!name || name.includes("/") || name.includes("\\\\") || name.includes("\\0")) {
      throw new Error("A converted song has an invalid ZIP file name.");
    }
    const key = name.toLocaleLowerCase();
    if (names.has(key)) throw new Error("Two converted songs have the same ZIP file name: " + name);
    names.add(key);
  }

  const totalBytes = entries.reduce((total, entry) => total + entry.blob.size, 0);
  const writer = new ZipWriter(destination, {
    level: 0,
    useWebWorkers: typeof window !== "undefined",
    keepOrder: true,
  });
  let completedBytes = 0;

  for (const entry of entries) {
    await writer.add(entry.name, entry.blob.stream(), {
      level: 0,
      compressionMethod: 0,
      uncompressedSize: entry.blob.size,
      onprogress: (current: number) => {
        onProgress?.(Math.min(totalBytes, completedBytes + current), totalBytes, entry.name);
      },
    });
    completedBytes += entry.blob.size;
    onProgress?.(completedBytes, totalBytes, entry.name);
  }

  await writer.close();
}
