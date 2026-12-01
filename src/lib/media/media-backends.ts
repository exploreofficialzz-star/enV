import type { MediaJobRequest, MediaRuntimeAdapter } from "./media-runtime";
import { apiUrl } from "@/lib/api/base";

export interface FfmpegExecutionRequest {
  input: Blob;
  outputName: string;
  outputMime: string;
  args: string[];
  toolId: string;
  operation: string;
  params?: Record<string, unknown>;
}

export interface FfmpegRunner {
  run(request: FfmpegExecutionRequest, signal: AbortSignal, onProgress: (progress: number) => void): Promise<Blob>;
}

let ffmpegRunner: FfmpegRunner | null = null;

export function configureFfmpegRunner(runner: FfmpegRunner | null) {
  ffmpegRunner = runner;
}

export function isFfmpegConfigured() {
  return ffmpegRunner !== null;
}

export function createFfmpegAdapter(): MediaRuntimeAdapter {
  return {
    kind: "browser",
    canHandle: (request: MediaJobRequest) => Boolean(ffmpegRunner) && request.operation.startsWith("ffmpeg:"),
    execute: async (request, signal, onProgress) => {
      if (!ffmpegRunner) throw new Error("FFmpeg runtime is not configured on this device.");
      const input = request.params?.input;
      if (!(input instanceof Blob)) throw new Error("An input media file is required.");
      const outputName = String(request.params?.outputName ?? "output.bin");
      const outputMime = String(request.params?.outputMime ?? "application/octet-stream");
      const args = Array.isArray(request.params?.args) ? request.params.args.map(String) : [];
      return ffmpegRunner.run({ input, outputName, outputMime, args, toolId: request.toolId, operation: request.operation, params: request.params }, signal, onProgress);
    },
  };
}

export interface ServerMediaConfig {
  endpoint: string;
  configured: boolean;
}

export function getServerMediaConfig(): ServerMediaConfig {
  const viteEndpoint = typeof import.meta !== "undefined" && typeof import.meta.env?.VITE_MEDIA_PROCESSOR_URL === "string"
    ? String(import.meta.env.VITE_MEDIA_PROCESSOR_URL).trim()
    : "";
  const nodeEndpoint = typeof process !== "undefined" && typeof process.env?.VITE_MEDIA_PROCESSOR_URL === "string"
    ? String(process.env.VITE_MEDIA_PROCESSOR_URL).trim()
    : "";
  const endpoint = viteEndpoint || nodeEndpoint || apiUrl("/api/backend/media");
  return { endpoint, configured: true };
}

export function createServerMediaAdapter(): MediaRuntimeAdapter {
  return {
    kind: "server",
    canHandle: (request) => getServerMediaConfig().configured && request.operation.startsWith("server-media:"),
    execute: async (request, signal, onProgress) => {
      const input = request.params?.input;
      const inputs = Array.isArray(request.params?.inputs) ? request.params.inputs.filter((value): value is Blob => value instanceof Blob) : [];
      if (!(input instanceof Blob) && inputs.length === 0) throw new Error("At least one input media file is required.");
      const safeParams = { ...(request.params ?? {}) };
      delete safeParams.input;
      delete safeParams.file;
      delete safeParams.fileName;
      delete safeParams.inputs;
      delete safeParams.fileNames;
      onProgress(5);
      const fileNames = Array.isArray(request.params?.fileNames) ? request.params.fileNames.map(String) : [];
      const sourceFiles = input instanceof Blob ? [{ value: input, name: String(request.params?.fileName ?? "input") }] : inputs.map((value, index) => ({ value, name: fileNames[index] ?? `input-${index + 1}` }));
      const totalFileBytes = sourceFiles.reduce((total, file) => total + file.value.size, 0);
      const gatewayEndpoint = apiUrl("/api/backend/media");
      const gatewayLimit = 4 * 1024 * 1024;
      const maxFileBytes = 50 * 1024 * 1024;
      if (totalFileBytes > maxFileBytes) throw new Error("The media processor accepts up to 50 MB of combined input files per job.");

      let endpoint = gatewayEndpoint;
      let uploadHeaders: Record<string, string> = {};
      let grantResponse: Response | undefined;
      try {
        grantResponse = await fetch(apiUrl("/api/backend/media-upload-token"), {
          method: "POST",
          credentials: "same-origin",
          headers: { Accept: "application/json" },
          signal,
          cache: "no-store",
        });
      } catch (error) {
        if (signal.aborted) throw error;
        if (totalFileBytes > gatewayLimit) {
          throw new Error("Direct media upload authorization is unavailable. Configure MEDIA_PROCESSOR_URL and PROCESSOR_SHARED_SECRET on the server.");
        }
      }

      if (grantResponse?.ok) {
        const grant = await grantResponse.json() as { endpoint?: unknown; token?: unknown; maxFileBytes?: unknown };
        if (typeof grant.endpoint !== "string" || typeof grant.token !== "string" || !grant.token) {
          throw new Error("The media upload authorization response is invalid.");
        }
        const directUrl = new URL(grant.endpoint, window.location.origin);
        if (!["https:", "http:"].includes(directUrl.protocol) || directUrl.pathname !== "/media" || directUrl.username || directUrl.password || directUrl.search || directUrl.hash) {
          throw new Error("The configured direct media endpoint is invalid.");
        }
        endpoint = directUrl.href;
        uploadHeaders = { "x-env-media-upload-token": grant.token };
        const authorizedMaxBytes = Number.isSafeInteger(grant.maxFileBytes) && Number(grant.maxFileBytes) > 0
          ? Number(grant.maxFileBytes)
          : maxFileBytes;
        if (totalFileBytes > authorizedMaxBytes) {
          throw new Error(`The media processor accepts up to ${Math.floor(authorizedMaxBytes / (1024 * 1024))} MB of combined input files per job.`);
        }
      } else if (totalFileBytes > gatewayLimit) {
        const failure = await grantResponse?.json().catch(() => ({})) as { error?: string } | undefined;
        throw new Error(failure?.error || "Direct media uploads are not configured. Set MEDIA_PROCESSOR_URL and PROCESSOR_SHARED_SECRET on the server.");
      }

      if (endpoint === gatewayEndpoint && totalFileBytes > gatewayLimit) {
        throw new Error("Files larger than 4 MB must use the configured direct media processor.");
      }

      let response: Response;
      const form = new FormData();
      if (input instanceof Blob) form.append("file", input, String(request.params?.fileName ?? "input"));
      inputs.forEach((value, index) => form.append("files", value, fileNames[index] ?? `input-${index + 1}`));
      form.append("toolId", request.toolId);
      form.append("operation", request.operation.replace(/^server-media:/, ""));
      form.append("outputName", String(request.params?.outputName ?? "output.bin"));
      form.append("params", JSON.stringify(safeParams));
      onProgress(35);
      response = await fetch(endpoint, { method: "POST", body: form, headers: uploadHeaders, signal });
      if (!response.ok) throw new Error(`Media service returned HTTP ${response.status}.`);
      onProgress(90);
      const blob = await response.blob();
      onProgress(100);
      return blob;
    },
  };
}
