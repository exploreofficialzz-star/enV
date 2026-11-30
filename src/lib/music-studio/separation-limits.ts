import { separatorWorkingSetBytes } from "./segmented-separator.ts";

/**
 * Memory policy for the streaming separator. The old whole-song separator held about 76 bytes per
 * sample; the streaming engine holds the stereo source, one resampled copy and the finished stems
 * (stems x 2 channels x 4 bytes) plus a constant-size working set, so the same per-tier memory budget
 * now covers a longer track.
 */
export const LEGACY_BYTES_PER_SAMPLE = 76;

export function streamingBytesPerSample(stemCount = 4): number {
  return 4 * (2 + 2 + stemCount * 2);
}

export function streamingSeparationWorkingSetBytes(durationSeconds: number, sampleRate = 44100, modelBytes = 166_000_000, stemCount = 4, segmentSamples = Math.round(7.8 * 44100)): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds < 0 || !Number.isFinite(sampleRate) || sampleRate <= 0 || !Number.isFinite(modelBytes) || modelBytes < 0) {
    throw new Error("Duration, sample rate and model size must be finite non-negative values; sample rate must be positive.");
  }
  return Math.ceil(modelBytes + separatorWorkingSetBytes(segmentSamples, stemCount) + durationSeconds * sampleRate * streamingBytesPerSample(stemCount));
}

/** Seconds per tier of the previous policy (reported device memory, mobile flag). */
function legacySeconds(deviceMemoryGiB: number | null | undefined, isMobile: boolean): number {
  if (deviceMemoryGiB == null || !Number.isFinite(deviceMemoryGiB) || deviceMemoryGiB <= 0) return isMobile ? 60 : 90;
  if (deviceMemoryGiB <= 4) return isMobile ? 45 : 60;
  if (deviceMemoryGiB <= 8) return isMobile ? 75 : 120;
  if (deviceMemoryGiB <= 16) return isMobile ? 120 : 180;
  return isMobile ? 150 : 240;
}

/** Longest track (seconds) separated in one go at the same memory budget as before, rounded down to 5 s. */
export function streamingSeparationLimitSeconds(deviceMemoryGiB?: number | null, isMobile = false, stemCount = 4): number {
  const budgetPerSample = legacySeconds(deviceMemoryGiB, isMobile) * LEGACY_BYTES_PER_SAMPLE;
  return Math.floor(budgetPerSample / streamingBytesPerSample(stemCount) / 5) * 5;
}
