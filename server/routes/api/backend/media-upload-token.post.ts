import { defineHandler } from "nitro/h3";
import { createMediaUploadToken } from "../../../../backend/media-upload-auth.mjs";
import { backendConfig } from "../../../../backend/config";
import { jsonResponse } from "../../../../backend/http";

const MAX_MEDIA_FILE_BYTES = 50 * 1024 * 1024;

export default defineHandler((event) => {
  const request = event.req;
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  const config = backendConfig();
  const origin = request.headers.get("origin");
  if (config.allowedOrigin !== "*" && origin !== config.allowedOrigin) {
    return jsonResponse({ error: "Direct media upload authorization is only available from the enV site." }, 403);
  }
  if (!origin && process.env.NODE_ENV === "production") {
    return jsonResponse({ error: "A valid enV site origin is required." }, 403);
  }
  if (!config.media || !config.processorSecret) {
    return jsonResponse({
      error: "Direct media uploads are not configured. Set MEDIA_PROCESSOR_URL and PROCESSOR_SHARED_SECRET on the server.",
    }, 503);
  }

  let endpoint: URL;
  try {
    endpoint = new URL(config.media);
    const allowedProtocols = process.env.NODE_ENV === "production" ? ["https:"] : ["https:", "http:"];
    if (
      !allowedProtocols.includes(endpoint.protocol)
      || endpoint.pathname !== "/media"
      || endpoint.username
      || endpoint.password
      || endpoint.search
      || endpoint.hash
    ) throw new Error("Invalid endpoint");
  } catch {
    return jsonResponse({ error: "MEDIA_PROCESSOR_URL must point to the processor's /media endpoint." }, 503);
  }

  try {
    const grant = createMediaUploadToken(config.processorSecret);
    return jsonResponse({
      endpoint: endpoint.href,
      token: grant.token,
      expiresAt: grant.expiresAt,
      maxFileBytes: MAX_MEDIA_FILE_BYTES,
    });
  } catch {
    return jsonResponse({ error: "The media processor upload authorization is not ready." }, 503);
  }
});
