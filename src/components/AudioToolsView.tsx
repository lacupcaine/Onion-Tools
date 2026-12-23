import {
  Archive,
  ArrowRight,
  Check,
  Copy,
  FileAudio,
  MessagesSquare,
  Upload,
  Volume2,
} from "lucide-react";
import { useRef, useState } from "react";
import type {
  AudioSubTool,
  DialogueLine,
  DialogueSpeakerConfig,
  GeneratedClip,
  SlideChapterClip,
  VoiceId,
} from "../types/studio";
import { apiUrl, parseApiJson } from "../utils/api";
import { formatBytes, triggerZipAudioDownload } from "../utils/audio";
import type { ParsedChapterSegment } from "../utils/chapters";
import { DialogueStudioView } from "./DialogueStudioView";
import { SpeechStudioView } from "./SpeechStudioView";

interface AudioToolsViewProps {
  subTool: AudioSubTool;
  onSubToolChange: (sub: AudioSubTool) => void;
  // TTS props
  text: string;
  onTextChange: (value: string) => void;
  voice: VoiceId;
  onVoiceChange: (voice: VoiceId) => void;
  styleId: string;
  onStyleIdChange: (id: string) => void;
  toneId: string;
  onToneIdChange: (id: string) => void;
  paceId: string;
  onPaceIdChange: (id: string) => void;
  language: string;
  onLanguageChange: (code: string) => void;
  customDirection: string;
  onCustomDirectionChange: (val: string) => void;
  voiceDesign: string;
  onVoiceDesignChange: (val: string) => void;
  expressiveMode: boolean;
  onExpressiveModeChange: (val: boolean) => void;
  onGenerateSpeech: () => void;
  onPreviewVoice: (voiceId: VoiceId) => void;
  previewingVoice: VoiceId | null;
  isGenerating: boolean;
  clips: GeneratedClip[];
  onPlayClip: (clip: GeneratedClip) => void;
  onDeleteClip: (id: string) => void;
  // Multi-slide / Chapter props
  slideChapters: SlideChapterClip[];
  batchProgress: { current: number; total: number } | null;
  onGenerateSlideChapters: (segments: ParsedChapterSegment[], includeHeadings: boolean) => void;
  // Dialogue props
  dialogueSpeakers: [DialogueSpeakerConfig, DialogueSpeakerConfig];
  onDialogueSpeakersChange: (speakers: [DialogueSpeakerConfig, DialogueSpeakerConfig]) => void;
  dialogueLines: DialogueLine[];
  onDialogueLinesChange: (lines: DialogueLine[]) => void;
  onGenerateDialogue: () => void;
  // Cross-tool action
  onSpeakText: (text: string, title: string) => void;
}

export function AudioToolsView({
  subTool,
  onSubToolChange,
  text,
  onTextChange,
  voice,
  onVoiceChange,
  styleId,
  onStyleIdChange,
  toneId,
  onToneIdChange,
  paceId,
  onPaceIdChange,
  language,
  onLanguageChange,
  customDirection,
  onCustomDirectionChange,
  voiceDesign,
  onVoiceDesignChange,
  expressiveMode,
  onExpressiveModeChange,
  onGenerateSpeech,
  onPreviewVoice,
  previewingVoice,
  isGenerating,
  clips,
  onPlayClip,
  onDeleteClip,
  slideChapters,
  batchProgress,
  onGenerateSlideChapters,
  dialogueSpeakers,
  onDialogueSpeakersChange,
  dialogueLines,
  onDialogueLinesChange,
  onGenerateDialogue,
  onSpeakText,
}: AudioToolsViewProps) {
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [transcribeError, setTranscribeError] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<string>("");
  const [copiedTranscript, setCopiedTranscript] = useState(false);
  const [zipProgress, setZipProgress] = useState<{
    format: "mp3" | "wav";
    current: number;
    total: number;
  } | null>(null);
  const [zipDone, setZipDone] = useState<boolean>(false);

  const handleDownloadChaptersZip = async (format: "mp3" | "wav") => {
    if (slideChapters.length === 0 || zipProgress) return;
    setZipDone(false);
    setZipProgress({ format, current: 0, total: slideChapters.length });
    try {
      await triggerZipAudioDownload(
        slideChapters.map((item) => ({
          audioUrl: item.clip.audioUrl,
          fileSlug: item.fileSlug,
        })),
        format,
        `onion-tools-chapters-${format}.zip`,
        (current, total) => setZipProgress({ format, current, total }),
      );
      setZipDone(true);
      setTimeout(() => setZipDone(false), 2200);
    } finally {
      setZipProgress(null);
    }
  };

  const handleTranscribeFile = async (file: File) => {
    setAudioFile(file);
    setTranscript("");
    setTranscribeError(null);
    setIsTranscribing(true);

    try {
      const formData = new FormData();
      formData.append("file", file);

      const response = await fetch(apiUrl("/api/audio/transcribe"), {
        method: "POST",
        body: formData,
      });

      const payload = await parseApiJson<{ transcript?: string }>(
        response,
        "Audio transcription failed.",
      );

      setTranscript(payload.transcript || "");
    } catch (err) {
      setTranscribeError(err instanceof Error ? err.message : "Could not transcribe audio file.");
    } finally {
      setIsTranscribing(false);
    }
  };

  const handleCopyTranscript = async () => {
    if (!transcript) return;
    await navigator.clipboard.writeText(transcript);
    setCopiedTranscript(true);
    setTimeout(() => setCopiedTranscript(false), 1800);
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Compact Audio Tool Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-2xl glass-panel overflow-x-auto max-w-full">
          {(
            [
              { id: "tts", label: "Text to Speech", icon: Volume2 },
              { id: "dialogue", label: "Dialogue Script", icon: MessagesSquare },
              { id: "transcribe", label: "Transcribe Audio", icon: FileAudio },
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

        {subTool === "tts" && slideChapters.length > 0 ? (
          <button
            type="button"
            disabled={Boolean(zipProgress)}
            onClick={() => void handleDownloadChaptersZip("mp3")}
            className="btn-primary self-start sm:self-auto"
          >
            {zipDone ? (
              <Check className="h-3.5 w-3.5" />
            ) : (
              <Archive className="h-3.5 w-3.5" />
            )}
            <span>
              {zipProgress
                ? `Packaging ${zipProgress.current}/${zipProgress.total}...`
                : zipDone
                  ? `Saved ${slideChapters.length} Chapters (.zip)`
                  : `Download All Chapters (.zip · ${slideChapters.length})`}
            </span>
          </button>
        ) : (
          <p className="text-xs text-slate-600 dark:text-slate-300 hidden sm:block">
            Unlimited characters · MP3 &amp; WAV export · Zero sign-in
          </p>
        )}
      </div>

      {subTool === "tts" && (
        <SpeechStudioView
          text={text}
          onTextChange={onTextChange}
          voice={voice}
          onVoiceChange={onVoiceChange}
          styleId={styleId}
          onStyleIdChange={onStyleIdChange}
          toneId={toneId}
          onToneIdChange={onToneIdChange}
          paceId={paceId}
          onPaceIdChange={onPaceIdChange}
          language={language}
          onLanguageChange={onLanguageChange}
          customDirection={customDirection}
          onCustomDirectionChange={onCustomDirectionChange}
          voiceDesign={voiceDesign}
          onVoiceDesignChange={onVoiceDesignChange}
          expressiveMode={expressiveMode}
          onExpressiveModeChange={onExpressiveModeChange}
          onGenerate={onGenerateSpeech}
          onPreviewVoice={onPreviewVoice}
          previewingVoice={previewingVoice}
          isGenerating={isGenerating}
          clips={clips}
          onPlayClip={onPlayClip}
          onDeleteClip={onDeleteClip}
          slideChapters={slideChapters}
          batchProgress={batchProgress}
          onGenerateSlideChapters={onGenerateSlideChapters}
          zipProgress={zipProgress}
          zipDone={zipDone}
          onDownloadChaptersZip={(format) => void handleDownloadChaptersZip(format)}
        />
      )}

      {subTool === "dialogue" && (
        <DialogueStudioView
          speakers={dialogueSpeakers}
          onSpeakersChange={onDialogueSpeakersChange}
          lines={dialogueLines}
          onLinesChange={onDialogueLinesChange}
          onGenerateDialogue={onGenerateDialogue}
          isGenerating={isGenerating}
        />
      )}

      {subTool === "transcribe" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-5 glass-panel rounded-[24px] p-6 flex flex-col gap-5">
            <div>
              <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
                Audio Transcriber
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
                Upload any audio recording to turn spoken words into clean, editable text.
              </p>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const file = e.dataTransfer.files?.[0];
                if (file) void handleTranscribeFile(file);
              }}
              className={`flex-1 rounded-2xl border-2 border-dashed p-6 flex flex-col items-center justify-center text-center transition-colors ${
                isDragging
                  ? "border-blue-600 bg-blue-600/10 dark:border-blue-400 dark:bg-blue-400/10"
                  : "border-slate-900/15 dark:border-white/15 glass-surface"
              }`}
            >
              <input
                ref={audioInputRef}
                type="file"
                accept=".mp3,.wav,.webm,.ogg,.m4a,.aac,.flac,audio/*"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleTranscribeFile(file);
                }}
                className="hidden"
              />

              <div className="h-11 w-11 rounded-xl bg-blue-700/10 dark:bg-blue-400/15 text-blue-700 dark:text-blue-400 flex items-center justify-center mb-3">
                <Upload className="h-5 w-5" />
              </div>

              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Drop an audio file here, or browse
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono">
                .mp3 · .wav · .m4a · .webm · Max 25 MB
              </p>

              <button
                type="button"
                onClick={() => audioInputRef.current?.click()}
                disabled={isTranscribing}
                className="btn-primary mt-4"
              >
                <FileAudio className="h-3.5 w-3.5" />
                <span>
                  {isTranscribing
                    ? "Transcribing..."
                    : audioFile
                      ? "Choose Another File"
                      : "Select Audio File"}
                </span>
              </button>
            </div>

            {audioFile && (
              <div className="flex items-center gap-3 pt-3 border-t border-slate-900/10 dark:border-white/10">
                <FileAudio className="h-4 w-4 text-blue-700 dark:text-blue-400 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                    {audioFile.name}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                    {formatBytes(audioFile.size)}
                  </p>
                </div>
              </div>
            )}

            {transcribeError && (
              <div
                role="alert"
                className="rounded-xl bg-red-600/10 border border-red-600/25 px-4 py-3 text-xs text-red-700 dark:text-red-300"
              >
                {transcribeError}
              </div>
            )}
          </div>

          <div className="lg:col-span-7 glass-panel rounded-[24px] p-6 flex flex-col gap-5 min-h-[380px]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Transcript Output
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Edit the transcribed text or send it straight to Text to Speech.
                </p>
              </div>

              {transcript && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyTranscript()}
                    className="btn-glass"
                  >
                    {copiedTranscript ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{copiedTranscript ? "Copied" : "Copy"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onTextChange(transcript);
                      onSubToolChange("tts");
                    }}
                    className="btn-glass"
                  >
                    <span>Edit in TTS</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onSpeakText(transcript, audioFile?.name || "Transcript")}
                    disabled={isGenerating}
                    className="btn-primary"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                    <span>Read Aloud</span>
                  </button>
                </div>
              )}
            </div>

            {isTranscribing ? (
              <div className="flex flex-col gap-3 py-6">
                <div className="h-4 w-3/4 rounded bg-slate-900/10 dark:bg-white/10 animate-pulse" />
                <div className="h-4 w-full rounded bg-slate-900/10 dark:bg-white/10 animate-pulse" />
                <div className="h-4 w-5/6 rounded bg-slate-900/10 dark:bg-white/10 animate-pulse" />
                <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-2">
                  Transcribing audio...
                </p>
              </div>
            ) : (
              <textarea
                value={transcript}
                onChange={(e) => setTranscript(e.target.value)}
                rows={11}
                placeholder="Your transcribed audio text will appear here..."
                className="w-full flex-1 rounded-2xl glass-input px-4 py-3.5 text-base sm:text-sm leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/40 resize-y min-h-[220px]"
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
