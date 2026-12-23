import {
  ArrowUpAZ,
  Braces,
  CaseSensitive,
  Check,
  Code2,
  Copy,
  Download,
  Eraser,
  Eye,
  FileSpreadsheet,
  Fingerprint,
  Image as ImageIcon,
  Link2,
  ListFilter,
  Lock,
  Minimize2,
  ShieldCheck,
  Sparkles,
  Type,
  Unlock,
  Volume2,
} from "lucide-react";
import { useRef, useState } from "react";
import type { QuickSubTool } from "../types/studio";
import { apiUrl, parseApiJson } from "../utils/api";
import { formatBytes } from "../utils/audio";

interface QuickToolsViewProps {
  subTool: QuickSubTool;
  onSubToolChange: (sub: QuickSubTool) => void;
  onReadAloud: (text: string, title: string) => void;
}

export function QuickToolsView({ subTool, onSubToolChange, onReadAloud }: QuickToolsViewProps) {
  return (
    <div className="flex flex-col gap-5">
      {/* Compact Quick Tool Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-2xl glass-panel overflow-x-auto max-w-full">
          {(
            [
              { id: "image", label: "Image Studio", icon: ImageIcon },
              { id: "data", label: "JSON & CSV", icon: Braces },
              { id: "text", label: "Text & Case", icon: Type },
              { id: "crypto", label: "Hash & Base64", icon: ShieldCheck },
            ] as const
          ).map((item) => {
            const active = subTool === item.id;
            const SubIcon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSubToolChange(item.id)}
                className={`inline-flex items-center gap-2 px-4 min-h-[40px] py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm"
                    : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                <SubIcon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <p className="text-xs text-slate-600 dark:text-slate-300 hidden sm:block">
          Instant everyday utilities · Runs directly with zero sign-in
        </p>
      </div>

      {subTool === "image" && <ImageStudioPanel />}
      {subTool === "data" && <JsonCsvPanel />}
      {subTool === "text" && <TextLabPanel onReadAloud={onReadAloud} />}
      {subTool === "crypto" && <HashBase64Panel />}
    </div>
  );
}

function ImageStudioPanel() {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [origDims, setOrigDims] = useState<{ w: number; h: number } | null>(null);
  const [targetWidth, setTargetWidth] = useState<number>(1200);
  const [targetHeight, setTargetHeight] = useState<number>(800);
  const [lockAspect, setLockAspect] = useState<boolean>(true);
  const [format, setFormat] = useState<"image/webp" | "image/png" | "image/jpeg">("image/webp");
  const [quality, setQuality] = useState<number>(0.88);
  const [aiNote, setAiNote] = useState<string>("");
  const [isInspecting, setIsInspecting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const handleSelectImage = (selected: File) => {
    setFile(selected);
    setAiNote("");
    setError(null);
    const url = URL.createObjectURL(selected);
    setPreviewUrl(url);
    const img = new window.Image();
    img.onload = () => {
      setOrigDims({ w: img.naturalWidth, h: img.naturalHeight });
      setTargetWidth(img.naturalWidth);
      setTargetHeight(img.naturalHeight);
    };
    img.src = url;
  };

  const handleWidthChange = (nextW: number) => {
    const cleanW = Math.max(16, Math.min(8000, nextW || 16));
    setTargetWidth(cleanW);
    if (lockAspect && origDims && origDims.w > 0) {
      setTargetHeight(Math.max(16, Math.round((cleanW / origDims.w) * origDims.h)));
    }
  };

  const handleHeightChange = (nextH: number) => {
    const cleanH = Math.max(16, Math.min(8000, nextH || 16));
    setTargetHeight(cleanH);
    if (lockAspect && origDims && origDims.h > 0) {
      setTargetWidth(Math.max(16, Math.round((cleanH / origDims.h) * origDims.w)));
    }
  };

  const handleConvertDownload = () => {
    if (!previewUrl) return;
    const img = new window.Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
      canvas.toBlob(
        (blob) => {
          if (!blob) return;
          const outUrl = URL.createObjectURL(blob);
          const ext = format === "image/png" ? "png" : format === "image/jpeg" ? "jpg" : "webp";
          const base = (file?.name || "image").replace(/\.[^.]+$/, "");
          const a = document.createElement("a");
          a.href = outUrl;
          a.download = `${base}-${targetWidth}x${targetHeight}.${ext}`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(() => URL.revokeObjectURL(outUrl), 1500);
        },
        format,
        quality,
      );
    };
    img.src = previewUrl;
  };

  const handleInspectWithAI = async () => {
    if (!file) return;
    setIsInspecting(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("prompt", "Describe this image clearly and extract any visible text (OCR).");
      const res = await fetch(apiUrl("/api/tools/analyze-image"), { method: "POST", body: formData });
      const data = await parseApiJson<{ analysis?: string }>(res, "Image inspection failed.");
      setAiNote(data.analysis || "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not inspect image.");
    } finally {
      setIsInspecting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
      <div className="lg:col-span-6 glass-panel rounded-[24px] p-6 flex flex-col gap-5">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Image Converter &amp; Resizer
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-0.5">
            Resize, compress, and convert images between PNG, JPEG, and WebP locally.
          </p>
        </div>

        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleSelectImage(f);
          }}
          className="hidden"
        />

        {!previewUrl ? (
          <div className="flex-1 rounded-2xl border-2 border-dashed border-slate-900/15 dark:border-white/15 glass-surface p-8 flex flex-col items-center justify-center text-center">
            <div className="h-11 w-11 rounded-xl bg-blue-700/10 dark:bg-blue-400/15 text-blue-700 dark:text-blue-400 flex items-center justify-center mb-3">
              <ImageIcon className="h-5 w-5" />
            </div>
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Choose an image to resize or convert
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono">
              PNG · JPG · WebP
            </p>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="btn-primary mt-4"
            >
              <ImageIcon className="h-3.5 w-3.5" />
              <span>Select Image</span>
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="rounded-2xl glass-input p-3 flex items-center justify-center max-h-[300px] overflow-hidden">
              <img
                src={previewUrl}
                alt={file?.name || "Uploaded preview"}
                referrerPolicy="no-referrer"
                className="max-h-[260px] w-auto object-contain rounded-xl"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300 font-mono">
              <span>
                {file?.name} · {file ? formatBytes(file.size) : ""}
                {origDims ? ` · ${origDims.w}×${origDims.h}` : ""}
              </span>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="btn-glass"
              >
                <span>Replace Image</span>
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="lg:col-span-6 glass-panel rounded-[24px] p-6 flex flex-col gap-5">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Export &amp; Vision OCR
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="img-width" className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Width (px)
            </label>
            <input
              id="img-width"
              type="number"
              value={targetWidth}
              onChange={(e) => handleWidthChange(Number(e.target.value))}
              className="rounded-xl glass-input px-3 py-2.5 sm:py-2 text-base sm:text-xs font-mono text-slate-900 dark:text-slate-100"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="img-height" className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Height (px)
            </label>
            <input
              id="img-height"
              type="number"
              value={targetHeight}
              onChange={(e) => handleHeightChange(Number(e.target.value))}
              className="rounded-xl glass-input px-3 py-2.5 sm:py-2 text-base sm:text-xs font-mono text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={lockAspect}
            onChange={(e) => setLockAspect(e.target.checked)}
            className="accent-blue-700"
          />
          <span>Lock aspect ratio</span>
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="img-format" className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Output Format
            </label>
            <select
              id="img-format"
              value={format}
              onChange={(e) => setFormat(e.target.value as typeof format)}
              className="rounded-xl glass-input px-3 py-2.5 sm:py-2 text-base sm:text-xs font-medium text-slate-900 dark:text-slate-100"
            >
              <option value="image/webp" className="bg-white dark:bg-slate-900">WebP (Smallest)</option>
              <option value="image/png" className="bg-white dark:bg-slate-900">PNG (Lossless)</option>
              <option value="image/jpeg" className="bg-white dark:bg-slate-900">JPEG (Universal)</option>
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="img-quality" className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Quality ({Math.round(quality * 100)}%)
            </label>
            <input
              id="img-quality"
              type="range"
              min={0.2}
              max={1}
              step={0.05}
              value={quality}
              onChange={(e) => setQuality(Number(e.target.value))}
              className="mt-2 accent-blue-700"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-900/10 dark:border-white/10">
          <button
            type="button"
            disabled={!previewUrl}
            onClick={handleConvertDownload}
            className="btn-primary"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Convert &amp; Download</span>
          </button>

          <button
            type="button"
            disabled={!file || isInspecting}
            onClick={() => void handleInspectWithAI()}
            className="btn-glass"
          >
            <Eye className="h-3.5 w-3.5" />
            <span>{isInspecting ? "Scanning..." : "Describe & Extract Text (OCR)"}</span>
          </button>
        </div>

        {error && (
          <p role="alert" className="text-xs text-red-700 dark:text-red-300">
            {error}
          </p>
        )}

        {aiNote && (
          <div className="rounded-2xl glass-input p-4 text-xs leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
            {aiNote}
          </div>
        )}
      </div>
    </div>
  );
}

function JsonCsvPanel() {
  const [input, setInput] = useState('[\n  {"name": "Kore", "style": "Storyteller", "sampleRate": 24000},\n  {"name": "Puck", "style": "Podcast Host", "sampleRate": 24000}\n]');
  const [output, setOutput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const prettifyJson = () => {
    setError(null);
    try {
      const parsed = JSON.parse(input);
      setOutput(JSON.stringify(parsed, null, 2));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Invalid JSON.");
    }
  };

  const minifyJson = () => {
    setError(null);
    try {
      const parsed = JSON.parse(input);
      setOutput(JSON.stringify(parsed));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Invalid JSON.");
    }
  };

  const jsonToCsv = () => {
    setError(null);
    try {
      const parsed = JSON.parse(input);
      if (!Array.isArray(parsed) || parsed.length === 0 || typeof parsed[0] !== "object") {
        throw new Error("Provide a non-empty JSON array of objects to convert to CSV.");
      }
      const headers = Array.from(
        new Set(parsed.flatMap((row) => (row && typeof row === "object" ? Object.keys(row) : []))),
      );
      const escape = (val: unknown) => {
        const str = val === null || val === undefined ? "" : String(val);
        return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
      };
      const lines = [
        headers.map(escape).join(","),
        ...parsed.map((row) => headers.map((h) => escape((row as Record<string, unknown>)[h])).join(",")),
      ];
      setOutput(lines.join("\n"));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not convert JSON to CSV.");
    }
  };

  const csvToJson = () => {
    setError(null);
    try {
      const rows = input
        .trim()
        .split(/\r?\n/)
        .map((line) => line.split(",").map((cell) => cell.trim().replace(/^"|"$/g, "")));
      if (rows.length < 2) {
        throw new Error("Provide a CSV header row and at least one data row.");
      }
      const headers = rows[0];
      const objects = rows.slice(1).map((cols) => {
        const obj: Record<string, string> = {};
        headers.forEach((h, i) => {
          obj[h] = cols[i] ?? "";
        });
        return obj;
      });
      setOutput(JSON.stringify(objects, null, 2));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not convert CSV to JSON.");
    }
  };

  const copyOutput = async () => {
    if (!output) return;
    await navigator.clipboard.writeText(output);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="glass-panel rounded-[24px] p-6 flex flex-col gap-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            JSON &amp; CSV Formatter
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-0.5">
            Validate, format, minify, and convert between JSON and CSV instantly.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={prettifyJson} className="btn-glass">
            <Sparkles className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
            <span>Prettify JSON</span>
          </button>
          <button type="button" onClick={minifyJson} className="btn-glass">
            <Minimize2 className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
            <span>Minify JSON</span>
          </button>
          <button type="button" onClick={jsonToCsv} className="btn-glass">
            <FileSpreadsheet className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
            <span>JSON to CSV</span>
          </button>
          <button type="button" onClick={csvToJson} className="btn-glass">
            <Code2 className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
            <span>CSV to JSON</span>
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl bg-red-600/10 border border-red-600/25 px-4 py-2.5 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          rows={11}
          placeholder="Paste JSON or CSV here..."
          className="w-full rounded-2xl glass-input px-4 py-3.5 text-base sm:text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/40"
        />

        <div className="flex flex-col gap-2">
          <textarea
            value={output}
            readOnly
            rows={11}
            placeholder="Formatted output appears here..."
            className="w-full rounded-2xl glass-input px-4 py-3.5 text-base sm:text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none"
          />
          {output && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => void copyOutput()}
                className="btn-glass"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? "Copied" : "Copy Output"}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function TextLabPanel({ onReadAloud }: { onReadAloud: (text: string, title: string) => void }) {
  const [text, setText] = useState("Onion Tools works directly in your browser without requiring any account or sign-in.");
  const [copied, setCopied] = useState(false);

  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const lines = text ? text.split(/\r?\n/).length : 0;

  const transform = (mode: "upper" | "lower" | "title" | "dedupe" | "sort" | "trim") => {
    if (mode === "upper") setText(text.toUpperCase());
    else if (mode === "lower") setText(text.toLowerCase());
    else if (mode === "title") {
      setText(text.replace(/\b\w+/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()));
    } else if (mode === "dedupe") {
      const seen = new Set<string>();
      setText(
        text
          .split(/\r?\n/)
          .filter((line) => {
            if (seen.has(line)) return false;
            seen.add(line);
            return true;
          })
          .join("\n"),
      );
    } else if (mode === "sort") {
      setText(text.split(/\r?\n/).sort((a, b) => a.localeCompare(b)).join("\n"));
    } else if (mode === "trim") {
      setText(
        text
          .split(/\r?\n/)
          .map((l) => l.trim().replace(/\s+/g, " "))
          .filter(Boolean)
          .join("\n"),
      );
    }
  };

  return (
    <div className="glass-panel rounded-[24px] p-6 flex flex-col gap-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Text &amp; Case Lab
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-0.5">
            Clean whitespace, deduplicate or sort lines, convert case, and inspect word counts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ["title", "Title Case", CaseSensitive],
              ["upper", "UPPERCASE", Type],
              ["lower", "lowercase", Type],
              ["trim", "Clean Spaces", Eraser],
              ["dedupe", "Deduplicate Lines", ListFilter],
              ["sort", "Sort A-Z", ArrowUpAZ],
            ] as const
          ).map(([id, label, BtnIcon]) => (
            <button
              key={id}
              type="button"
              onClick={() => transform(id)}
              className="btn-glass"
            >
              <BtnIcon className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={9}
        placeholder="Paste text here..."
        className="w-full rounded-2xl glass-input px-4 py-3.5 text-base sm:text-sm leading-relaxed text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/40"
      />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-900/10 dark:border-white/10">
        <div className="text-xs font-mono text-slate-600 dark:text-slate-300">
          {text.length.toLocaleString()} chars · {words.toLocaleString()} words · {lines.toLocaleString()} lines
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard.writeText(text);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
            className="btn-glass"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? "Copied" : "Copy"}</span>
          </button>

          <button
            type="button"
            disabled={!text.trim()}
            onClick={() => onReadAloud(text, "Text Lab Reading")}
            className="btn-primary"
          >
            <Volume2 className="h-3.5 w-3.5" />
            <span>Read Aloud</span>
          </button>
        </div>
      </div>
    </div>
  );
}

function HashBase64Panel() {
  const [input, setInput] = useState("Onion Tools");
  const [output, setOutput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const encodeBase64 = () => {
    setError(null);
    const bytes = new TextEncoder().encode(input);
    let binary = "";
    bytes.forEach((b) => {
      binary += String.fromCharCode(b);
    });
    setOutput(btoa(binary));
  };

  const decodeBase64 = () => {
    setError(null);
    try {
      const binary = atob(input.trim());
      const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
      setOutput(new TextDecoder().decode(bytes));
    } catch {
      setError("Input is not valid Base64.");
    }
  };

  const computeSha = async (alg: "SHA-256" | "SHA-512") => {
    setError(null);
    const bytes = new TextEncoder().encode(input);
    const digest = await window.crypto.subtle.digest(alg, bytes);
    const hex = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    setOutput(hex);
  };

  return (
    <div className="glass-panel rounded-[24px] p-6 flex flex-col gap-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Hash &amp; Base64 Encoder
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-0.5">
            Encode/decode Base64 or URL strings and compute cryptographic SHA digests in-browser.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={encodeBase64} className="btn-glass">
            <Lock className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
            <span>Base64 Encode</span>
          </button>
          <button type="button" onClick={decodeBase64} className="btn-glass">
            <Unlock className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
            <span>Base64 Decode</span>
          </button>
          <button type="button" onClick={() => setOutput(encodeURIComponent(input))} className="btn-glass">
            <Link2 className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
            <span>URL Encode</span>
          </button>
          <button type="button" onClick={() => void computeSha("SHA-256")} className="btn-glass">
            <Fingerprint className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
            <span>SHA-256</span>
          </button>
          <button type="button" onClick={() => void computeSha("SHA-512")} className="btn-glass">
            <Fingerprint className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
            <span>SHA-512</span>
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-xs text-red-700 dark:text-red-300">
          {error}
        </p>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          rows={6}
          placeholder="Enter text or Base64 string..."
          className="w-full rounded-2xl glass-input px-4 py-3 text-base sm:text-xs font-mono text-slate-900 dark:text-slate-100"
        />
        <div className="flex flex-col gap-2">
          <textarea
            value={output}
            readOnly
            rows={6}
            placeholder="Result appears here..."
            className="w-full rounded-2xl glass-input px-4 py-3 text-base sm:text-xs font-mono text-slate-900 dark:text-slate-100"
          />
          {output && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(output);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
                className="btn-glass"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? "Copied" : "Copy Result"}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
