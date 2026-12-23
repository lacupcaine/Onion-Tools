import {
  AudioLines,
  Bot,
  FileText,
  LayoutGrid,
  Moon,
  Sparkles,
  Sun,
} from "lucide-react";
import { useEffect, useState } from "react";
import { AIAssistantView } from "./components/AIAssistantView";
import { AudioToolsView } from "./components/AudioToolsView";
import { DocumentReaderView } from "./components/DocumentReaderView";
import { GlassAudioPlayer, type BrowserSpeechPlaybackState } from "./components/GlassAudioPlayer";
import { QuickToolsView } from "./components/QuickToolsView";
import {
  DIALOGUE_TEMPLATES,
  PACE_OPTIONS,
  SCRIPT_PRESETS,
  STYLE_OPTIONS,
  TONE_OPTIONS,
  VOICE_PROFILES,
} from "./data/presets";
import type {
  AssistantChatMessage,
  AudioSubTool,
  DialogueLine,
  DialogueSpeakerConfig,
  GeneratedClip,
  QuickSubTool,
  SlideChapterClip,
  StudioTab,
  VoiceId,
} from "./types/studio";
import { apiUrl, isStaticHostError, parseApiJson } from "./utils/api";
import { base64ToWavBlobUrl } from "./utils/audio";
import {
  isBrowserSpeechSupported,
  pauseBrowserSpeech,
  resumeBrowserSpeech,
  speakItemsWithBrowserVoice,
  stopBrowserSpeech,
} from "./utils/browserSpeech";
import type { ParsedChapterSegment } from "./utils/chapters";

const STORAGE_PREFS_KEY = "onion_tools_prefs_v1";

interface StudioPrefs {
  voice: VoiceId;
  styleId: string;
  toneId: string;
  paceId: string;
  language: string;
  darkMode: boolean;
}

function loadPrefs(): StudioPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StudioPrefs>;
      return {
        voice: parsed.voice || "Kore",
        styleId: parsed.styleId || "storyteller",
        toneId: parsed.toneId || "warm",
        paceId: parsed.paceId || "balanced",
        language: parsed.language || "en-US",
        darkMode: Boolean(parsed.darkMode),
      };
    }
  } catch {
    // ignore storage errors
  }
  return {
    voice: "Kore",
    styleId: "storyteller",
    toneId: "warm",
    paceId: "balanced",
    language: "en-US",
    darkMode: false,
  };
}

export default function App() {
  const initialPrefs = loadPrefs();

  const [activeTab, setActiveTab] = useState<StudioTab>("assistant");
  const [audioSubTool, setAudioSubTool] = useState<AudioSubTool>("tts");
  const [quickSubTool, setQuickSubTool] = useState<QuickSubTool>("image");
  const [darkMode, setDarkMode] = useState<boolean>(initialPrefs.darkMode);

  // AI Assistant state
  const [assistantMessages, setAssistantMessages] = useState<AssistantChatMessage[]>([]);
  const [assistantFocusNonce, setAssistantFocusNonce] = useState<number>(0);

  // Speech Studio state
  const [text, setText] = useState<string>(SCRIPT_PRESETS[0].text);
  const [voice, setVoice] = useState<VoiceId>(initialPrefs.voice);
  const [styleId, setStyleId] = useState<string>(initialPrefs.styleId);
  const [toneId, setToneId] = useState<string>(initialPrefs.toneId);
  const [paceId, setPaceId] = useState<string>(initialPrefs.paceId);
  const [language, setLanguage] = useState<string>(initialPrefs.language);
  const [customDirection, setCustomDirection] = useState<string>("");
  const [voiceDesign, setVoiceDesign] = useState<string>("");
  const [expressiveMode, setExpressiveMode] = useState<boolean>(false);

  // Multi-slide / Chapter batch state
  const [slideChapters, setSlideChapters] = useState<SlideChapterClip[]>([]);
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number } | null>(null);

  // Dialogue state
  const [dialogueSpeakers, setDialogueSpeakers] = useState<
    [DialogueSpeakerConfig, DialogueSpeakerConfig]
  >([
    { ...DIALOGUE_TEMPLATES[0].speakers[0] },
    { ...DIALOGUE_TEMPLATES[0].speakers[1] },
  ]);
  const [dialogueLines, setDialogueLines] = useState<DialogueLine[]>(() =>
    DIALOGUE_TEMPLATES[0].lines.map((line, i) => ({
      id: `init-${i}`,
      ...line,
    })),
  );

  // Audio playback & clips state
  const [activeClip, setActiveClip] = useState<GeneratedClip | null>(null);
  const [clips, setClips] = useState<GeneratedClip[]>([]);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [previewingVoice, setPreviewingVoice] = useState<VoiceId | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const [browserSpeech, setBrowserSpeech] = useState<BrowserSpeechPlaybackState>({
    active: false,
    paused: false,
    title: "",
    subtitle: "",
    index: 0,
    total: 0,
  });

  useEffect(() => {
    return () => {
      stopBrowserSpeech();
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
  }, [darkMode]);

  useEffect(() => {
    try {
      const nextPrefs: StudioPrefs = {
        voice,
        styleId,
        toneId,
        paceId,
        language,
        darkMode,
      };
      localStorage.setItem(STORAGE_PREFS_KEY, JSON.stringify(nextPrefs));
    } catch {
      // ignore storage errors
    }
  }, [voice, styleId, toneId, paceId, language, darkMode]);

  const activeStyle = STYLE_OPTIONS.find((s) => s.id === styleId) ?? STYLE_OPTIONS[0];
  const activeTone = TONE_OPTIONS.find((t) => t.id === toneId) ?? TONE_OPTIONS[0];
  const activePace = PACE_OPTIONS.find((p) => p.id === paceId) ?? PACE_OPTIONS[1];

  const playWithBrowserFallback = (
    items: Array<{ title: string; text: string }>,
    notice?: string,
    overrideVoiceId?: VoiceId,
  ) => {
    if (!isBrowserSpeechSupported()) {
      setErrorMessage(
        "Speech synthesis backend is unavailable on static hosting, and this browser does not support built-in speech.",
      );
      return;
    }
    setActiveClip(null);
    setErrorMessage(null);
    if (notice) {
      setNoticeMessage(notice);
    }
    speakItemsWithBrowserVoice(items, {
      language,
      paceId,
      toneId,
      voiceId: overrideVoiceId || voice,
      onStateChange: setBrowserSpeech,
      onError: (msg) => setErrorMessage(msg),
    });
  };

  const synthesizeSpeech = async (targetText: string, clipTitle?: string) => {
    if (!targetText.trim()) return;
    stopBrowserSpeech();
    setErrorMessage(null);
    setNoticeMessage(null);
    setIsGenerating(true);

    try {
      const response = await fetch(apiUrl("/api/tts/speak"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: targetText.trim(),
          voice,
          language,
          style: activeStyle.instruction,
          tone: activeTone.instruction,
          pace: activePace.instruction,
          customDirection: customDirection.trim() || undefined,
          voiceDesign: voiceDesign.trim() || undefined,
          expressiveMode,
        }),
      });

      const payload = await parseApiJson<{
        audioBase64: string;
        mimeType?: string;
        model?: string;
      }>(response, "Speech generation failed.");

      const { url } = base64ToWavBlobUrl(payload.audioBase64, payload.mimeType || "audio/wav");
      const nowLabel = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

      const newClip: GeneratedClip = {
        id: `${Date.now()}`,
        title: clipTitle || `${voice} · ${activeStyle.label}`,
        textPreview:
          targetText.trim().slice(0, 90) + (targetText.trim().length > 90 ? "..." : ""),
        voiceLabel: voice,
        styleSummary: `${activeStyle.label} · ${activeTone.label}`,
        modelUsed: payload.model || "gemini-3.8-flash-lite-tts",
        createdAt: nowLabel,
        audioUrl: url,
        fileName: `onion-tools-${voice.toLowerCase()}-${Date.now()}.wav`,
      };

      setActiveClip(newClip);
      setClips((prev) => [newClip, ...prev].slice(0, 12));
    } catch (err) {
      if (isStaticHostError(err)) {
        playWithBrowserFallback(
          [{ title: clipTitle || `${voice} · Browser Voice`, text: targetText.trim() }],
          "Static GitHub Pages mode: playing live using your browser's built-in voice. For AI studio voices & MP3 export, deploy the Node server and set VITE_API_BASE_URL.",
        );
      } else {
        setErrorMessage(err instanceof Error ? err.message : "Could not generate speech.");
      }
    } finally {
      setIsGenerating(false);
    }
  };

  const handlePreviewVoice = async (voiceId: VoiceId) => {
    const profile = VOICE_PROFILES.find((v) => v.id === voiceId);
    if (!profile) return;

    setErrorMessage(null);
    setPreviewingVoice(voiceId);

    try {
      const response = await fetch(apiUrl("/api/tts/speak"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: profile.sampleLine,
          voice: voiceId,
          language: "en-US",
          style: activeStyle.instruction,
          tone: activeTone.instruction,
          pace: activePace.instruction,
          expressiveMode: false,
        }),
      });

      const payload = await parseApiJson<{
        audioBase64: string;
        mimeType?: string;
        model?: string;
      }>(response, "Voice preview failed.");

      const { url } = base64ToWavBlobUrl(payload.audioBase64, payload.mimeType || "audio/wav");
      const previewClip: GeneratedClip = {
        id: `preview-${Date.now()}`,
        title: `${profile.name} Voice Sample`,
        textPreview: profile.sampleLine,
        voiceLabel: profile.name,
        styleSummary: `${activeStyle.label} · ${activeTone.label}`,
        modelUsed: payload.model || "gemini-3.8-flash-lite-tts",
        createdAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        audioUrl: url,
        fileName: `onion-tools-preview-${voiceId.toLowerCase()}.wav`,
      };

      setActiveClip(previewClip);
    } catch (err) {
      if (isStaticHostError(err)) {
        playWithBrowserFallback(
          [{ title: `${profile.name} Voice Sample`, text: profile.sampleLine }],
          "Static GitHub Pages mode: previewing with your browser's built-in voice.",
          voiceId,
        );
      } else {
        setErrorMessage(err instanceof Error ? err.message : "Could not preview voice.");
      }
    } finally {
      setPreviewingVoice(null);
    }
  };

  const handleGenerateDialogue = async () => {
    setErrorMessage(null);
    setIsGenerating(true);

    try {
      const response = await fetch(apiUrl("/api/tts/dialogue"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          speakers: dialogueSpeakers,
          lines: dialogueLines.map((l) => ({
            speaker: l.speaker,
            text: l.text,
            style: l.style,
          })),
        }),
      });

      const payload = await parseApiJson<{
        audioBase64: string;
        mimeType?: string;
        model?: string;
      }>(response, "Dialogue synthesis failed.");

      const { url } = base64ToWavBlobUrl(payload.audioBase64, payload.mimeType || "audio/wav");
      const speakerSummary = `${dialogueSpeakers[0].speaker} (${dialogueSpeakers[0].voice}) & ${dialogueSpeakers[1].speaker} (${dialogueSpeakers[1].voice})`;

      const dialogueClip: GeneratedClip = {
        id: `dlg-${Date.now()}`,
        title: `Dialogue: ${dialogueSpeakers[0].speaker} & ${dialogueSpeakers[1].speaker}`,
        textPreview: dialogueLines[0]?.text || "Two-speaker conversation",
        voiceLabel: speakerSummary,
        styleSummary: `${dialogueLines.length} scripted turns`,
        modelUsed: payload.model || "gemini-3.8-flash-tts",
        createdAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        audioUrl: url,
        fileName: `onion-tools-dialogue-${Date.now()}.wav`,
      };

      setActiveClip(dialogueClip);
      setClips((prev) => [dialogueClip, ...prev].slice(0, 12));
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Could not generate dialogue audio.",
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const handleGenerateSlideChapters = async (
    segments: ParsedChapterSegment[],
    includeHeadings: boolean,
  ) => {
    if (segments.length === 0) return;
    setErrorMessage(null);
    setIsGenerating(true);
    setBatchProgress({ current: 0, total: segments.length });

    const createdOrdered = new Array<SlideChapterClip | undefined>(segments.length);
    const baseTimestamp = Date.now();
    let completedCount = 0;
    let firstError: unknown = null;
    let startedFirstPlayback = false;
    let nextIndex = 0;

    const worker = async () => {
      while (nextIndex < segments.length && !firstError) {
        const i = nextIndex++;
        const seg = segments[i];
        const spokenText = includeHeadings ? `${seg.title}. ${seg.text}` : seg.text;

        const response = await fetch(apiUrl("/api/tts/speak"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: spokenText.trim(),
            voice,
            language,
            style: activeStyle.instruction,
            tone: activeTone.instruction,
            pace: activePace.instruction,
            customDirection: customDirection.trim() || undefined,
            voiceDesign: voiceDesign.trim() || undefined,
            expressiveMode,
          }),
        });

        const payload = await parseApiJson<{
          audioBase64: string;
          mimeType?: string;
          model?: string;
        }>(response, `Failed generating ${seg.title}.`);

        const { url } = base64ToWavBlobUrl(payload.audioBase64, payload.mimeType || "audio/wav");
        const nowLabel = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

        const clip: GeneratedClip = {
          id: `chapter-${baseTimestamp}-${i}`,
          title: `${seg.title} · ${voice}`,
          textPreview: seg.text.slice(0, 90) + (seg.text.length > 90 ? "..." : ""),
          voiceLabel: voice,
          styleSummary: `${activeStyle.label} · ${activeTone.label}`,
          modelUsed: payload.model || "gemini-3.8-flash-lite-tts",
          createdAt: nowLabel,
          audioUrl: url,
          fileName: `${seg.fileSlug}.wav`,
        };

        const chapterClip: SlideChapterClip = {
          id: seg.id,
          index: seg.index,
          title: seg.title,
          fileSlug: seg.fileSlug,
          textPreview: seg.text,
          clip,
        };

        createdOrdered[i] = chapterClip;
        completedCount += 1;
        setBatchProgress({ current: completedCount, total: segments.length });

        if (i === 0 && !startedFirstPlayback) {
          startedFirstPlayback = true;
          setActiveClip(clip);
        }
      }
    };

    try {
      const concurrency = Math.min(3, segments.length);
      await Promise.all(
        Array.from({ length: concurrency }, () =>
          worker().catch((err) => {
            if (!firstError) firstError = err;
          }),
        ),
      );

      const created = createdOrdered.filter((item): item is SlideChapterClip => Boolean(item));
      if (created.length > 0) {
        setSlideChapters((prev) => {
          prev.forEach((item) => URL.revokeObjectURL(item.clip.audioUrl));
          return created;
        });
        if (!startedFirstPlayback) {
          setActiveClip(created[0].clip);
        }
      }

      if (firstError) {
        throw firstError;
      }
    } catch (err) {
      if (isStaticHostError(err)) {
        playWithBrowserFallback(
          segments.map((seg) => ({
            title: seg.title,
            text: includeHeadings ? `${seg.title}. ${seg.text}` : seg.text,
          })),
          `Static GitHub Pages mode: reading all ${segments.length} chapters sequentially using your browser's built-in voice.`,
        );
      } else {
        setErrorMessage(
          err instanceof Error ? err.message : "Could not generate all slide/chapter files.",
        );
      }
    } finally {
      setBatchProgress(null);
      setIsGenerating(false);
    }
  };

  const handleDeleteClip = (id: string) => {
    setClips((prev) => {
      const target = prev.find((c) => c.id === id);
      if (target) {
        URL.revokeObjectURL(target.audioUrl);
      }
      return prev.filter((c) => c.id !== id);
    });
    if (activeClip?.id === id) {
      setActiveClip(null);
    }
  };

  const handleNavigateTool = (
    tab: StudioTab,
    audioSub?: AudioSubTool,
    quickSub?: QuickSubTool,
  ) => {
    setActiveTab(tab);
    if (audioSub) setAudioSubTool(audioSub);
    if (quickSub) setQuickSubTool(quickSub);
  };

  const handleHeaderAskAI = () => {
    if (activeTab === "assistant" && assistantMessages.length > 0) {
      setAssistantMessages([]);
    }
    setActiveTab("assistant");
    setAssistantFocusNonce((n) => n + 1);
  };

  const navItems: Array<{
    id: StudioTab;
    label: string;
    mobileLabel: string;
    icon: typeof Bot;
  }> = [
    { id: "assistant", label: "AI Assistant", mobileLabel: "Ask AI", icon: Bot },
    { id: "audio", label: "Audio Tools", mobileLabel: "Audio", icon: AudioLines },
    { id: "documents", label: "Document Tools", mobileLabel: "Docs", icon: FileText },
    { id: "tools", label: "Quick Tools", mobileLabel: "Quick", icon: LayoutGrid },
  ];

  return (
    <div className="min-h-screen ambient-glass-canvas text-slate-900 dark:text-slate-100 transition-colors duration-200 overflow-x-hidden">
      {/* Three-Zone Frosted Top Bar */}
      <header className="w-full border-b border-white/65 dark:border-white/12 bg-white/45 dark:bg-slate-900/50 backdrop-blur-2xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Brand Wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab("assistant");
            }}
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            Onion Tools
          </a>

          {/* Zone 2: Clean 4-Tab Navigation */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              const NavIcon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`inline-flex items-center gap-2 py-2 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? "border-blue-700 text-slate-900 dark:border-blue-400 dark:text-white font-semibold"
                      : "border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                  }`}
                >
                  <NavIcon className="h-4 w-4" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Consistent Primary Action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={handleHeaderAskAI}
              className="btn-primary"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{activeTab === "assistant" && assistantMessages.length > 0 ? "New AI Task" : "Ask AI"}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-7 flex flex-col gap-5">
        {/* Unified Context & Theme Row (Single Row — no stacked bars) */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Mobile Tab Bar */}
          <div className="flex md:hidden items-center gap-1 p-1 rounded-xl glass-surface overflow-x-auto max-w-full">
            {navItems.map((item) => {
              const NavIcon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`inline-flex items-center gap-1.5 px-3 min-h-[38px] py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    activeTab === item.id
                      ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm"
                      : "text-slate-600 dark:text-slate-300"
                  }`}
                >
                  <NavIcon className="h-3.5 w-3.5" />
                  <span>{item.mobileLabel}</span>
                </button>
              );
            })}
          </div>

          {/* Desktop Workspace Title / Context */}
          <div className="hidden md:flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <span className="font-semibold text-slate-900 dark:text-white">
              {navItems.find((n) => n.id === activeTab)?.label}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {activeTab === "assistant"
                ? "Drop any file and ask AI, or pick a tool manually"
                : activeTab === "audio"
                  ? `${voice} · ${activeStyle.label} · ${activeTone.label}`
                  : activeTab === "documents"
                    ? "PDF, Word, Excel & PowerPoint reader with spoken audio"
                    : "Image converter & OCR, JSON/CSV, text lab, and hashing"}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setDarkMode((prev) => !prev)}
            className="btn-glass ml-auto md:ml-0"
          >
            {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            <span>{darkMode ? "Light Glass" : "Dark Glass"}</span>
          </button>
        </div>

        {/* Static Host / Info Notice */}
        {noticeMessage && !errorMessage && (
          <div
            role="status"
            className="glass-panel rounded-2xl px-5 py-3 border-blue-500/35 bg-blue-500/10 text-xs text-slate-800 dark:text-slate-100 flex flex-wrap items-center justify-between gap-3"
          >
            <span className="flex-1 min-w-[200px]">{noticeMessage}</span>
            <button
              type="button"
              onClick={() => setNoticeMessage(null)}
              className="text-xs font-semibold underline shrink-0 px-2 py-1"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Error Alert */}
        {errorMessage && (
          <div
            role="alert"
            className="glass-panel rounded-2xl px-5 py-3.5 border-red-500/40 bg-red-500/12 text-sm text-red-900 dark:text-red-200 flex flex-wrap items-center justify-between gap-3"
          >
            <span className="flex-1 min-w-[200px]">{errorMessage}</span>
            <div className="flex items-center gap-2 shrink-0">
              {(errorMessage.toLowerCase().includes("quota") ||
                errorMessage.toLowerCase().includes("static")) &&
                text.trim() &&
                isBrowserSpeechSupported() && (
                  <button
                    type="button"
                    onClick={() =>
                      playWithBrowserFallback([{ title: `${voice} · Browser Voice`, text: text.trim() }])
                    }
                    className="btn-glass text-xs"
                  >
                    Read with Browser Voice
                  </button>
                )}
              <button
                type="button"
                onClick={() => setErrorMessage(null)}
                className="text-xs font-semibold underline shrink-0 px-2 py-1"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Active Audio Player */}
        <GlassAudioPlayer
          clip={activeClip}
          isGenerating={isGenerating}
          browserSpeech={browserSpeech}
          onToggleBrowserSpeechPause={() => {
            if (browserSpeech.paused) {
              resumeBrowserSpeech();
            } else {
              pauseBrowserSpeech();
            }
          }}
          onStopBrowserSpeech={() => {
            stopBrowserSpeech();
            setBrowserSpeech({
              active: false,
              paused: false,
              title: "",
              subtitle: "",
              index: 0,
              total: 0,
            });
          }}
        />

        {/* Active Workspace View */}
        {activeTab === "assistant" && (
          <AIAssistantView
            messages={assistantMessages}
            onMessagesChange={setAssistantMessages}
            focusNonce={assistantFocusNonce}
            onAudioGenerated={(clip) => {
              setActiveClip(clip);
              setClips((prev) => [clip, ...prev].slice(0, 12));
            }}
            onPlayClip={(clip) => setActiveClip(clip)}
            onSpeakText={(targetText, title) => void synthesizeSpeech(targetText, title)}
            onNavigateTool={handleNavigateTool}
          />
        )}

        {activeTab === "audio" && (
          <AudioToolsView
            subTool={audioSubTool}
            onSubToolChange={setAudioSubTool}
            text={text}
            onTextChange={setText}
            voice={voice}
            onVoiceChange={setVoice}
            styleId={styleId}
            onStyleIdChange={setStyleId}
            toneId={toneId}
            onToneIdChange={setToneId}
            paceId={paceId}
            onPaceIdChange={setPaceId}
            language={language}
            onLanguageChange={setLanguage}
            customDirection={customDirection}
            onCustomDirectionChange={setCustomDirection}
            voiceDesign={voiceDesign}
            onVoiceDesignChange={setVoiceDesign}
            expressiveMode={expressiveMode}
            onExpressiveModeChange={setExpressiveMode}
            onGenerateSpeech={() => void synthesizeSpeech(text)}
            onPreviewVoice={(v) => void handlePreviewVoice(v)}
            previewingVoice={previewingVoice}
            isGenerating={isGenerating}
            clips={clips}
            onPlayClip={(clip) => setActiveClip(clip)}
            onDeleteClip={handleDeleteClip}
            slideChapters={slideChapters}
            batchProgress={batchProgress}
            onGenerateSlideChapters={(segments, includeHeadings) =>
              void handleGenerateSlideChapters(segments, includeHeadings)
            }
            dialogueSpeakers={dialogueSpeakers}
            onDialogueSpeakersChange={setDialogueSpeakers}
            dialogueLines={dialogueLines}
            onDialogueLinesChange={setDialogueLines}
            onGenerateDialogue={() => void handleGenerateDialogue()}
            onSpeakText={(targetText, title) => void synthesizeSpeech(targetText, title)}
          />
        )}

        {activeTab === "documents" && (
          <DocumentReaderView
            onSpeakText={(docText, title) => void synthesizeSpeech(docText, title)}
            onSendToEditor={(docScript) => {
              setText(docScript);
              setActiveTab("audio");
              setAudioSubTool("tts");
            }}
            isGeneratingAudio={isGenerating}
          />
        )}

        {activeTab === "tools" && (
          <QuickToolsView
            subTool={quickSubTool}
            onSubToolChange={setQuickSubTool}
            onReadAloud={(targetText, title) => void synthesizeSpeech(targetText, title)}
          />
        )}
      </main>
    </div>
  );
}
