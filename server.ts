import "dotenv/config";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import fs from "fs";
import multer from "multer";
import path from "path";
import { fileURLToPath } from "url";
import {
  analyzeDocumentFile,
  analyzeImageFile,
  askDocumentQuestion,
  formatGeminiError,
  generateDialogueSpeech,
  generateSingleSpeech,
  runAssistantAgent,
  transcribeAudioFile,
} from "./server/gemini.ts";
import type { AssistantAttachment, AssistantHistoryMessage } from "./server/gemini.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_DOCUMENT_MIME_TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

const ALLOWED_AUDIO_MIME_TYPES: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".webm": "audio/webm",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".flac": "audio/flac",
};

const ALLOWED_IMAGE_MIME_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

const ALLOWED_TEXT_EXTENSIONS = new Set([".txt", ".csv", ".json", ".md", ".log", ".xml", ".yaml", ".yml"]);
const ALLOWED_DOC_MIME_SET = new Set(Object.values(ALLOWED_DOCUMENT_MIME_TYPES));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 25 * 1024 * 1024, // 25MB limit
  },
});

function resolveDocumentMimeType(file: Express.Multer.File): string | null {
  const ext = path.extname(file.originalname || "").toLowerCase();
  if (ALLOWED_DOCUMENT_MIME_TYPES[ext]) {
    return ALLOWED_DOCUMENT_MIME_TYPES[ext];
  }
  if (file.mimetype && ALLOWED_DOC_MIME_SET.has(file.mimetype)) {
    return file.mimetype;
  }
  return null;
}

function classifyAssistantAttachment(file: Express.Multer.File): AssistantAttachment | null {
  const ext = path.extname(file.originalname || "").toLowerCase();

  const docMime = resolveDocumentMimeType(file);
  if (docMime) {
    return { buffer: file.buffer, mimeType: docMime, fileName: file.originalname, category: "document" };
  }

  if (ALLOWED_AUDIO_MIME_TYPES[ext] || file.mimetype.startsWith("audio/")) {
    return {
      buffer: file.buffer,
      mimeType: ALLOWED_AUDIO_MIME_TYPES[ext] || file.mimetype || "audio/mpeg",
      fileName: file.originalname,
      category: "audio",
    };
  }

  if (ALLOWED_IMAGE_MIME_TYPES[ext] || file.mimetype.startsWith("image/")) {
    return {
      buffer: file.buffer,
      mimeType: ALLOWED_IMAGE_MIME_TYPES[ext] || file.mimetype || "image/png",
      fileName: file.originalname,
      category: "image",
    };
  }

  if (ALLOWED_TEXT_EXTENSIONS.has(ext) || file.mimetype.startsWith("text/") || file.mimetype === "application/json") {
    return {
      buffer: file.buffer,
      mimeType: file.mimetype || "text/plain",
      fileName: file.originalname,
      category: "text",
    };
  }

  return null;
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: "10mb" }));

  // Allow cross-origin requests from GitHub Pages or configured CORS_ORIGIN when
  // the frontend is hosted statically and points VITE_API_BASE_URL at this server.
  const configuredOrigin = (process.env.CORS_ORIGIN || "").trim().replace(/\/+$/, "");
  app.use("/api", (req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    const isGitHubPagesOrigin =
      typeof origin === "string" && /^https:\/\/[a-z0-9-]+\.github\.io$/i.test(origin);
    const isLocalOrigin =
      typeof origin === "string" && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
    const isConfiguredOrigin =
      Boolean(configuredOrigin) && typeof origin === "string" && origin === configuredOrigin;

    if (origin && (isConfiguredOrigin || isGitHubPagesOrigin || isLocalOrigin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization");
    }

    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
  });

  // Health check
  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // Single-speaker TTS (unlimited text with automatic chunk stitching)
  app.post("/api/tts/speak", async (req: Request, res: Response) => {
    try {
      const { text, voice, language, style, tone, pace, customDirection, voiceDesign, expressiveMode } =
        req.body ?? {};

      if (typeof text !== "string" || !text.trim()) {
        res.status(400).json({ error: "Please provide text to convert to speech." });
        return;
      }

      const result = await generateSingleSpeech({
        text: text.trim(),
        voice: typeof voice === "string" && voice ? voice : "Kore",
        language: typeof language === "string" && language ? language : "en-US",
        style: typeof style === "string" ? style : undefined,
        tone: typeof tone === "string" ? tone : undefined,
        pace: typeof pace === "string" ? pace : undefined,
        customDirection: typeof customDirection === "string" ? customDirection : undefined,
        voiceDesign: typeof voiceDesign === "string" ? voiceDesign : undefined,
        expressiveMode: Boolean(expressiveMode),
      });

      res.json(result);
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Two-speaker Dialogue / Screenplay TTS
  app.post("/api/tts/dialogue", async (req: Request, res: Response) => {
    try {
      const { lines, speakers } = req.body ?? {};

      if (!Array.isArray(lines) || lines.length === 0) {
        res.status(400).json({ error: "Please add at least one dialogue line." });
        return;
      }

      if (!Array.isArray(speakers) || speakers.length < 2) {
        res.status(400).json({ error: "Dialogue mode requires at least two configured speakers." });
        return;
      }

      const validLines = lines.filter(
        (item: unknown): item is { speaker: string; text: string; style?: string } =>
          typeof item === "object" &&
          item !== null &&
          typeof (item as { speaker?: unknown }).speaker === "string" &&
          typeof (item as { text?: unknown }).text === "string" &&
          (item as { text: string }).text.trim().length > 0,
      );

      if (validLines.length === 0) {
        res.status(400).json({ error: "Please enter spoken text for at least one dialogue line." });
        return;
      }

      const result = await generateDialogueSpeech({
        lines: validLines.map((l) => ({
          speaker: l.speaker.trim(),
          text: l.text.trim(),
          style: typeof l.style === "string" ? l.style : undefined,
        })),
        speakers: speakers.slice(0, 2).map((s: { speaker?: string; voice?: string }, idx: number) => ({
          speaker: typeof s?.speaker === "string" && s.speaker.trim() ? s.speaker.trim() : `Speaker ${idx + 1}`,
          voice: typeof s?.voice === "string" && s.voice ? s.voice : idx === 0 ? "Puck" : "Kore",
        })),
      });

      res.json(result);
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Audio Transcription (gemini-3.5-transcribe)
  app.post("/api/audio/transcribe", upload.single("file"), async (req: Request, res: Response) => {
    try {
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: "Please upload an audio file (.mp3, .wav, .webm, .m4a)." });
        return;
      }

      const ext = path.extname(file.originalname || "").toLowerCase();
      const mimeType = ALLOWED_AUDIO_MIME_TYPES[ext] || (file.mimetype.startsWith("audio/") ? file.mimetype : null);
      if (!mimeType) {
        res.status(400).json({ error: "Unsupported audio file format." });
        return;
      }

      const instruction = typeof req.body?.instruction === "string" && req.body.instruction.trim()
        ? req.body.instruction.trim()
        : undefined;

      const transcript = await transcribeAudioFile(file.buffer, mimeType, instruction);
      res.json({
        fileName: file.originalname,
        transcript,
      });
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Image Inspection & OCR (gemini-helium)
  app.post("/api/tools/analyze-image", upload.single("file"), async (req: Request, res: Response) => {
    try {
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: "Please upload an image file." });
        return;
      }

      const ext = path.extname(file.originalname || "").toLowerCase();
      const mimeType = ALLOWED_IMAGE_MIME_TYPES[ext] || (file.mimetype.startsWith("image/") ? file.mimetype : null);
      if (!mimeType) {
        res.status(400).json({ error: "Unsupported image format." });
        return;
      }

      const prompt = typeof req.body?.prompt === "string" && req.body.prompt.trim()
        ? req.body.prompt.trim()
        : undefined;

      const analysis = await analyzeImageFile(file.buffer, mimeType, prompt);
      res.json({ analysis });
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Document analysis (gemini-helium)
  app.post("/api/documents/analyze", upload.single("file"), async (req: Request, res: Response) => {
    try {
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: "Please upload a PDF, DOCX, XLSX, or PPTX file." });
        return;
      }

      const mimeType = resolveDocumentMimeType(file);
      if (!mimeType) {
        res.status(400).json({
          error: "Unsupported file format. Please upload a .pdf, .docx, .xlsx, or .pptx document.",
        });
        return;
      }

      const analysis = await analyzeDocumentFile(file.buffer, mimeType, file.originalname);
      res.json({
        fileName: file.originalname,
        fileSize: file.size,
        mimeType,
        analysis,
      });
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Document Q&A (gemini-helium)
  app.post("/api/documents/ask", upload.single("file"), async (req: Request, res: Response) => {
    try {
      const file = req.file;
      const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";

      if (!file) {
        res.status(400).json({ error: "Please upload a document before asking a question." });
        return;
      }

      if (!question) {
        res.status(400).json({ error: "Please enter a question about the document." });
        return;
      }

      const mimeType = resolveDocumentMimeType(file);
      if (!mimeType) {
        res.status(400).json({
          error: "Unsupported file format. Please upload a .pdf, .docx, .xlsx, or .pptx document.",
        });
        return;
      }

      const answer = await askDocumentQuestion(file.buffer, mimeType, file.originalname, question);
      res.json({ answer });
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // AI Assistant Auto-Tool Router (gemini-helium function calling)
  app.post("/api/assistant/chat", upload.single("file"), async (req: Request, res: Response) => {
    try {
      const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
      let history: AssistantHistoryMessage[] = [];
      if (typeof req.body?.history === "string" && req.body.history.trim()) {
        try {
          const parsed = JSON.parse(req.body.history);
          if (Array.isArray(parsed)) {
            history = parsed.filter(
              (item): item is AssistantHistoryMessage =>
                typeof item === "object" &&
                item !== null &&
                (item.role === "user" || item.role === "assistant") &&
                typeof item.text === "string",
            );
          }
        } catch {
          // ignore invalid history JSON
        }
      }

      const file = req.file;
      let attachment: AssistantAttachment | null = null;
      if (file) {
        attachment = classifyAssistantAttachment(file);
        if (!attachment) {
          res.status(400).json({
            error: "Unsupported file type. Supported: PDF, DOCX, XLSX, PPTX, MP3, WAV, WebM, PNG, JPG, WebP, TXT, CSV, JSON.",
          });
          return;
        }
      }

      if (!message && !attachment) {
        res.status(400).json({ error: "Please enter a request or attach a file." });
        return;
      }

      const response = await runAssistantAgent({
        message,
        history,
        attachment,
      });

      res.json(response);
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Multer error handler
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        res.status(413).json({ error: "File size exceeds the 25MB limit." });
        return;
      }
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  });

  // Vite dev middleware or static dist serving
  const isProd = process.env.NODE_ENV === "production";
  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req: Request, res: Response) => {
      const indexPath = path.join(distDir, "index.html");
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send("Build artifacts not found.");
      }
    });
  }

  app.listen(port, "0.0.0.0", () => {
    console.log(`Onion Tools server running on http://0.0.0.0:${port}`);
  });
}

startServer();
