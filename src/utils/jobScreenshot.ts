const ALLOWED_JOB_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

export const MAX_JOB_SCREENSHOT_SOURCE_BYTES = 25 * 1024 * 1024;
export const MAX_COMPRESSED_JOB_IMAGE_CHARS = 2_000_000;
const MAX_JOB_IMAGE_EDGE = 2000;

export type JobScreenshotErrorCode =
  | "unsupported-type"
  | "file-too-large"
  | "decode-failed"
  | "too-large";

export class JobScreenshotError extends Error {
  code: JobScreenshotErrorCode;

  constructor(code: JobScreenshotErrorCode) {
    super(code);
    this.name = "JobScreenshotError";
    this.code = code;
  }
}

export const isAllowedJobImageType = (type: string) =>
  ALLOWED_JOB_IMAGE_TYPES.has(type);

const loadImage = (file: File) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new JobScreenshotError("decode-failed"));
    };
    image.src = url;
  });

/**
 * Compresses a job-posting screenshot locally into a JPEG data URL. Text needs
 * more resolution than a profile photo, so the long edge is kept up to 2000px
 * while quality is lowered only as far as needed to stay under the payload cap.
 */
export const compressJobScreenshot = async (file: File): Promise<string> => {
  if (!isAllowedJobImageType(file.type)) {
    throw new JobScreenshotError("unsupported-type");
  }
  if (file.size > MAX_JOB_SCREENSHOT_SOURCE_BYTES) {
    throw new JobScreenshotError("file-too-large");
  }

  const image = await loadImage(file);
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  if (!width || !height) throw new JobScreenshotError("decode-failed");

  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) throw new JobScreenshotError("decode-failed");

  let scale = Math.min(1, MAX_JOB_IMAGE_EDGE / Math.max(width, height));
  const qualities = [0.85, 0.75, 0.65, 0.55];
  try {
    for (let pass = 0; pass < 2; pass += 1) {
      const targetWidth = Math.max(1, Math.round(width * scale));
      const targetHeight = Math.max(1, Math.round(height * scale));
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      // JPEG has no alpha channel; give transparent screenshots a white base.
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, targetWidth, targetHeight);
      context.drawImage(image, 0, 0, targetWidth, targetHeight);

      for (const quality of qualities) {
        const dataUrl = canvas.toDataURL("image/jpeg", quality);
        if (dataUrl.length <= MAX_COMPRESSED_JOB_IMAGE_CHARS) {
          return dataUrl;
        }
      }
      scale *= 0.75;
    }
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
  throw new JobScreenshotError("too-large");
};
