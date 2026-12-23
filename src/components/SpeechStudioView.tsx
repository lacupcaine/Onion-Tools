import {
  Archive,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  FileAudio,
  Layers,
  Mic2,
  Play,
  Plus,
  Radio,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Volume2,
  Wind,
  Zap,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  LANGUAGE_OPTIONS,
  PACE_OPTIONS,
  SCRIPT_PRESETS,
  STYLE_OPTIONS,
  TONE_OPTIONS,
  VOCAL_CUES,
  VOICE_PROFILES,
} from "../data/presets";
import type { GeneratedClip, SlideChapterClip, VoiceId } from "../types/studio";
import {
  estimateSpeechDurationSeconds,
  formatSeconds,
  triggerMp3Download,
  triggerWavDownload,
} from "../utils/audio";
import { parseChaptersOrSlides, type ParsedChapterSegment } from "../utils/chapters";

interface SpeechStudioViewProps {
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
  onGenerate: () => void;
  onPreviewVoice: (voiceId: VoiceId) => void;
  previewingVoice: VoiceId | null;
  isGenerating: boolean;
  clips: GeneratedClip[];
  onPlayClip: (clip: GeneratedClip) => void;
  onDeleteClip: (id: string) => void;
  slideChapters: SlideChapterClip[];
  batchProgress: { current: number; total: number } | null;
  onGenerateSlideChapters: (segments: ParsedChapterSegment[], includeHeadings: boolean) => void;
  zipProgress: { format: "mp3" | "wav"; current: number; total: number } | null;
  zipDone: boolean;
  onDownloadChaptersZip: (format: "mp3" | "wav") => void;
}

const STYLE_COMBOS = [
  { id: "warm-story", label: "Warm Storyteller", styleId: "storyteller", toneId: "warm", paceId: "measured", icon: BookOpen },
  { id: "crisp-news", label: "Broadcast News", styleId: "news", toneId: "authoritative", paceId: "brisk", icon: Radio },
  { id: "upbeat-pod", label: "Podcast Host", styleId: "podcast", toneId: "energetic", paceId: "balanced", icon: Mic2 },
  { id: "calm-guide", label: "Calm Meditation", styleId: "meditation", toneId: "calm", paceId: "measured", icon: Wind },
];

const CHAPTER_EXAMPLE_TEXT = `Chapter One: Welcome to Onion Tools. Every chapter or slide you write here becomes its own individual audio track ready for download.

Chapter Two: Pick any voice, delivery style, tone, and speed on the right, and they automatically apply across all slides in your project.

Chapter Three: When synthesis finishes, download individual MP3 tracks or bundle every file together in one click as a clean ZIP archive.`;

export function SpeechStudioView({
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
  onGenerate,
  onPreviewVoice,
  previewingVoice,
  isGenerating,
  clips,
  onPlayClip,
  onDeleteClip,
  slideChapters,
  batchProgress,
  onGenerateSlideChapters,
  zipProgress,
  zipDone,
  onDownloadChaptersZip,
}: SpeechStudioViewProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [outputMode, setOutputMode] = useState<"single" | "chapters">(() =>
    parseChaptersOrSlides(text).length > 1 ? "chapters" : "single",
  );
  const [manualSingleTrack, setManualSingleTrack] = useState<boolean>(false);
  const [includeHeadings, setIncludeHeadings] = useState<boolean>(false);
  const [exportingClipId, setExportingClipId] = useState<string | null>(null);
  const [showAdvancedVoice, setShowAdvancedVoice] = useState(
    Boolean(voiceDesign.trim() || customDirection.trim()),
  );

  const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;
  const charCount = text.length;
  const estSeconds = estimateSpeechDurationSeconds(text);

  const parsedSegments = useMemo(() => parseChaptersOrSlides(text), [text]);
  const multipleDetected = parsedSegments.length > 1;
  const prevMultipleRef = useRef<boolean>(multipleDetected);

  useEffect(() => {
    const hadMultiple = prevMultipleRef.current;
    prevMultipleRef.current = multipleDetected;

    if (multipleDetected && !manualSingleTrack) {
      setOutputMode("chapters");
    } else if (!multipleDetected) {
      if (manualSingleTrack) setManualSingleTrack(false);
      if (hadMultiple) {
        setOutputMode("single");
      }
    }
  }, [multipleDetected, manualSingleTrack]);

  const insertCue = (token: string) => {
    const el = textareaRef.current;
    if (!el) {
      onTextChange(text ? `${text} ${token}` : token);
      return;
    }
    const start = el.selectionStart ?? text.length;
    const end = el.selectionEnd ?? text.length;
    const before = text.slice(0, start);
    const after = text.slice(end);
    const spacerBefore = before && !before.endsWith(" ") ? " " : "";
    const spacerAfter = after && !after.startsWith(" ") ? " " : "";
    const next = `${before}${spacerBefore}${token}${spacerAfter}${after}`;
    onTextChange(next);
    if (!expressiveMode) {
      onExpressiveModeChange(true);
    }
    requestAnimationFrame(() => {
      el.focus();
      const cursor = (before + spacerBefore + token + spacerAfter).length;
      el.setSelectionRange(cursor, cursor);
    });
  };

  const appendChapterMarker = () => {
    const nextNum = parsedSegments.length + 1;
    const prefix = text.trim() ? "\n\n" : "";
    const marker = `Chapter ${nextNum}: `;
    onTextChange(`${text.trimEnd()}${prefix}${marker}`);
    setManualSingleTrack(false);
    setOutputMode("chapters");
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  };

  const loadChapterExample = () => {
    setManualSingleTrack(false);
    onTextChange(CHAPTER_EXAMPLE_TEXT);
    setOutputMode("chapters");
  };

  const applyScriptPreset = (presetId: string) => {
    const preset = SCRIPT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    onTextChange(preset.text);
    onStyleIdChange(preset.styleId);
    onToneIdChange(preset.toneId);
    onPaceIdChange(preset.paceId);
    onVoiceChange(preset.voiceId);
    onExpressiveModeChange(preset.expressiveMode);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Script Editor & Output Lists */}
      <div className="lg:col-span-7 flex flex-col gap-6">
        <section className="glass-panel rounded-[24px] p-6 flex flex-col gap-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
                Text to Speech
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300 mt-0.5">
                Create one continuous track or split slides and chapters into separate .zip files.
              </p>
            </div>

            {/* Mode Switch: Single Track vs Slides / Chapters (.zip) */}
            <div className="inline-flex items-center gap-1 p-1 rounded-xl glass-surface shrink-0 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => {
                  if (multipleDetected) setManualSingleTrack(true);
                  setOutputMode("single");
                }}
                className={`inline-flex items-center gap-1.5 px-3 min-h-[36px] py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  outputMode === "single"
                    ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm"
                    : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                <FileAudio className="h-3.5 w-3.5" />
                <span>Single Track</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setManualSingleTrack(false);
                  setOutputMode("chapters");
                }}
                className={`inline-flex items-center gap-1.5 px-3 min-h-[36px] py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  outputMode === "chapters"
                    ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm"
                    : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                <span>
                  {multipleDetected
                    ? `Chapters (${parsedSegments.length})`
                    : "Slides / Chapters (.zip)"}
                </span>
              </button>
            </div>
          </div>

          {/* Preset Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {outputMode === "single" ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {SCRIPT_PRESETS.slice(0, 3).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyScriptPreset(preset.id)}
                    className="btn-glass"
                  >
                    <span>{preset.label}</span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={loadChapterExample}
                  className="btn-glass"
                >
                  <Layers className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
                  <span>Load Chapter Example</span>
                </button>
                <button
                  type="button"
                  onClick={appendChapterMarker}
                  className="btn-glass"
                >
                  <Plus className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
                  <span>Add Chapter / Slide</span>
                </button>
              </div>
            )}
          </div>

          <textarea
            ref={textareaRef}
            value={text}
            onChange={(e) => onTextChange(e.target.value)}
            onPaste={() => {
              setManualSingleTrack(false);
            }}
            rows={9}
            placeholder={
              outputMode === "chapters"
                ? "Paste text with chapter tags like:\nChapter One: some text\n[Chapter 2] more text\n<chapter title=\"Finale\">closing text</chapter>"
                : "Paste any text or chapter-tagged script (e.g. Chapter One:, [Slide 2], ## Chapter 3, <chapter>) — chapters auto-add below before you click Read Aloud..."
            }
            aria-label="Script text to read aloud"
            className="w-full rounded-2xl glass-input px-4 py-3.5 text-base sm:text-[15px] leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-500/80 dark:placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/40 dark:focus:ring-blue-400/40 resize-y min-h-[200px] sm:min-h-[240px]"
          />

          {/* Optional Banner if user manually switched to Single Track while chapters are present */}
          {outputMode === "single" && multipleDetected && (
            <div className="rounded-2xl glass-surface px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-700 dark:text-slate-200">
                <span className="font-semibold text-slate-900 dark:text-white">
                  {parsedSegments.length} chapters/slides detected
                </span>{" "}
                · Currently set to combine into one track
              </div>
              <button
                type="button"
                onClick={() => {
                  setManualSingleTrack(false);
                  setOutputMode("chapters");
                }}
                className="btn-glass"
              >
                <Layers className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
                <span>Show {parsedSegments.length} Chapters</span>
              </button>
            </div>
          )}

          {/* Auto-Added Visible Chapters / Slides Preview List */}
          {outputMode === "chapters" && parsedSegments.length > 0 && (
            <div className="rounded-2xl glass-surface p-4 flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
                  <span
                    className="h-2 w-2 rounded-full bg-emerald-500 shrink-0"
                    aria-hidden="true"
                  />
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {parsedSegments.length}{" "}
                    {parsedSegments.length === 1 ? "Chapter Ready" : "Chapters Auto-Added"}
                  </span>
                  <span className="hidden sm:inline text-slate-500 dark:text-slate-400">
                    · Click Read Aloud to generate &amp; play
                  </span>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeHeadings}
                    onChange={(e) => setIncludeHeadings(e.target.checked)}
                    className="accent-blue-700"
                  />
                  <span>Speak chapter titles</span>
                </label>
              </div>

              <div className="flex flex-col gap-2 max-h-60 overflow-y-auto pr-1">
                {parsedSegments.map((seg, idx) => (
                  <div
                    key={seg.id}
                    className="rounded-xl bg-white/55 dark:bg-slate-900/45 border border-slate-900/8 dark:border-white/10 px-3.5 py-2.5 flex items-start gap-3"
                  >
                    <span className="h-6 w-6 rounded-lg bg-blue-700/12 dark:bg-blue-400/15 text-blue-800 dark:text-blue-300 text-xs font-mono font-semibold flex items-center justify-center shrink-0 mt-0.5">
                      {idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {seg.title}
                        </p>
                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {seg.fileSlug}.mp3
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 mt-0.5 leading-relaxed">
                        {seg.text}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-slate-600 dark:text-slate-400 mr-1">Vocal cues:</span>
              {VOCAL_CUES.map((cue) => (
                <button
                  key={cue.token}
                  type="button"
                  onClick={() => insertCue(cue.token)}
                  className="px-2.5 py-1.5 rounded-lg glass-surface text-xs font-mono text-slate-700 dark:text-slate-200 hover:bg-white/75 dark:hover:bg-slate-700/60 transition-colors whitespace-nowrap shrink-0"
                >
                  {cue.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => onTextChange("")}
              disabled={!text}
              className="btn-glass"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Clear</span>
            </button>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-4 border-t border-slate-900/10 dark:border-white/12">
            <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 font-mono">
              <span>{charCount.toLocaleString()} chars</span>
              <span aria-hidden="true">·</span>
              <span>{wordCount.toLocaleString()} words</span>
              <span aria-hidden="true">·</span>
              <span>~{formatSeconds(estSeconds)}</span>
            </div>

            {outputMode === "single" || parsedSegments.length <= 1 ? (
              <button
                type="button"
                onClick={onGenerate}
                disabled={isGenerating || !text.trim()}
                className="btn-primary px-6 py-2.5 text-sm"
              >
                <Volume2 className="h-4 w-4" />
                <span>{isGenerating ? "Generating..." : "Read Aloud"}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onGenerateSlideChapters(parsedSegments, includeHeadings)}
                disabled={isGenerating || parsedSegments.length === 0}
                className="btn-primary px-6 py-2.5 text-sm"
              >
                <Volume2 className="h-4 w-4" />
                <span>
                  {batchProgress
                    ? `Reading ${batchProgress.current} of ${batchProgress.total}...`
                    : `Read Aloud (${parsedSegments.length} Chapters)`}
                </span>
              </button>
            )}
          </div>
        </section>

        {/* Generated Multi-File Bundle (.zip) */}
        {slideChapters.length > 0 && (
          <section className="glass-panel rounded-[24px] p-6 flex flex-col gap-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Generated Slide &amp; Chapter Files
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                  {slideChapters.length} separate audio files ready · Play individually or download as .zip
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={Boolean(zipProgress)}
                  onClick={() => onDownloadChaptersZip("mp3")}
                  className="btn-primary"
                >
                  {zipDone ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Archive className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {zipProgress?.format === "mp3"
                      ? `Packaging ${zipProgress.current}/${zipProgress.total}...`
                      : zipDone
                        ? `Downloaded (${slideChapters.length} MP3s .zip)`
                        : `Package All as .zip (${slideChapters.length} MP3s)`}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={Boolean(zipProgress)}
                  onClick={() => onDownloadChaptersZip("wav")}
                  className="btn-glass"
                >
                  <Archive className="h-3.5 w-3.5" />
                  <span>
                    {zipProgress?.format === "wav"
                      ? `Packaging ${zipProgress.current}/${zipProgress.total}...`
                      : "WAV (.zip)"}
                  </span>
                </button>
              </div>
            </div>

            <div className="divide-y divide-slate-900/10 dark:divide-white/10">
              {slideChapters.map((item) => (
                <div
                  key={item.id}
                  className="py-3 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {item.title}
                      <span className="ml-2 text-xs font-mono font-normal text-slate-500 dark:text-slate-400">
                        {item.fileSlug}.mp3
                      </span>
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 truncate mt-0.5">
                      {item.textPreview}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onPlayClip(item.clip)}
                      className="btn-glass"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>Play</span>
                    </button>
                    <button
                      type="button"
                      disabled={exportingClipId === item.clip.id}
                      onClick={async () => {
                        setExportingClipId(item.clip.id);
                        try {
                          await triggerMp3Download(item.clip.audioUrl, `${item.fileSlug}.mp3`);
                        } finally {
                          setExportingClipId(null);
                        }
                      }}
                      className="btn-glass"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>{exportingClipId === item.clip.id ? "..." : "MP3"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerWavDownload(item.clip.audioUrl, `${item.fileSlug}.wav`)}
                      className="btn-glass"
                    >
                      <span>WAV</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Single Recordings History */}
        {clips.length > 0 && (
          <section className="glass-panel rounded-[24px] p-6 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Recent Recordings
              </h2>
              <span className="text-xs font-mono text-slate-600 dark:text-slate-400">
                {clips.length} saved
              </span>
            </div>

            <div className="divide-y divide-slate-900/8 dark:divide-white/10">
              {clips.map((clip) => (
                <div
                  key={clip.id}
                  className="py-3 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {clip.textPreview}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                      <span>{clip.voiceLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate max-w-full sm:max-w-[240px]">{clip.styleSummary}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{clip.createdAt}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onPlayClip(clip)}
                      className="btn-glass"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>Play</span>
                    </button>
                    <button
                      type="button"
                      disabled={exportingClipId === clip.id}
                      onClick={async () => {
                        setExportingClipId(clip.id);
                        try {
                          await triggerMp3Download(clip.audioUrl, clip.fileName);
                        } finally {
                          setExportingClipId(null);
                        }
                      }}
                      className="btn-primary"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>{exportingClipId === clip.id ? "Encoding..." : "MP3"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerWavDownload(clip.audioUrl, clip.fileName)}
                      className="btn-glass"
                    >
                      <span>WAV</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteClip(clip.id)}
                      aria-label="Remove recording"
                      className="min-h-[38px] min-w-[38px] rounded-xl text-slate-500 hover:text-red-600 dark:hover:text-red-400 flex items-center justify-center transition-colors"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Right: Organized Voice & Delivery Controls */}
      <aside className="lg:col-span-5 glass-panel rounded-[24px] p-6 flex flex-col gap-6">
        <div className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Voice
          </h2>
          <div className="flex flex-col gap-2">
            {VOICE_PROFILES.map((item) => {
              const selected = voice === item.id;
              const isPreviewing = previewingVoice === item.id;
              return (
                <div
                  key={item.id}
                  className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-2xl transition-all ${
                    selected
                      ? "bg-blue-700/12 dark:bg-blue-500/20 border border-blue-700/40 dark:border-blue-400/50 shadow-sm"
                      : "glass-surface hover:bg-white/65 dark:hover:bg-slate-800/60"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onVoiceChange(item.id)}
                    className="flex-1 text-left min-w-0"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {item.name}
                      </span>
                      <span aria-hidden="true" className="text-slate-400">
                        ·
                      </span>
                      <span className="text-xs text-slate-600 dark:text-slate-300">
                        {item.register}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 truncate mt-0.5">
                      {item.character}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => onPreviewVoice(item.id)}
                    disabled={isPreviewing}
                    className="btn-glass"
                  >
                    <Play className="h-3 w-3" />
                    <span>{isPreviewing ? "..." : "Sample"}</span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        <div className="pt-5 border-t border-slate-900/10 dark:border-white/12 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Style &amp; Tone
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">Quick moods</span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {STYLE_COMBOS.map((combo) => {
              const active =
                styleId === combo.styleId && toneId === combo.toneId && paceId === combo.paceId;
              const MoodIcon = combo.icon;
              return (
                <button
                  key={combo.id}
                  type="button"
                  onClick={() => {
                    onStyleIdChange(combo.styleId);
                    onToneIdChange(combo.toneId);
                    onPaceIdChange(combo.paceId);
                  }}
                  className={`inline-flex items-center gap-2 min-w-0 min-h-[40px] px-3 py-2 rounded-xl text-xs font-medium text-left transition-all ${
                    active
                      ? "bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950 shadow-sm"
                      : "glass-surface text-slate-800 dark:text-slate-200 hover:bg-white/70 dark:hover:bg-slate-700/60"
                  }`}
                >
                  <MoodIcon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{combo.label}</span>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="style-select"
                className="text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Style
              </label>
              <select
                id="style-select"
                value={styleId}
                onChange={(e) => onStyleIdChange(e.target.value)}
                className="rounded-xl glass-input px-3 py-2.5 sm:py-2 text-base sm:text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/40"
              >
                {STYLE_OPTIONS.map((style) => (
                  <option key={style.id} value={style.id} className="bg-white dark:bg-slate-900">
                    {style.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="tone-select"
                className="text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Tone
              </label>
              <select
                id="tone-select"
                value={toneId}
                onChange={(e) => onToneIdChange(e.target.value)}
                className="rounded-xl glass-input px-3 py-2.5 sm:py-2 text-base sm:text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/40"
              >
                {TONE_OPTIONS.map((tone) => (
                  <option key={tone.id} value={tone.id} className="bg-white dark:bg-slate-900">
                    {tone.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="pace-select"
                className="text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Pace
              </label>
              <select
                id="pace-select"
                value={paceId}
                onChange={(e) => onPaceIdChange(e.target.value)}
                className="rounded-xl glass-input px-3 py-2.5 sm:py-2 text-base sm:text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/40"
              >
                {PACE_OPTIONS.map((pace) => (
                  <option key={pace.id} value={pace.id} className="bg-white dark:bg-slate-900">
                    {pace.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="language-select"
                className="text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Language
              </label>
              <select
                id="language-select"
                value={language}
                onChange={(e) => onLanguageChange(e.target.value)}
                className="rounded-xl glass-input px-3 py-2.5 sm:py-2 text-base sm:text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/40"
              >
                {LANGUAGE_OPTIONS.map((lang) => (
                  <option key={lang.code} value={lang.code} className="bg-white dark:bg-slate-900">
                    {lang.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="pt-5 border-t border-slate-900/10 dark:border-white/12 flex flex-col gap-3">
          <button
            type="button"
            onClick={() => setShowAdvancedVoice((prev) => !prev)}
            className="flex items-center justify-between text-left text-sm font-semibold text-slate-900 dark:text-slate-100"
          >
            <span className="inline-flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-blue-700 dark:text-blue-400" />
              <span>Custom Voice Design</span>
            </span>
            {showAdvancedVoice ? (
              <ChevronUp className="h-4 w-4 text-slate-500" />
            ) : (
              <ChevronDown className="h-4 w-4 text-slate-500" />
            )}
          </button>

          {showAdvancedVoice && (
            <div className="flex flex-col gap-3 pt-1">
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl glass-surface">
                <button
                  type="button"
                  onClick={() => onExpressiveModeChange(false)}
                  className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-all whitespace-nowrap ${
                    !expressiveMode
                      ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm"
                      : "text-slate-600 dark:text-slate-400"
                  }`}
                >
                  <Zap className="h-3.5 w-3.5" />
                  <span>Standard Fast</span>
                </button>
                <button
                  type="button"
                  onClick={() => onExpressiveModeChange(true)}
                  className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-all whitespace-nowrap ${
                    expressiveMode
                      ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm"
                      : "text-slate-600 dark:text-slate-400"
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Expressive Design</span>
                </button>
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="voice-design-input"
                  className="text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Describe a custom voice persona
                </label>
                <input
                  id="voice-design-input"
                  type="text"
                  value={voiceDesign}
                  onChange={(e) => onVoiceDesignChange(e.target.value)}
                  placeholder="e.g. Velvety late-night radio host with gentle warmth"
                  className="rounded-xl glass-input px-3 py-2.5 sm:py-2 text-base sm:text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-500/75 dark:placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/40"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="custom-direction-input"
                  className="text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Extra delivery note
                </label>
                <input
                  id="custom-direction-input"
                  type="text"
                  value={customDirection}
                  onChange={(e) => onCustomDirectionChange(e.target.value)}
                  placeholder="e.g. Pause softly before the final line"
                  className="rounded-xl glass-input px-3 py-2.5 sm:py-2 text-base sm:text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-500/75 dark:placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/40"
                />
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
