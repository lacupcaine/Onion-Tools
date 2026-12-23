import {
  ArrowRight,
  AudioLines,
  Braces,
  Check,
  Copy,
  Download,
  FileAudio,
  FileSearch,
  FileText,
  LayoutGrid,
  MessagesSquare,
  Paperclip,
  Play,
  RotateCcw,
  Send,
  UploadCloud,
  Volume2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type {
  AssistantChatMessage,
  AudioSubTool,
  GeneratedClip,
  QuickSubTool,
  StudioTab,
} from "../types/studio";
import { apiUrl, parseApiJson } from "../utils/api";
import {
  base64ToWavBlobUrl,
  formatBytes,
  triggerMp3Download,
  triggerWavDownload,
} from "../utils/audio";

interface AIAssistantViewProps {
  messages: AssistantChatMessage[];
  onMessagesChange: React.Dispatch<React.SetStateAction<AssistantChatMessage[]>>;
  focusNonce?: number;
  onAudioGenerated: (clip: GeneratedClip) => void;
  onPlayClip: (clip: GeneratedClip) => void;
  onSpeakText: (text: string, title: string) => void;
  onNavigateTool: (tab: StudioTab, audioSub?: AudioSubTool, quickSub?: QuickSubTool) => void;
}

const STARTER_PROMPTS = [
  {
    title: "Turn text into studio speech",
    icon: Volume2,
    prompt:
      "Read this aloud in a warm storyteller voice: Welcome to Onion Tools, where every creative utility is ready right away with zero sign-in.",
  },
  {
    title: "Create a 2-speaker podcast intro",
    icon: MessagesSquare,
    prompt:
      "Create a lively 4-line conversation between Maya and Alex introducing a morning tech briefing.",
  },
  {
    title: "Convert messy text into clean JSON",
    icon: Braces,
    prompt:
      "Convert these items into clean formatted JSON: Kore - Storyteller, Puck - Podcast Host, Fenrir - Documentary.",
  },
  {
    title: "Summarize an uploaded file",
    icon: FileSearch,
    prompt:
      "Analyze my attached file, extract the key highlights, and tell me what matters most.",
  },
];

export function AIAssistantView({
  messages,
  onMessagesChange,
  focusNonce = 0,
  onAudioGenerated,
  onPlayClip,
  onSpeakText,
  onNavigateTool,
}: AIAssistantViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [input, setInput] = useState("");
  const [attachedFile, setAttachedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [exportingMp3Id, setExportingMp3Id] = useState<string | null>(null);

  useEffect(() => {
    if (focusNonce > 0) {
      textareaRef.current?.focus();
    }
  }, [focusNonce]);

  const sendMessage = async (overridePrompt?: string) => {
    const promptText = (overridePrompt ?? input).trim();
    if ((!promptText && !attachedFile) || isSending) return;

    setError(null);
    const fileToSend = attachedFile;
    const nowLabel = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

    const userMsg: AssistantChatMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      text: promptText || `Analyze attached file: ${fileToSend?.name}`,
      attachedFileName: fileToSend?.name,
      attachedFileSize: fileToSend?.size,
      timestamp: nowLabel,
    };

    const historySnapshot = messages.slice(-6).map((m) => ({
      role: m.role,
      text: m.text,
    }));

    onMessagesChange((prev) => [...prev, userMsg]);
    if (!overridePrompt) setInput("");
    setAttachedFile(null);
    setIsSending(true);

    try {
      const formData = new FormData();
      formData.append("message", promptText);
      formData.append("history", JSON.stringify(historySnapshot));
      if (fileToSend) {
        formData.append("file", fileToSend);
      }

      const response = await fetch(apiUrl("/api/assistant/chat"), {
        method: "POST",
        body: formData,
      });

      const payload = await parseApiJson<{
        reply: string;
        toolUsed?: string | null;
        toolLabel?: string | null;
        artifact?: {
          audioBase64?: string;
          mimeType?: string;
          title?: string;
          voiceLabel?: string;
          styleSummary?: string;
          modelUsed?: string;
          document?: AssistantChatMessage["document"];
          textTitle?: string;
          textContent?: string;
        } | null;
      }>(response, "Assistant request failed.");

      let createdClip: GeneratedClip | null = null;
      if (payload.artifact?.audioBase64) {
        const { url } = base64ToWavBlobUrl(
          payload.artifact.audioBase64,
          payload.artifact.mimeType || "audio/wav",
        );
        createdClip = {
          id: `ai-clip-${Date.now()}`,
          title: payload.artifact.title || "Onion Tools Audio",
          textPreview: promptText.slice(0, 90) + (promptText.length > 90 ? "..." : ""),
          voiceLabel: payload.artifact.voiceLabel || "Kore",
          styleSummary: payload.artifact.styleSummary || "AI Assistant Speech",
          modelUsed: payload.artifact.modelUsed || "gemini-3.8-flash-lite-tts",
          createdAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          audioUrl: url,
          fileName: `onion-tools-ai-${Date.now()}.wav`,
        };
        onAudioGenerated(createdClip);
      }

      const assistantMsg: AssistantChatMessage = {
        id: `ai-${Date.now()}`,
        role: "assistant",
        text: payload.reply || "Done! Your result is ready.",
        toolUsed: payload.toolUsed || null,
        toolLabel: payload.toolLabel || null,
        audioClip: createdClip,
        document: payload.artifact?.document || null,
        textTitle: payload.artifact?.textTitle || null,
        textContent: payload.artifact?.textContent || null,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      };

      onMessagesChange((prev) => [...prev, assistantMsg]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not process your request.");
    } finally {
      setIsSending(false);
    }
  };

  const handleCopyText = async (id: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
      {/* Left Sidebar: Two Ways to Work + Tool Launcher */}
      <aside className="lg:col-span-4 glass-panel rounded-[24px] p-6 flex flex-col justify-between gap-6">
        <div className="flex flex-col gap-4">
          <div>
            <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
              AI Tool Assistant
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
              Drop any file and ask in plain language — Onion Tools automatically picks and runs
              the right utility with zero sign-in.
            </p>
          </div>

          <div className="pt-4 border-t border-slate-900/10 dark:border-white/10 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            <p className="font-semibold text-slate-900 dark:text-white mb-1">Supported files</p>
            <p>PDF, DOCX, XLSX, PPTX, MP3, WAV, M4A, WebM, PNG, JPG, WebP, TXT, CSV, JSON.</p>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-900/10 dark:border-white/10 flex flex-col gap-2.5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Or pick a tool directly
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Open any specialized workspace manually.
            </p>
          </div>

          <div className="flex flex-col gap-2 pt-1">
            {(
              [
                {
                  title: "Text to Speech",
                  desc: "Unlimited text, voices, styles & MP3 export",
                  icon: AudioLines,
                  action: () => onNavigateTool("audio", "tts"),
                },
                {
                  title: "Dialogue & Transcribe",
                  desc: "Two-speaker scripts or audio-to-text",
                  icon: FileAudio,
                  action: () => onNavigateTool("audio", "transcribe"),
                },
                {
                  title: "Document Reader",
                  desc: "Summaries, data extraction & Q&A",
                  icon: FileText,
                  action: () => onNavigateTool("documents"),
                },
                {
                  title: "Quick Utilities",
                  desc: "Image convert/OCR, JSON/CSV, text & hashes",
                  icon: LayoutGrid,
                  action: () => onNavigateTool("tools", undefined, "image"),
                },
              ] as const
            ).map((item) => {
              const ToolIcon = item.icon;
              return (
                <button
                  key={item.title}
                  type="button"
                  onClick={item.action}
                  className="w-full text-left px-3.5 py-2.5 rounded-2xl glass-surface hover:bg-white/75 dark:hover:bg-slate-700/60 transition-colors flex items-center justify-between gap-3 group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-9 w-9 rounded-xl bg-blue-700/10 dark:bg-blue-400/15 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
                      <ToolIcon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {item.title}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {item.desc}
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="h-3.5 w-3.5 text-slate-400 group-hover:text-blue-700 dark:group-hover:text-blue-400 shrink-0 transition-colors" />
                </button>
              );
            })}
          </div>
        </div>
      </aside>

      {/* Right Main Stage: Conversational File Router */}
      <section className="lg:col-span-8 glass-panel rounded-[24px] p-5 sm:p-6 flex flex-col gap-4 min-h-[560px]">
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-900/10 dark:border-white/10">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Ask &amp; Drop Workspace
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Automatic tool routing · Audio, documents, images, and text
            </p>
          </div>

          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                onMessagesChange([]);
                setError(null);
              }}
              className="btn-glass"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>New Chat</span>
            </button>
          )}
        </div>

        {/* Message Stream / Drop Zone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            const dropped = e.dataTransfer.files?.[0];
            if (dropped) setAttachedFile(dropped);
          }}
          className={`flex-1 rounded-2xl p-4 transition-colors flex flex-col gap-4 min-h-[300px] max-h-[500px] overflow-y-auto ${
            isDragging
              ? "border-2 border-dashed border-blue-600 bg-blue-600/10 dark:border-blue-400 dark:bg-blue-400/10"
              : "glass-surface"
          }`}
        >
          {messages.length === 0 ? (
            <div className="my-auto flex flex-col gap-5 py-2">
              <div className="text-center max-w-md mx-auto">
                <div className="mx-auto h-11 w-11 rounded-2xl bg-blue-700/10 dark:bg-blue-400/15 text-blue-700 dark:text-blue-400 flex items-center justify-center mb-3">
                  <UploadCloud className="h-5 w-5" />
                </div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Drop a file or start with an example
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Read text aloud, script a dialogue, transcribe audio, inspect files, or format data.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {STARTER_PROMPTS.map((item) => {
                  const PromptIcon = item.icon;
                  return (
                    <button
                      key={item.title}
                      type="button"
                      onClick={() => void sendMessage(item.prompt)}
                      className="text-left p-3.5 rounded-2xl glass-input hover:bg-white/80 dark:hover:bg-slate-800/75 transition-colors flex flex-col gap-1.5"
                    >
                      <div className="flex items-center gap-2">
                        <PromptIcon className="h-4 w-4 text-blue-700 dark:text-blue-400 shrink-0" />
                        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {item.title}
                        </span>
                      </div>
                      <span className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                        {item.prompt}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === "user";
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col gap-1.5 ${isUser ? "items-end" : "items-start"}`}
                >
                  <div className="text-xs text-slate-500 dark:text-slate-400 px-1">
                    {isUser ? "You" : "Onion AI"}
                    {msg.toolLabel ? ` · ${msg.toolLabel}` : ""}
                    {` · ${msg.timestamp}`}
                  </div>

                  <div
                    className={`max-w-[94%] sm:max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                      isUser
                        ? "bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950"
                        : "glass-input text-slate-900 dark:text-slate-100"
                    }`}
                  >
                    {msg.attachedFileName && (
                      <div className="mb-2 pb-2 border-b border-white/25 flex items-center gap-2 text-xs font-mono opacity-90">
                        <FileText className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{msg.attachedFileName}</span>
                        {typeof msg.attachedFileSize === "number" && (
                          <span className="shrink-0">· {formatBytes(msg.attachedFileSize)}</span>
                        )}
                      </div>
                    )}

                    <p className="whitespace-pre-wrap">{msg.text}</p>

                    {/* Audio Artifact */}
                    {msg.audioClip && (
                      <div className="mt-3 pt-3 border-t border-slate-900/10 dark:border-white/10 flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs text-slate-600 dark:text-slate-300">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {msg.audioClip.title}
                          </span>{" "}
                          · {msg.audioClip.voiceLabel}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onPlayClip(msg.audioClip!)}
                            className="btn-primary"
                          >
                            <Play className="h-3.5 w-3.5" />
                            <span>Play</span>
                          </button>
                          <button
                            type="button"
                            disabled={exportingMp3Id === msg.id}
                            onClick={async () => {
                              setExportingMp3Id(msg.id);
                              try {
                                await triggerMp3Download(
                                  msg.audioClip!.audioUrl,
                                  msg.audioClip!.fileName,
                                );
                              } finally {
                                setExportingMp3Id(null);
                              }
                            }}
                            className="btn-glass"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>{exportingMp3Id === msg.id ? "Encoding..." : "Export MP3"}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              triggerWavDownload(msg.audioClip!.audioUrl, msg.audioClip!.fileName)
                            }
                            className="btn-glass"
                          >
                            <span>WAV</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Document Artifact */}
                    {msg.document && (
                      <div className="mt-3 pt-3 border-t border-slate-900/10 dark:border-white/10 flex flex-col gap-2.5">
                        <div>
                          <p className="text-xs font-semibold text-slate-900 dark:text-white">
                            {msg.document.documentTitle} · {msg.document.documentType}
                          </p>
                          <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                            {msg.document.executiveSummary}
                          </p>
                        </div>

                        {msg.document.keyPoints.length > 0 && (
                          <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300 list-disc pl-4">
                            {msg.document.keyPoints.slice(0, 5).map((pt, idx) => (
                              <li key={idx}>{pt}</li>
                            ))}
                          </ul>
                        )}

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              onSpeakText(
                                msg.document!.readAloudScript,
                                msg.document!.documentTitle,
                              )
                            }
                            className="btn-primary"
                          >
                            <Volume2 className="h-3.5 w-3.5" />
                            <span>Read Summary Aloud</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onNavigateTool("documents")}
                            className="btn-glass"
                          >
                            <span>Open Document Tools</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Text / Transcript / Formatted Data Artifact */}
                    {msg.textContent && (
                      <div className="mt-3 pt-3 border-t border-slate-900/10 dark:border-white/10 flex flex-col gap-2">
                        {msg.textTitle && (
                          <p className="text-xs font-semibold text-slate-900 dark:text-white">
                            {msg.textTitle}
                          </p>
                        )}
                        <pre className="rounded-xl glass-surface p-3 text-xs font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words max-h-60 overflow-y-auto">
                          {msg.textContent}
                        </pre>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleCopyText(msg.id, msg.textContent!)}
                            className="btn-glass"
                          >
                            {copiedId === msg.id ? (
                              <Check className="h-3.5 w-3.5" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                            <span>{copiedId === msg.id ? "Copied" : "Copy"}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onSpeakText(msg.textContent!, msg.textTitle || "AI Output")
                            }
                            className="btn-glass"
                          >
                            <Volume2 className="h-3.5 w-3.5" />
                            <span>Read Aloud</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}

          {isSending && (
            <div className="text-xs font-mono text-slate-500 dark:text-slate-400 px-1 py-1">
              Choosing the right tool and processing your request...
            </div>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl bg-red-600/10 border border-red-600/25 px-4 py-2.5 text-xs text-red-700 dark:text-red-300"
          >
            {error}
          </div>
        )}

        {/* Unified Composer Dock (Clean aligned buttons) */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage();
          }}
          className="rounded-2xl glass-input p-3 flex flex-col gap-2.5"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.docx,.xlsx,.pptx,.mp3,.wav,.webm,.ogg,.m4a,.png,.jpg,.jpeg,.webp,.txt,.csv,.json,.md"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) setAttachedFile(f);
              e.target.value = "";
            }}
            className="hidden"
          />

          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void sendMessage();
              }
            }}
            rows={2}
            placeholder="Describe what you want done, or drop a file above..."
            className="w-full bg-transparent px-1.5 py-1 text-base sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none resize-none"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-900/10 dark:border-white/10">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="btn-glass"
              >
                <Paperclip className="h-3.5 w-3.5" />
                <span>Attach File</span>
              </button>

              {attachedFile && (
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg glass-surface text-xs max-w-[220px] sm:max-w-xs">
                  <FileText className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400 shrink-0" />
                  <span className="truncate font-medium text-slate-800 dark:text-slate-100">
                    {attachedFile.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAttachedFile(null)}
                    aria-label="Remove attached file"
                    className="p-0.5 text-slate-500 hover:text-slate-900 dark:hover:text-white shrink-0"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={isSending || (!input.trim() && !attachedFile)}
              className="btn-primary ml-auto"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{isSending ? "Running..." : "Send"}</span>
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
