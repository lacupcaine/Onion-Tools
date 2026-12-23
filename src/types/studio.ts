export type StudioTab = "assistant" | "audio" | "documents" | "tools";

export type AudioSubTool = "tts" | "dialogue" | "transcribe";

export type QuickSubTool = "image" | "data" | "text" | "crypto";

export type VoiceId = "Kore" | "Puck" | "Charon" | "Fenrir" | "Zephyr";

export interface VoiceProfile {
  id: VoiceId;
  name: string;
  register: string;
  character: string;
  bestFor: string;
  sampleLine: string;
}

export interface StyleOption {
  id: string;
  label: string;
  instruction: string;
}

export interface ToneOption {
  id: string;
  label: string;
  instruction: string;
}

export interface PaceOption {
  id: string;
  label: string;
  instruction: string;
}

export interface LanguageOption {
  code: string;
  label: string;
}

export interface DialogueLine {
  id: string;
  speaker: string;
  text: string;
  style: string;
}

export interface DialogueSpeakerConfig {
  speaker: string;
  voice: VoiceId;
}

export interface GeneratedClip {
  id: string;
  title: string;
  textPreview: string;
  voiceLabel: string;
  styleSummary: string;
  modelUsed: string;
  createdAt: string;
  audioUrl: string;
  fileName: string;
}

export interface DocumentStructuredItem {
  label: string;
  value: string;
  category: string;
}

export interface DocumentAnalysisData {
  documentTitle: string;
  documentType: string;
  executiveSummary: string;
  keyPoints: string[];
  structuredData: DocumentStructuredItem[];
  readAloudScript: string;
}

export interface DocumentQAItem {
  id: string;
  question: string;
  answer: string;
  askedAt: string;
}

export interface SlideChapterClip {
  id: string;
  index: number;
  title: string;
  fileSlug: string;
  textPreview: string;
  clip: GeneratedClip;
}

export interface AssistantChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  attachedFileName?: string;
  attachedFileSize?: number;
  toolUsed?: string | null;
  toolLabel?: string | null;
  audioClip?: GeneratedClip | null;
  document?: DocumentAnalysisData | null;
  textTitle?: string | null;
  textContent?: string | null;
  timestamp: string;
}
