import { defineHandler } from "nitro/h3";
import { backendConfig } from "../../../../backend/config";
import { jsonResponse } from "../../../../backend/http";

export default defineHandler(() => {
  const config = backendConfig();
  const processors = {
    media: Boolean(config.media),
    urlMedia: Boolean(config.urlMedia),
    transcription: Boolean(config.transcription),
    ocr: Boolean(config.ocr),
    documents: Boolean(config.documents),
    websiteScreenshot: Boolean(config.websiteScreenshot),
  };
  const ready = processors.media && processors.urlMedia;
  return jsonResponse({
    ok: ready,
    ready,
    service: "enV backend gateway",
    processors,
    mediaUpload: {
      directUploadEnabled: Boolean(config.media && config.processorSecret),
      maxFileBytes: 50 * 1024 * 1024,
    },
    requiredEnvironment: {
      media: "MEDIA_PROCESSOR_URL",
      urlMedia: "URL_MEDIA_PROCESSOR_URL",
      transcription: "TRANSCRIBE_URL",
      ocr: "OCR_PROCESSOR_URL (or local TESSERACT_BIN/PDFTOPPM_BIN)",
      documents: "DOCUMENT_PROCESSOR_URL (or local PDFTOTEXT_BIN)",
      websiteScreenshot: "WEBSITE_SCREENSHOT_API_URL",
    },
  }, ready ? 200 : 503);
});
