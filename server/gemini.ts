import { GoogleGenAI } from "@google/genai";

export const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

// Audio TTS and transcription require v1beta on @google/genai >= 2.x/3.x.
export const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

export interface SingleSpeechRequest {
  text: string;
  voice: string;
  language: string;
  style?: string;
  tone?: string;
  pace?: string;
  customDirection?: string;
  voiceDesign?: string;
  expressiveMode?: boolean;
}

export interface DialogueLineInput {
  speaker: string;
  text: string;
  style?: string;
}

export interface DialogueSpeakerInput {
  speaker: string;
  voice: string;
}

export interface DialogueSpeechRequest {
  lines: DialogueLineInput[];
  speakers: DialogueSpeakerInput[];
  language?: string;
}

function getErrorStatus(error: unknown): number {
  const errObj = error as { status?: number; statusCode?: number; code?: number };
  if (typeof errObj?.status === "number") return errObj.status;
  if (typeof errObj?.statusCode === "number") return errObj.statusCode;
  if (typeof errObj?.code === "number") return errObj.code;
  return 500;
}

function getErrorMessage(error: unknown): string {
  const errObj = error as {
    message?: string;
    error?: { message?: string; error?: { message?: string } };
  };
  return (
    errObj?.error?.error?.message ||
    errObj?.error?.message ||
    errObj?.message ||
    (error instanceof Error ? error.message : "Unknown Gemini API error")
  );
}

function isQuotaError(error: unknown): boolean {
  const status = getErrorStatus(error);
  const raw = getErrorMessage(error);
  return (
    status === 429 ||
    raw.includes("RESOURCE_EXHAUSTED") ||
    raw.includes("too_many_requests") ||
    raw.toLowerCase().includes("rate limit exceeded")
  );
}

function getRetryAfterSeconds(error: unknown): number | null {
  const errObj = error as { headers?: Headers | Record<string, string> };
  const headers = errObj?.headers;
  if (!headers) return null;
  let val: string | null = null;
  if (typeof (headers as Headers).get === "function") {
    val = (headers as Headers).get("retry-after");
  } else {
    val = (headers as Record<string, string>)["retry-after"] ?? null;
  }
  if (!val) return null;
  const parsed = Number(val);
  return Number.isFinite(parsed) ? parsed : null;
}

export function formatGeminiError(error: unknown): { status: number; message: string } {
  const rawMessage = getErrorMessage(error);
  const status = getErrorStatus(error);

  if (rawMessage.includes("API_KEY_INVALID") || rawMessage.includes("PERMISSION_DENIED") || status === 403) {
    return {
      status: 403,
      message: "Gemini API authentication failed. Please verify your API key in Settings > Secrets.",
    };
  }
  if (isQuotaError(error)) {
    const limitMatch = rawMessage.match(/\(limit:[^)]+\)/i);
    const retryMatch = rawMessage.match(/Please retry in ([^.]+)\./i);
    const details = [limitMatch?.[0], retryMatch ? `Retry in ${retryMatch[1]}.` : null]
      .filter(Boolean)
      .join(" ");
    return {
      status: 429,
      message: details
        ? `API quota exceeded ${details} You can upgrade or attach a billing-enabled API key in Settings > Secrets.`
        : "API quota exceeded. Please wait a moment or check your billing tier in Settings > Secrets.",
    };
  }
  if (rawMessage.includes("NOT_FOUND") || status === 404) {
    return {
      status: 404,
      message: `Requested Gemini model or endpoint was not found: ${rawMessage}`,
    };
  }

  return {
    status: status >= 400 && status < 600 ? status : 500,
    message: rawMessage,
  };
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 1): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      const status = getErrorStatus(error);
      const retryAfterSec = getRetryAfterSeconds(error);
      const isShortRateLimit =
        status === 429 && retryAfterSec !== null && retryAfterSec >= 0 && retryAfterSec <= 3;
      const isTransient = status === 503 || status === 502 || status === 500 || isShortRateLimit;
      if (!isTransient || attempt === maxRetries) {
        throw error;
      }
      const delayMs = isShortRateLimit
        ? Math.max(300, (retryAfterSec ?? 1) * 1000 + 150)
        : 300 * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

const SDK_NO_INTERNAL_RETRY = { maxRetries: 0, timeout: 45000 };
const modelCooldownUntil = new Map<string, number>();

function isModelCoolingDown(model: string): boolean {
  const until = modelCooldownUntil.get(model);
  if (!until) return false;
  if (Date.now() >= until) {
    modelCooldownUntil.delete(model);
    return false;
  }
  return true;
}

function recordModelQuotaIfLong(model: string, error: unknown) {
  if (!isQuotaError(error)) return;
  const retryAfterSec = getRetryAfterSeconds(error);
  if (retryAfterSec !== null && retryAfterSec > 10) {
    modelCooldownUntil.set(model, Date.now() + Math.min(retryAfterSec * 1000, 15 * 60 * 1000));
  }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIndex < items.length) {
        const currentIndex = nextIndex++;
        results[currentIndex] = await worker(items[currentIndex], currentIndex);
      }
    }),
  );
  return results;
}

const MAX_TTS_CHUNK_CHARS = 4200;

function splitTextIntoChunks(rawText: string, maxChars = MAX_TTS_CHUNK_CHARS): string[] {
  const normalized = rawText.trim();
  if (normalized.length <= maxChars) {
    return [normalized];
  }

  const paragraphs = normalized.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const chunks: string[] = [];
  let current = "";

  const pushPiece = (piece: string) => {
    if (!current) {
      current = piece;
    } else if (current.length + 1 + piece.length <= maxChars) {
      current = `${current} ${piece}`;
    } else {
      chunks.push(current);
      current = piece;
    }
  };

  for (const para of paragraphs) {
    if (para.length <= maxChars) {
      pushPiece(para);
      continue;
    }

    const sentences = para.split(/(?<=[.!?])\s+/).filter(Boolean);
    for (const sentence of sentences) {
      if (sentence.length <= maxChars) {
        pushPiece(sentence);
        continue;
      }

      const words = sentence.split(/\s+/).filter(Boolean);
      for (const word of words) {
        if (word.length <= maxChars) {
          pushPiece(word);
        } else {
          if (current) {
            chunks.push(current);
            current = "";
          }
          for (let i = 0; i < word.length; i += maxChars) {
            chunks.push(word.slice(i, i + maxChars));
          }
        }
      }
    }
  }

  if (current) {
    chunks.push(current);
  }

  return chunks;
}

function extractWavPcm(wavBuffer: Buffer): {
  pcmData: Buffer;
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
} {
  let channels = 1;
  let sampleRate = 24000;
  let bitsPerSample = 16;
  let dataOffset = 44;
  let dataSize = Math.max(0, wavBuffer.length - 44);

  if (wavBuffer.length >= 12 && wavBuffer.toString("ascii", 0, 4) === "RIFF") {
    let offset = 12;
    while (offset + 8 <= wavBuffer.length) {
      const chunkId = wavBuffer.toString("ascii", offset, offset + 4);
      const chunkSize = wavBuffer.readUInt32LE(offset + 4);
      if (chunkId === "fmt ") {
        channels = wavBuffer.readUInt16LE(offset + 10);
        sampleRate = wavBuffer.readUInt32LE(offset + 12);
        bitsPerSample = wavBuffer.readUInt16LE(offset + 22);
      } else if (chunkId === "data") {
        dataOffset = offset + 8;
        dataSize = Math.min(chunkSize, wavBuffer.length - dataOffset);
        break;
      }
      offset += 8 + chunkSize + (chunkSize % 2);
    }
  }

  return {
    pcmData: wavBuffer.subarray(dataOffset, dataOffset + dataSize),
    sampleRate,
    channels,
    bitsPerSample,
  };
}

function buildWavBuffer(
  pcmChunks: Buffer[],
  sampleRate: number,
  channels: number,
  bitsPerSample: number,
): Buffer {
  const combinedPcm = Buffer.concat(pcmChunks);
  const blockAlign = (channels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const header = Buffer.alloc(44);

  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + combinedPcm.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(combinedPcm.length, 40);

  return Buffer.concat([header, combinedPcm]);
}

interface CachedSpeechResult {
  audioBase64: string;
  mimeType: string;
  model: string;
  appliedStyle: string;
}

const ttsCache = new Map<string, CachedSpeechResult>();
const MAX_TTS_CACHE_ENTRIES = 30;

function getCachedTts(key: string): CachedSpeechResult | undefined {
  const hit = ttsCache.get(key);
  if (!hit) return undefined;
  ttsCache.delete(key);
  ttsCache.set(key, hit);
  return hit;
}

function setCachedTts(key: string, value: CachedSpeechResult) {
  if (value.audioBase64.length > 8_000_000) return;
  if (ttsCache.size >= MAX_TTS_CACHE_ENTRIES) {
    const oldestKey = ttsCache.keys().next().value;
    if (oldestKey) ttsCache.delete(oldestKey);
  }
  ttsCache.set(key, value);
}

export async function generateSingleSpeech(params: SingleSpeechRequest) {
  const {
    text,
    voice,
    language,
    style,
    tone,
    pace,
    customDirection,
    voiceDesign,
    expressiveMode,
  } = params;

  const hasVocalCues = /<(breath|laugh|gasp)>|\|[^|]+\|/i.test(text);
  const useFlagship = Boolean(expressiveMode || (voiceDesign && voiceDesign.trim().length > 0) || hasVocalCues);
  const primaryModel = useFlagship ? "gemini-3.8-flash-tts" : "gemini-3.8-flash-lite-tts";
  const fallbackModel =
    primaryModel === "gemini-3.8-flash-lite-tts" ? "gemini-3.8-flash-tts" : "gemini-3.8-flash-lite-tts";

  const styleParts = [
    voiceDesign?.trim() ? `Voice persona: ${voiceDesign.trim()}` : "",
    style?.trim() ? `Delivery style: ${style.trim()}` : "",
    tone?.trim() ? `Emotional tone: ${tone.trim()}` : "",
    pace?.trim() ? `Pacing: ${pace.trim()}` : "",
    customDirection?.trim() ? customDirection.trim() : "",
  ].filter(Boolean);

  const combinedStyle = styleParts.join(". ");
  const cacheKey = JSON.stringify([text.trim(), voice || "Kore", language || "en-US", combinedStyle, useFlagship]);
  const cached = getCachedTts(cacheKey);
  if (cached) {
    return cached;
  }

  const chunks = splitTextIntoChunks(text);
  let activeModel =
    isModelCoolingDown(primaryModel) && !isModelCoolingDown(fallbackModel)
      ? fallbackModel
      : primaryModel;

  const callTtsModel = async (targetModel: string, chunkText: string) => {
    const interaction = await withRetry(() =>
      audioAi.interactions.create(
        {
          model: targetModel,
          input: [
            {
              type: "text",
              text: chunkText,
              ...(combinedStyle
                ? {
                    annotations: [
                      {
                        type: "speech_metadata",
                        style: combinedStyle,
                      },
                    ],
                  }
                : {}),
            },
          ],
          response_format: { type: "audio" },
          generation_config: {
            speech_config: [
              {
                language: language || "en-US",
                voice: voice || "Kore",
              },
            ],
          },
          store: false,
        },
        SDK_NO_INTERNAL_RETRY,
      ),
    );

    const audio = interaction.output_audio;
    if (!audio?.data) {
      throw new Error("No audio data was returned by Gemini TTS.");
    }
    return audio;
  };

  const synthesizeChunk = async (chunkText: string) => {
    try {
      return await callTtsModel(activeModel, chunkText);
    } catch (error) {
      recordModelQuotaIfLong(activeModel, error);
      const otherModel =
        activeModel === primaryModel ? fallbackModel : primaryModel;
      if (isQuotaError(error) && !isModelCoolingDown(otherModel)) {
        activeModel = otherModel;
        try {
          return await callTtsModel(activeModel, chunkText);
        } catch (fallbackErr) {
          recordModelQuotaIfLong(activeModel, fallbackErr);
          throw fallbackErr;
        }
      }
      throw error;
    }
  };

  if (chunks.length === 1) {
    const audio = await synthesizeChunk(chunks[0]);
    const result: CachedSpeechResult = {
      audioBase64: audio.data!,
      mimeType: audio.mime_type || "audio/wav",
      model: activeModel,
      appliedStyle: combinedStyle || "Natural default delivery",
    };
    setCachedTts(cacheKey, result);
    return result;
  }

  const audioChunks = await mapWithConcurrency(chunks, 3, (chunkText) =>
    synthesizeChunk(chunkText),
  );

  const pcmParts: Buffer[] = [];
  let sampleRate = 24000;
  let channels = 1;
  let bitsPerSample = 16;

  for (const audio of audioChunks) {
    const wavBuf = Buffer.from(audio.data!, "base64");
    const parsed = extractWavPcm(wavBuf);
    sampleRate = parsed.sampleRate;
    channels = parsed.channels;
    bitsPerSample = parsed.bitsPerSample;
    pcmParts.push(parsed.pcmData);
  }

  const stitchedWav = buildWavBuffer(pcmParts, sampleRate, channels, bitsPerSample);

  const result: CachedSpeechResult = {
    audioBase64: stitchedWav.toString("base64"),
    mimeType: "audio/wav",
    model: activeModel,
    appliedStyle: combinedStyle || "Natural default delivery",
  };
  setCachedTts(cacheKey, result);
  return result;
}

export async function generateDialogueSpeech(params: DialogueSpeechRequest) {
  const { lines, speakers } = params;

  const interaction = await withRetry(() =>
    audioAi.interactions.create(
      {
        model: "gemini-3.8-flash-tts",
        input: lines.map((line) => ({
          type: "text",
          text: `${line.speaker}: ${line.text}`,
          annotations: [
            {
              type: "speech_metadata",
              speaker: line.speaker,
              style: line.style?.trim() || "Natural conversational delivery",
            },
          ],
        })),
        response_format: { type: "audio" },
        generation_config: {
          speech_config: {
            speakers: speakers.map((s) => ({
              speaker: s.speaker,
              voice: s.voice,
            })),
          },
        },
        store: false,
      },
      SDK_NO_INTERNAL_RETRY,
    ),
  );

  const audio = interaction.output_audio;
  if (!audio?.data) {
    throw new Error("No audio data was returned for the dialogue script.");
  }

  return {
    audioBase64: audio.data,
    mimeType: audio.mime_type || "audio/wav",
    model: "gemini-3.8-flash-tts",
  };
}

export async function transcribeAudioFile(
  buffer: Buffer,
  mimeType: string,
  instruction = "Transcribe this audio accurately with clean punctuation and speaker breaks where clear.",
): Promise<string> {
  const interaction = await withRetry(() =>
    audioAi.interactions.create(
      {
        model: "gemini-3.5-transcribe",
        input: [
          {
            type: "audio",
            data: buffer.toString("base64"),
            mime_type: mimeType,
          },
          {
            type: "text",
            text: instruction,
          },
        ],
        store: false,
      },
      SDK_NO_INTERNAL_RETRY,
    ),
  );

  const transcript = interaction.output_text?.trim();
  if (!transcript) {
    throw new Error("No transcription text was returned.");
  }
  return transcript;
}

export async function analyzeImageFile(
  buffer: Buffer,
  mimeType: string,
  prompt = "Describe this image clearly and extract any visible text.",
): Promise<string> {
  const interaction = await withRetry(() =>
    ai.interactions.create(
      {
        model: "gemini-helium",
        input: [
          {
            type: "image",
            mime_type: mimeType,
            data: buffer.toString("base64"),
          },
          {
            type: "text",
            text: prompt,
          },
        ],
        generation_config: { thinking_level: "low" },
        store: false,
      },
      SDK_NO_INTERNAL_RETRY,
    ),
  );

  const result = interaction.output_text?.trim();
  if (!result) {
    throw new Error("No analysis was returned for the uploaded image.");
  }
  return result;
}

const INLINE_LIMIT_BYTES = 10 * 1024 * 1024;

async function prepareDocumentContent(buffer: Buffer, mimeType: string, fileName: string) {
  if (buffer.byteLength <= INLINE_LIMIT_BYTES) {
    return {
      block: {
        type: "document" as const,
        mime_type: mimeType,
        data: buffer.toString("base64"),
      },
      uploadedFileName: null as string | null,
    };
  }

  const blob = new Blob([new Uint8Array(buffer)], { type: mimeType });
  const uploaded = await ai.files.upload({
    file: blob,
    config: {
      mimeType,
      displayName: fileName,
    },
  });

  if (!uploaded.uri) {
    throw new Error("Failed to obtain file URI from Gemini Files API.");
  }

  return {
    block: {
      type: "document" as const,
      uri: uploaded.uri,
      mime_type: mimeType,
    },
    uploadedFileName: uploaded.name ?? null,
  };
}

export interface DocumentAnalysisResult {
  documentTitle: string;
  documentType: string;
  executiveSummary: string;
  keyPoints: string[];
  structuredData: Array<{
    label: string;
    value: string;
    category: string;
  }>;
  readAloudScript: string;
}

export async function analyzeDocumentFile(
  buffer: Buffer,
  mimeType: string,
  fileName: string,
): Promise<DocumentAnalysisResult> {
  const { block, uploadedFileName } = await prepareDocumentContent(buffer, mimeType, fileName);

  try {
    const interaction = await withRetry(() =>
      ai.interactions.create(
        {
          model: "gemini-helium",
          input: [
            block,
            {
              type: "text",
              text: `Analyze this uploaded document (${fileName}) thoroughly and return structured JSON.
1. Identify a clear document title and document type.
2. Write a crisp executive summary (2-4 sentences).
3. Extract 4-8 concise, factual key points grounded strictly in the document.
4. Extract structured data items (dates, figures, metrics, stakeholders, deadlines, sections, or tabular highlights) as label/value/category entries.
5. Write a smooth, engaging "readAloudScript" (150-350 words) written for natural spoken narration with clear transitions and no markdown symbols, bullets, or URLs so it can be read aloud immediately by a text-to-speech voice.`,
            },
          ],
          generation_config: { thinking_level: "low" },
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: {
              type: "object",
              properties: {
                documentTitle: { type: "string" },
                documentType: { type: "string" },
                executiveSummary: { type: "string" },
                keyPoints: {
                  type: "array",
                  items: { type: "string" },
                },
                structuredData: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      label: { type: "string" },
                      value: { type: "string" },
                      category: { type: "string" },
                    },
                    required: ["label", "value", "category"],
                  },
                },
                readAloudScript: { type: "string" },
              },
              required: [
                "documentTitle",
                "documentType",
                "executiveSummary",
                "keyPoints",
                "structuredData",
                "readAloudScript",
              ],
            },
          },
          store: false,
        },
        SDK_NO_INTERNAL_RETRY,
      ),
    );

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      throw new Error("Gemini returned an empty document analysis response.");
    }

    return JSON.parse(rawText) as DocumentAnalysisResult;
  } finally {
    if (uploadedFileName) {
      ai.files.delete({ name: uploadedFileName }).catch(() => {});
    }
  }
}

export async function askDocumentQuestion(
  buffer: Buffer,
  mimeType: string,
  fileName: string,
  question: string,
): Promise<string> {
  const { block, uploadedFileName } = await prepareDocumentContent(buffer, mimeType, fileName);

  try {
    const interaction = await withRetry(() =>
      ai.interactions.create(
        {
          model: "gemini-helium",
          system_instruction:
            "You are a precise document analyst. Answer questions strictly based on the attached document. Be concise, factual, and clear so the answer can also be read aloud cleanly.",
          input: [
            block,
            {
              type: "text",
              text: question,
            },
          ],
          generation_config: { thinking_level: "low" },
          store: false,
        },
        SDK_NO_INTERNAL_RETRY,
      ),
    );

    const answer = interaction.output_text?.trim();
    if (!answer) {
      throw new Error("No answer was generated for the document question.");
    }

    return answer;
  } finally {
    if (uploadedFileName) {
      ai.files.delete({ name: uploadedFileName }).catch(() => {});
    }
  }
}

export interface AssistantAttachment {
  buffer: Buffer;
  mimeType: string;
  fileName: string;
  category: "document" | "audio" | "image" | "text";
}

export interface AssistantHistoryMessage {
  role: "user" | "assistant";
  text: string;
}

export interface AssistantArtifact {
  type: "audio" | "document" | "text";
  audioBase64?: string;
  mimeType?: string;
  title?: string;
  voiceLabel?: string;
  styleSummary?: string;
  modelUsed?: string;
  document?: DocumentAnalysisResult;
  textTitle?: string;
  textContent?: string;
}

export interface AssistantResponse {
  reply: string;
  toolUsed: string | null;
  toolLabel: string | null;
  artifact: AssistantArtifact | null;
}

const ASSISTANT_TOOLS = [
  {
    type: "function" as const,
    name: "convert_text_to_speech",
    description:
      "Convert provided text (or text extracted from an uploaded file) into spoken audio with selectable voice, style, and tone.",
    parameters: {
      type: "object",
      properties: {
        text: {
          type: "string",
          description: "The exact spoken text to read aloud.",
        },
        voice: {
          type: "string",
          description: "One of: Kore, Puck, Charon, Fenrir, Zephyr",
        },
        style: {
          type: "string",
          description: "Delivery style such as Storyteller, News Anchor, Podcast Host, Documentary, Calm Guide, or Natural Reader.",
        },
        tone: {
          type: "string",
          description: "Emotional tone such as Warm & Friendly, Calm & Composed, Energetic & Upbeat, Authoritative, or Reflective.",
        },
        language: {
          type: "string",
          description: "BCP-47 language code such as en-US, es-ES, fr-FR, de-DE, ja-JP.",
        },
      },
      required: ["text"],
    },
  },
  {
    type: "function" as const,
    name: "create_dialogue_audio",
    description: "Generate a two-speaker audio conversation or dialogue script.",
    parameters: {
      type: "object",
      properties: {
        speakerA: { type: "string" },
        voiceA: { type: "string", description: "One of: Kore, Puck, Charon, Fenrir, Zephyr" },
        speakerB: { type: "string" },
        voiceB: { type: "string", description: "One of: Kore, Puck, Charon, Fenrir, Zephyr" },
        turns: {
          type: "array",
          items: {
            type: "object",
            properties: {
              speaker: { type: "string" },
              text: { type: "string" },
              style: { type: "string" },
            },
            required: ["speaker", "text"],
          },
        },
      },
      required: ["speakerA", "speakerB", "turns"],
    },
  },
  {
    type: "function" as const,
    name: "analyze_uploaded_document",
    description:
      "Summarize and extract structured key points, data fields, and a read-aloud narration script from an uploaded PDF, DOCX, XLSX, or PPTX document.",
    parameters: {
      type: "object",
      properties: {
        readSummaryAloud: {
          type: "boolean",
          description: "Set true if the user also asked to read or speak the document summary aloud.",
        },
        voice: {
          type: "string",
          description: "Voice to use if readSummaryAloud is true: Kore, Puck, Charon, Fenrir, Zephyr",
        },
      },
    },
  },
  {
    type: "function" as const,
    name: "transcribe_uploaded_audio",
    description: "Transcribe an uploaded audio file (MP3, WAV, WebM, M4A) into written text.",
    parameters: {
      type: "object",
      properties: {
        instruction: {
          type: "string",
          description: "Optional transcription formatting instruction.",
        },
      },
    },
  },
  {
    type: "function" as const,
    name: "inspect_uploaded_image",
    description: "Describe an uploaded image, extract visible text (OCR), or answer visual questions about it.",
    parameters: {
      type: "object",
      properties: {
        prompt: {
          type: "string",
          description: "What to inspect or extract from the image.",
        },
      },
      required: ["prompt"],
    },
  },
  {
    type: "function" as const,
    name: "transform_text_or_data",
    description:
      "Format, convert, clean, summarize, or transform text, JSON, CSV, or code provided by the user or attached text file.",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "Short title for the transformed result." },
        outputText: { type: "string", description: "The formatted, converted, or cleaned output text." },
      },
      required: ["title", "outputText"],
    },
  },
];

export async function runAssistantAgent(params: {
  message: string;
  history: AssistantHistoryMessage[];
  attachment?: AssistantAttachment | null;
}): Promise<AssistantResponse> {
  const { message, history, attachment } = params;

  const recentHistory = history
    .slice(-6)
    .map((m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.text}`)
    .join("\n");

  const userContent: Array<
    | { type: "text"; text: string }
    | { type: "document"; mime_type: string; data: string }
    | { type: "document"; uri: string; mime_type: string }
    | { type: "image"; mime_type: string; data: string }
  > = [];

  let uploadedTempName: string | null = null;
  let attachmentContextNote = "";

  if (attachment) {
    if (attachment.category === "document") {
      const prepared = await prepareDocumentContent(
        attachment.buffer,
        attachment.mimeType,
        attachment.fileName,
      );
      uploadedTempName = prepared.uploadedFileName;
      userContent.push(prepared.block);
      attachmentContextNote = `[Attached document: ${attachment.fileName} (${attachment.mimeType})]`;
    } else if (attachment.category === "image") {
      userContent.push({
        type: "image",
        mime_type: attachment.mimeType,
        data: attachment.buffer.toString("base64"),
      });
      attachmentContextNote = `[Attached image: ${attachment.fileName} (${attachment.mimeType})]`;
    } else if (attachment.category === "audio") {
      attachmentContextNote = `[Attached audio file ready for transcription: ${attachment.fileName} (${attachment.mimeType}, ${attachment.buffer.byteLength} bytes)]`;
    } else {
      const textContent = attachment.buffer.toString("utf-8").slice(0, 60000);
      attachmentContextNote = `[Attached text file "${attachment.fileName}" contents:\n${textContent}\n]`;
    }
  }

  const promptText = [
    recentHistory ? `Conversation so far:\n${recentHistory}\n` : "",
    attachmentContextNote,
    `User request: ${message || "Please inspect the attached file and choose the best tool to handle it."}`,
  ]
    .filter(Boolean)
    .join("\n");

  userContent.push({ type: "text", text: promptText });

  const systemInstruction = `You are the Onion Tools AI Router. When the user sends a request or attaches a file, automatically choose and invoke the single best matching tool to accomplish their goal, then explain briefly what you did.
- If they want text read aloud, voiceovers, or speech audio: call convert_text_to_speech.
- If they want a two-person dialogue or podcast conversation audio: call create_dialogue_audio.
- If they attach a PDF, DOCX, XLSX, or PPTX document and want analysis/summary/extraction (or ask to read it aloud): call analyze_uploaded_document. If they ask a specific question about the attached document, you can answer directly from the document or call analyze_uploaded_document.
- If they attach an audio file: call transcribe_uploaded_audio.
- If they attach an image: call inspect_uploaded_image.
- If they want JSON/CSV formatting, text cleanup, case conversion, or rewriting: call transform_text_or_data (or answer clearly if conversational).`;

  try {
    const turn1 = await withRetry(() =>
      ai.interactions.create(
        {
          model: "gemini-helium",
          system_instruction: systemInstruction,
          input: userContent,
          tools: ASSISTANT_TOOLS,
          generation_config: { thinking_level: "low" },
          store: false,
        },
        SDK_NO_INTERNAL_RETRY,
      ),
    );

    const functionCalls = (turn1.steps ?? []).filter(
      (step): step is Extract<typeof step, { type: "function_call" }> => step.type === "function_call",
    );

    if (functionCalls.length === 0) {
      return {
        reply: turn1.output_text?.trim() || "I reviewed your request. Let me know if you want me to convert text to speech, transcribe audio, or analyze a file.",
        toolUsed: null,
        toolLabel: null,
        artifact: null,
      };
    }

    let toolUsed: string | null = null;
    let toolLabel: string | null = null;
    let artifact: AssistantArtifact | null = null;

    const resultSteps = await Promise.all(
      functionCalls.map(async (call) => {
        const args = (call.arguments ?? {}) as Record<string, unknown>;
        try {
          if (call.name === "convert_text_to_speech") {
            toolUsed = "text_to_speech";
            toolLabel = "Audio Tools · Text to Speech";
            const speechText = typeof args.text === "string" ? args.text : message;
            const voice = typeof args.voice === "string" ? args.voice : "Kore";
            const style = typeof args.style === "string" ? args.style : "Natural, clear studio reading";
            const tone = typeof args.tone === "string" ? args.tone : "warm and approachable";
            const language = typeof args.language === "string" ? args.language : "en-US";

            const speechRes = await generateSingleSpeech({
              text: speechText,
              voice,
              language,
              style,
              tone,
            });

            artifact = {
              type: "audio",
              audioBase64: speechRes.audioBase64,
              mimeType: speechRes.mimeType,
              title: `${voice} · AI Speech`,
              voiceLabel: voice,
              styleSummary: `${style} · ${tone}`,
              modelUsed: speechRes.model,
            };

            return {
              type: "function_result" as const,
              call_id: call.id,
              name: call.name,
              result: JSON.stringify({
                status: "success",
                voice,
                style,
                tone,
                characters: speechText.length,
              }),
            };
          }

          if (call.name === "create_dialogue_audio") {
            toolUsed = "dialogue";
            toolLabel = "Audio Tools · Dialogue Script";
            const speakerA = typeof args.speakerA === "string" && args.speakerA ? args.speakerA : "Alex";
            const speakerB = typeof args.speakerB === "string" && args.speakerB ? args.speakerB : "Maya";
            const voiceA = typeof args.voiceA === "string" && args.voiceA ? args.voiceA : "Puck";
            const voiceB = typeof args.voiceB === "string" && args.voiceB ? args.voiceB : "Kore";
            const rawTurns = Array.isArray(args.turns) ? args.turns : [];
            const lines = rawTurns
              .filter(
                (t): t is { speaker: string; text: string; style?: string } =>
                  typeof t === "object" && t !== null && typeof (t as { text?: unknown }).text === "string",
              )
              .map((t) => ({
                speaker: t.speaker || speakerA,
                text: t.text,
                style: t.style,
              }));

            const dlgRes = await generateDialogueSpeech({
              speakers: [
                { speaker: speakerA, voice: voiceA },
                { speaker: speakerB, voice: voiceB },
              ],
              lines,
            });

            artifact = {
              type: "audio",
              audioBase64: dlgRes.audioBase64,
              mimeType: dlgRes.mimeType,
              title: `Dialogue: ${speakerA} & ${speakerB}`,
              voiceLabel: `${speakerA} (${voiceA}) & ${speakerB} (${voiceB})`,
              styleSummary: `${lines.length} scripted turns`,
              modelUsed: dlgRes.model,
            };

            return {
              type: "function_result" as const,
              call_id: call.id,
              name: call.name,
              result: JSON.stringify({ status: "success", turns: lines.length }),
            };
          }

          if (call.name === "analyze_uploaded_document") {
            if (!attachment || attachment.category !== "document") {
              return {
                type: "function_result" as const,
                call_id: call.id,
                name: call.name,
                result: JSON.stringify({ error: "No PDF, DOCX, XLSX, or PPTX document was attached." }),
              };
            }
            toolUsed = "document_reader";
            toolLabel = "Document Tools · File Analyzer";
            const analysis = await analyzeDocumentFile(
              attachment.buffer,
              attachment.mimeType,
              attachment.fileName,
            );

            const shouldSpeak = Boolean(args.readSummaryAloud);
            if (shouldSpeak) {
              const voice = typeof args.voice === "string" && args.voice ? args.voice : "Kore";
              const speechRes = await generateSingleSpeech({
                text: analysis.readAloudScript,
                voice,
                language: "en-US",
                style: "Clear editorial briefing",
                tone: "warm and composed",
              });
              toolLabel = "Document Tools + Audio Read Aloud";
              artifact = {
                type: "audio",
                audioBase64: speechRes.audioBase64,
                mimeType: speechRes.mimeType,
                title: analysis.documentTitle,
                voiceLabel: voice,
                styleSummary: "Document Narration",
                modelUsed: speechRes.model,
                document: analysis,
              };
            } else {
              artifact = {
                type: "document",
                document: analysis,
              };
            }

            return {
              type: "function_result" as const,
              call_id: call.id,
              name: call.name,
              result: JSON.stringify({
                status: "success",
                title: analysis.documentTitle,
                summary: analysis.executiveSummary,
                keyPointCount: analysis.keyPoints.length,
              }),
            };
          }

          if (call.name === "transcribe_uploaded_audio") {
            if (!attachment || attachment.category !== "audio") {
              return {
                type: "function_result" as const,
                call_id: call.id,
                name: call.name,
                result: JSON.stringify({ error: "No audio file was attached." }),
              };
            }
            toolUsed = "audio_transcribe";
            toolLabel = "Audio Tools · Transcriber";
            const transcript = await transcribeAudioFile(
              attachment.buffer,
              attachment.mimeType,
              typeof args.instruction === "string" ? args.instruction : undefined,
            );

            artifact = {
              type: "text",
              textTitle: `Transcript: ${attachment.fileName}`,
              textContent: transcript,
            };

            return {
              type: "function_result" as const,
              call_id: call.id,
              name: call.name,
              result: JSON.stringify({ status: "success", transcript }),
            };
          }

          if (call.name === "inspect_uploaded_image") {
            if (!attachment || attachment.category !== "image") {
              return {
                type: "function_result" as const,
                call_id: call.id,
                name: call.name,
                result: JSON.stringify({ error: "No image file was attached." }),
              };
            }
            toolUsed = "image_inspect";
            toolLabel = "Quick Tools · Image Inspector";
            const description = await analyzeImageFile(
              attachment.buffer,
              attachment.mimeType,
              typeof args.prompt === "string" ? args.prompt : "Describe this image and extract any visible text.",
            );

            artifact = {
              type: "text",
              textTitle: `Image Analysis: ${attachment.fileName}`,
              textContent: description,
            };

            return {
              type: "function_result" as const,
              call_id: call.id,
              name: call.name,
              result: JSON.stringify({ status: "success", description }),
            };
          }

          if (call.name === "transform_text_or_data") {
            toolUsed = "text_transform";
            toolLabel = "Quick Tools · Text & Data Formatter";
            const title = typeof args.title === "string" ? args.title : "Formatted Output";
            const outputText = typeof args.outputText === "string" ? args.outputText : "";

            artifact = {
              type: "text",
              textTitle: title,
              textContent: outputText,
            };

            return {
              type: "function_result" as const,
              call_id: call.id,
              name: call.name,
              result: JSON.stringify({ status: "success", title, length: outputText.length }),
            };
          }

          return {
            type: "function_result" as const,
            call_id: call.id,
            name: call.name,
            result: JSON.stringify({ error: `Unknown tool: ${call.name}` }),
          };
        } catch (toolError) {
          return {
            type: "function_result" as const,
            call_id: call.id,
            name: call.name,
            result: JSON.stringify({
              error: toolError instanceof Error ? toolError.message : "Tool execution failed.",
            }),
          };
        }
      }),
    );

    const turn2 = await withRetry(() =>
      ai.interactions.create(
        {
          model: "gemini-helium",
          system_instruction: systemInstruction,
          input: [
            { type: "user_input", content: userContent },
            ...(turn1.steps ?? []),
            ...resultSteps,
          ],
          tools: ASSISTANT_TOOLS,
          generation_config: { thinking_level: "low" },
          store: false,
        },
        SDK_NO_INTERNAL_RETRY,
      ),
    );

    return {
      reply: turn2.output_text?.trim() || "Done! Your result is ready below.",
      toolUsed,
      toolLabel,
      artifact,
    };
  } finally {
    if (uploadedTempName) {
      ai.files.delete({ name: uploadedTempName }).catch(() => {});
    }
  }
}
