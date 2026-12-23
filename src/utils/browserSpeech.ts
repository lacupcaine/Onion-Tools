export interface BrowserSpeechItem {
  title: string;
  text: string;
}

export interface BrowserSpeechOptions {
  language?: string;
  paceId?: string;
  toneId?: string;
  voiceId?: string;
  onItemStart?: (index: number, item: BrowserSpeechItem) => void;
  onStateChange?: (state: {
    active: boolean;
    paused: boolean;
    title: string;
    subtitle: string;
    index: number;
    total: number;
  }) => void;
  onComplete?: () => void;
  onError?: (message: string) => void;
}

let activeQueueToken = 0;

export function isBrowserSpeechSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
}

function paceToRate(paceId?: string): number {
  switch (paceId) {
    case "measured":
      return 0.88;
    case "brisk":
      return 1.15;
    case "expressive":
      return 1.02;
    default:
      return 1.0;
  }
}

function toneToPitch(toneId?: string): number {
  switch (toneId) {
    case "authoritative":
    case "suspenseful":
      return 0.92;
    case "energetic":
    case "cheerful":
      return 1.1;
    case "calm":
    case "reflective":
      return 0.96;
    default:
      return 1.0;
  }
}

function stripVocalCues(text: string): string {
  return text
    .replace(/<(breath|laugh|gasp)>/gi, " ")
    .replace(/\|([^|]+)\|/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function pickBrowserVoice(
  voices: SpeechSynthesisVoice[],
  language?: string,
  voiceId?: string,
): SpeechSynthesisVoice | null {
  if (voices.length === 0) return null;

  const targetLang = (language || "en-US").toLowerCase();
  const baseLang = targetLang.split("-")[0];

  const langMatches = voices.filter((v) => v.lang.toLowerCase() === targetLang);
  const pool =
    langMatches.length > 0
      ? langMatches
      : voices.filter((v) => v.lang.toLowerCase().startsWith(baseLang));
  const candidates = pool.length > 0 ? pool : voices;

  // Prefer natural/neural/enhanced voices when available, and match register loosely
  const preferFemale = voiceId === "Kore" || voiceId === "Zephyr";
  const preferMale = voiceId === "Charon" || voiceId === "Fenrir" || voiceId === "Puck";

  const scored = candidates.map((v) => {
    const name = v.name.toLowerCase();
    let score = 0;
    if (name.includes("natural") || name.includes("neural") || name.includes("premium") || name.includes("enhanced")) {
      score += 4;
    }
    if (name.includes("google")) score += 2;
    if (v.localService) score += 1;
    if (preferFemale && /(female|samantha|aria|jenny|zira|karen|moira|victoria|ava|allison)/i.test(name)) {
      score += 2;
    }
    if (preferMale && /(male|daniel|david|guy|mark|alex|fred|tom|arthur|oliver|ryan)/i.test(name)) {
      score += 2;
    }
    return { v, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.v ?? candidates[0];
}

export function stopBrowserSpeech() {
  activeQueueToken += 1;
  if (isBrowserSpeechSupported()) {
    window.speechSynthesis.cancel();
  }
}

export function pauseBrowserSpeech() {
  if (isBrowserSpeechSupported() && window.speechSynthesis.speaking) {
    window.speechSynthesis.pause();
  }
}

export function resumeBrowserSpeech() {
  if (isBrowserSpeechSupported() && window.speechSynthesis.paused) {
    window.speechSynthesis.resume();
  }
}

export function speakItemsWithBrowserVoice(
  items: BrowserSpeechItem[],
  options: BrowserSpeechOptions = {},
) {
  if (!isBrowserSpeechSupported()) {
    options.onError?.("Browser speech synthesis is not supported on this device.");
    return;
  }

  const validItems = items
    .map((item) => ({ title: item.title, text: stripVocalCues(item.text) }))
    .filter((item) => item.text.length > 0);

  if (validItems.length === 0) return;

  stopBrowserSpeech();
  const token = activeQueueToken;
  const synth = window.speechSynthesis;
  const rate = paceToRate(options.paceId);
  const pitch = toneToPitch(options.toneId);
  const voice = pickBrowserVoice(synth.getVoices(), options.language, options.voiceId);

  const speakIndex = (idx: number) => {
    if (token !== activeQueueToken) return;
    if (idx >= validItems.length) {
      options.onStateChange?.({
        active: false,
        paused: false,
        title: "",
        subtitle: "",
        index: 0,
        total: 0,
      });
      options.onComplete?.();
      return;
    }

    const item = validItems[idx];
    const utterance = new SpeechSynthesisUtterance(item.text);
    utterance.lang = options.language || "en-US";
    utterance.rate = rate;
    utterance.pitch = pitch;
    if (voice) {
      utterance.voice = voice;
    }

    utterance.onstart = () => {
      if (token !== activeQueueToken) return;
      options.onItemStart?.(idx, item);
      options.onStateChange?.({
        active: true,
        paused: false,
        title: item.title,
        subtitle:
          validItems.length > 1
            ? `Browser Voice · Chapter ${idx + 1} of ${validItems.length}`
            : `Browser Voice · ${voice?.name || options.language || "System Default"}`,
        index: idx,
        total: validItems.length,
      });
    };

    utterance.onpause = () => {
      if (token !== activeQueueToken) return;
      options.onStateChange?.({
        active: true,
        paused: true,
        title: item.title,
        subtitle:
          validItems.length > 1
            ? `Paused · Chapter ${idx + 1} of ${validItems.length}`
            : "Browser Voice · Paused",
        index: idx,
        total: validItems.length,
      });
    };

    utterance.onresume = () => {
      if (token !== activeQueueToken) return;
      options.onStateChange?.({
        active: true,
        paused: false,
        title: item.title,
        subtitle:
          validItems.length > 1
            ? `Browser Voice · Chapter ${idx + 1} of ${validItems.length}`
            : `Browser Voice · ${voice?.name || options.language || "System Default"}`,
        index: idx,
        total: validItems.length,
      });
    };

    utterance.onend = () => {
      if (token !== activeQueueToken) return;
      speakIndex(idx + 1);
    };

    utterance.onerror = (event) => {
      if (token !== activeQueueToken) return;
      if (event.error === "canceled" || event.error === "interrupted") return;
      options.onStateChange?.({
        active: false,
        paused: false,
        title: "",
        subtitle: "",
        index: 0,
        total: 0,
      });
      options.onError?.("Browser speech playback failed on this device.");
    };

    synth.speak(utterance);
  };

  speakIndex(0);
}
