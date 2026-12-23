import type {
  DialogueLine,
  DialogueSpeakerConfig,
  LanguageOption,
  PaceOption,
  StyleOption,
  ToneOption,
  VoiceProfile,
} from "../types/studio";

export const VOICE_PROFILES: VoiceProfile[] = [
  {
    id: "Kore",
    name: "Kore",
    register: "Clear Alto",
    character: "Balanced, articulate, composed",
    bestFor: "Document briefings, explainers, editorial articles",
    sampleLine: "Good morning. Here is today's concise briefing, distilled into clear takeaways.",
  },
  {
    id: "Puck",
    name: "Puck",
    register: "Bright Tenor",
    character: "Energetic, expressive, conversational",
    bestFor: "Podcast intros, product launches, lively dialogue",
    sampleLine: "Welcome back! Wait until you hear how natural this new voice engine sounds.",
  },
  {
    id: "Charon",
    name: "Charon",
    register: "Deep Baritone",
    character: "Resonant, grounded, authoritative",
    bestFor: "Documentaries, trailers, executive announcements",
    sampleLine: "Beneath the frozen surface lies an acoustic landscape waiting to be heard.",
  },
  {
    id: "Fenrir",
    name: "Fenrir",
    register: "Warm Baritone",
    character: "Textured, steady, reassuring",
    bestFor: "Audiobooks, narrative essays, guided reflection",
    sampleLine: "Take a slow breath, let the noise settle, and listen to the story unfold.",
  },
  {
    id: "Zephyr",
    name: "Zephyr",
    register: "Light Soprano",
    character: "Airy, nimble, approachable",
    bestFor: "Interactive assistants, tutorials, wellness scripts",
    sampleLine: "Step one is effortless: drop in your notes, choose a tone, and press play.",
  },
];

export const STYLE_OPTIONS: StyleOption[] = [
  { id: "natural", label: "Natural Reader", instruction: "Natural, clear studio reading" },
  { id: "news", label: "News Anchor", instruction: "Crisp, broadcast news anchor delivery" },
  { id: "storyteller", label: "Storyteller", instruction: "Immersive literary storyteller with vivid inflection" },
  { id: "podcast", label: "Podcast Host", instruction: "Engaging, conversational podcast host" },
  { id: "documentary", label: "Documentary", instruction: "Cinematic documentary narrator" },
  { id: "audiobook", label: "Audiobook", instruction: "Measured, intimate audiobook narration" },
  { id: "explainer", label: "Technical Explainer", instruction: "Clear, structured instructional explainer" },
  { id: "meditation", label: "Calm Guide", instruction: "Soft, soothing mindfulness and meditation guide" },
  { id: "dramatic", label: "Dramatic Stage", instruction: "Theatrical dramatic reading with rich emphasis" },
  { id: "whisper", label: "Close Whisper", instruction: "Soft, close-mic whispered delivery" },
];

export const TONE_OPTIONS: ToneOption[] = [
  { id: "warm", label: "Warm & Friendly", instruction: "warm, welcoming, and approachable" },
  { id: "calm", label: "Calm & Composed", instruction: "calm, unhurried, and steady" },
  { id: "energetic", label: "Energetic & Upbeat", instruction: "upbeat, enthusiastic, and lively" },
  { id: "authoritative", label: "Authoritative", instruction: "confident, decisive, and poised" },
  { id: "empathetic", label: "Empathetic", instruction: "gentle, compassionate, and sincere" },
  { id: "suspenseful", label: "Suspenseful", instruction: "tense, intriguing, and atmospheric" },
  { id: "cheerful", label: "Cheerful", instruction: "bright, smiling, and optimistic" },
  { id: "reflective", label: "Reflective", instruction: "thoughtful, understated, and nuanced" },
];

export const PACE_OPTIONS: PaceOption[] = [
  { id: "measured", label: "Measured", instruction: "slow, deliberate pacing with clear pauses" },
  { id: "balanced", label: "Balanced", instruction: "natural conversational pacing" },
  { id: "brisk", label: "Brisk", instruction: "crisp, brisk pacing with tight transitions" },
  { id: "expressive", label: "Expressive", instruction: "dynamic pacing with dramatic pauses for emphasis" },
];

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  { code: "en-US", label: "English (US)" },
  { code: "en-GB", label: "English (UK)" },
  { code: "es-ES", label: "Spanish" },
  { code: "fr-FR", label: "French" },
  { code: "de-DE", label: "German" },
  { code: "pt-BR", label: "Portuguese (BR)" },
  { code: "ja-JP", label: "Japanese" },
  { code: "ko-KR", label: "Korean" },
  { code: "hi-IN", label: "Hindi" },
  { code: "zh-CN", label: "Mandarin Chinese" },
];

export interface ScriptPreset {
  id: string;
  label: string;
  styleId: string;
  toneId: string;
  paceId: string;
  voiceId: VoiceProfile["id"];
  expressiveMode: boolean;
  text: string;
}

export const SCRIPT_PRESETS: ScriptPreset[] = [
  {
    id: "briefing",
    label: "Morning Briefing",
    styleId: "news",
    toneId: "authoritative",
    paceId: "brisk",
    voiceId: "Kore",
    expressiveMode: false,
    text: "Good morning. Global renewable energy capacity grew at its fastest pace on record this quarter, driven by grid-scale battery deployments across Europe and North America. Analysts note that storage costs have fallen twenty-two percent year over year.",
  },
  {
    id: "story",
    label: "Coastal Novel",
    styleId: "storyteller",
    toneId: "reflective",
    paceId: "measured",
    voiceId: "Fenrir",
    expressiveMode: true,
    text: "The lighthouse keeper wiped salt spray from the brass lens and looked out across the winter channel. <breath> Out beyond the breakwater, a single lantern blinked twice through the fog, answering a signal nobody had sent in thirty years.",
  },
  {
    id: "launch",
    label: "Product Keynote",
    styleId: "podcast",
    toneId: "energetic",
    paceId: "expressive",
    voiceId: "Puck",
    expressiveMode: true,
    text: "What if reading a forty-page quarterly report felt less like homework and more like listening to your sharpest colleague break it down over coffee? <laugh> Today, we are introducing instant voice studio narration for every document you open.",
  },
  {
    id: "calm",
    label: "Mindful Reset",
    styleId: "meditation",
    toneId: "calm",
    paceId: "measured",
    voiceId: "Zephyr",
    expressiveMode: true,
    text: "Let your shoulders drop away from your ears. <breath> Notice the quiet rhythm of your breathing, in through the nose for four counts, and slowly back out, letting the rest of the afternoon wait.",
  },
];

export interface DialogueTemplate {
  id: string;
  label: string;
  speakers: [DialogueSpeakerConfig, DialogueSpeakerConfig];
  lines: Omit<DialogueLine, "id">[];
}

export const DIALOGUE_TEMPLATES: DialogueTemplate[] = [
  {
    id: "podcast",
    label: "Tech Podcast Intro",
    speakers: [
      { speaker: "Alex", voice: "Puck" },
      { speaker: "Maya", voice: "Kore" },
    ],
    lines: [
      {
        speaker: "Alex",
        text: "Welcome back to Signal & Glass! <breath> Today we are unpacking how expressive speech synthesis actually captures conversational rhythm.",
        style: "Enthusiastic, bright podcast host",
      },
      {
        speaker: "Maya",
        text: "That's right, |yeah| it is no longer just flat sentence reading—pacing, vocal breath, and backchanneling change everything.",
        style: "Curious, articulate co-host",
      },
      {
        speaker: "Alex",
        text: "|mhm| Wait until listeners hear how effortlessly two voices trade cues in real time. <laugh> Let's dive right in.",
        style: "Warm, amused co-host",
      },
    ],
  },
  {
    id: "mystery",
    label: "Audio Drama Scene",
    speakers: [
      { speaker: "Inspector Vance", voice: "Charon" },
      { speaker: "Clara", voice: "Zephyr" },
    ],
    lines: [
      {
        speaker: "Inspector Vance",
        text: "The archive vault was locked from the inside, Clara. Yet the ledger on the desk is still warm.",
        style: "Low, measured, investigative detective",
      },
      {
        speaker: "Clara",
        text: "<gasp> Wait—that means whoever took the blueprints hasn't left the building yet.",
        style: "Startled, urgent, hushed whisper",
      },
    ],
  },
];

export const VOCAL_CUES = [
  { token: "<breath>", label: "Breath" },
  { token: "<laugh>", label: "Laugh" },
  { token: "<gasp>", label: "Gasp" },
  { token: "|yeah|", label: "|yeah|" },
  { token: "|mhm|", label: "|mhm|" },
];
