
export function base64ToWavBlobUrl(base64Data: string, mimeType = "audio/wav"): { url: string; blob: Blob } {
  const cleanBase64 = base64Data.includes(",") ? base64Data.split(",")[1] : base64Data;
  const binaryString = atob(cleanBase64);
  const length = binaryString.length;
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType });
  const url = URL.createObjectURL(blob);
  return { url, blob };
}

export function estimateSpeechDurationSeconds(text: string): number {
  const words = text
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  if (words === 0) return 0;
  // Average natural speaking cadence ~145 words per minute (~2.4 words/sec)
  return Math.max(1, Math.round(words / 2.4));
}

export function formatSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function normalizeFileName(fileName: string, extension: "wav" | "mp3"): string {
  const base = fileName.replace(/\.(wav|mp3)$/i, "");
  return `${base}.${extension}`;
}

export function triggerWavDownload(url: string, fileName: string) {
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = normalizeFileName(fileName, "wav");
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

interface ParsedWavPcm {
  channels: number;
  sampleRate: number;
  left: Int16Array;
  right?: Int16Array;
}

function parseWavBuffer(arrayBuffer: ArrayBuffer): ParsedWavPcm {
  const view = new DataView(arrayBuffer);
  if (view.byteLength < 44) {
    throw new Error("Audio buffer is too small to be a valid WAV file.");
  }

  const riff = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
  const wave = String.fromCharCode(view.getUint8(8), view.getUint8(9), view.getUint8(10), view.getUint8(11));
  if (riff !== "RIFF" || wave !== "WAVE") {
    throw new Error("Unsupported audio container; expected RIFF/WAVE.");
  }

  let channels = 1;
  let sampleRate = 24000;
  let bitsPerSample = 16;
  let dataOffset = -1;
  let dataSize = 0;

  let offset = 12;
  while (offset + 8 <= view.byteLength) {
    const chunkId = String.fromCharCode(
      view.getUint8(offset),
      view.getUint8(offset + 1),
      view.getUint8(offset + 2),
      view.getUint8(offset + 3),
    );
    const chunkSize = view.getUint32(offset + 4, true);

    if (chunkId === "fmt ") {
      channels = view.getUint16(offset + 10, true);
      sampleRate = view.getUint32(offset + 12, true);
      bitsPerSample = view.getUint16(offset + 22, true);
    } else if (chunkId === "data") {
      dataOffset = offset + 8;
      dataSize = Math.min(chunkSize, view.byteLength - dataOffset);
      break;
    }

    // Chunks are word-aligned (padded to even byte count)
    offset += 8 + chunkSize + (chunkSize % 2);
  }

  if (dataOffset < 0 || dataSize <= 0) {
    throw new Error("Could not locate PCM data inside WAV audio.");
  }

  if (bitsPerSample !== 16) {
    throw new Error(`Unsupported WAV bit depth (${bitsPerSample}-bit); expected 16-bit PCM.`);
  }

  const totalSamples = Math.floor(dataSize / 2);
  if (channels === 1) {
    const left = new Int16Array(totalSamples);
    for (let i = 0; i < totalSamples; i++) {
      left[i] = view.getInt16(dataOffset + i * 2, true);
    }
    return { channels: 1, sampleRate, left };
  }

  const frameCount = Math.floor(totalSamples / channels);
  const left = new Int16Array(frameCount);
  const right = new Int16Array(frameCount);
  for (let i = 0; i < frameCount; i++) {
    const base = dataOffset + i * channels * 2;
    left[i] = view.getInt16(base, true);
    right[i] = view.getInt16(base + 2, true);
  }

  return { channels: 2, sampleRate, left, right };
}

const mp3BlobCache = new Map<string, Blob>();
const MAX_MP3_CACHE_ENTRIES = 40;

export async function wavUrlToMp3Blob(wavUrl: string, kbps = 192): Promise<Blob> {
  const cacheKey = `${wavUrl}:${kbps}`;
  const cached = mp3BlobCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const response = await fetch(wavUrl);
  const arrayBuffer = await response.arrayBuffer();
  const { channels, sampleRate, left, right } = parseWavBuffer(arrayBuffer);

  const { Mp3Encoder } = await import("@breezystack/lamejs");
  const encoder = new Mp3Encoder(channels, sampleRate, kbps);
  const chunkSize = 1152;
  const mp3Parts: Uint8Array[] = [];

  for (let i = 0; i < left.length; i += chunkSize) {
    const leftChunk = left.subarray(i, i + chunkSize);
    const encoded =
      channels === 2 && right
        ? encoder.encodeBuffer(leftChunk, right.subarray(i, i + chunkSize))
        : encoder.encodeBuffer(leftChunk);
    if (encoded.length > 0) {
      mp3Parts.push(new Uint8Array(encoded));
    }
  }

  const flushed = encoder.flush();
  if (flushed.length > 0) {
    mp3Parts.push(new Uint8Array(flushed));
  }

  const blobParts: BlobPart[] = mp3Parts.map(
    (part) => part.buffer.slice(part.byteOffset, part.byteOffset + part.byteLength) as ArrayBuffer,
  );
  const mp3Blob = new Blob(blobParts, { type: "audio/mpeg" });

  if (mp3BlobCache.size >= MAX_MP3_CACHE_ENTRIES) {
    const oldestKey = mp3BlobCache.keys().next().value;
    if (oldestKey) mp3BlobCache.delete(oldestKey);
  }
  mp3BlobCache.set(cacheKey, mp3Blob);

  return mp3Blob;
}

export async function triggerMp3Download(wavUrl: string, fileName: string) {
  const mp3Blob = await wavUrlToMp3Blob(wavUrl, 192);
  const mp3Url = URL.createObjectURL(mp3Blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = mp3Url;
    anchor.download = normalizeFileName(fileName, "mp3");
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  } finally {
    setTimeout(() => URL.revokeObjectURL(mp3Url), 1500);
  }
}

export interface ZipAudioEntry {
  audioUrl: string;
  fileSlug: string;
}

export async function triggerZipAudioDownload(
  entries: ZipAudioEntry[],
  format: "mp3" | "wav",
  zipFileName = `onion-tools-chapters-${format}.zip`,
  onProgress?: (completed: number, total: number) => void,
) {
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (format === "mp3") {
      const mp3Blob = await wavUrlToMp3Blob(entry.audioUrl, 192);
      zip.file(`${entry.fileSlug}.mp3`, mp3Blob);
    } else {
      const response = await fetch(entry.audioUrl);
      const wavBlob = await response.blob();
      zip.file(`${entry.fileSlug}.wav`, wavBlob);
    }
    onProgress?.(i + 1, entries.length);
  }

  const zipBlob = await zip.generateAsync({
    type: "blob",
    compression: format === "mp3" ? "STORE" : "DEFLATE",
    ...(format === "wav" ? { compressionOptions: { level: 3 } } : {}),
  });
  const zipUrl = URL.createObjectURL(zipBlob);
  try {
    const anchor = document.createElement("a");
    anchor.href = zipUrl;
    anchor.download = zipFileName;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  } finally {
    setTimeout(() => URL.revokeObjectURL(zipUrl), 2000);
  }
}
