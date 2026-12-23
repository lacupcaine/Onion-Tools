import { Plus, Trash2, Users, Volume2 } from "lucide-react";
import { DIALOGUE_TEMPLATES, VOCAL_CUES, VOICE_PROFILES } from "../data/presets";
import type { DialogueLine, DialogueSpeakerConfig, VoiceId } from "../types/studio";

interface DialogueStudioViewProps {
  speakers: [DialogueSpeakerConfig, DialogueSpeakerConfig];
  onSpeakersChange: (speakers: [DialogueSpeakerConfig, DialogueSpeakerConfig]) => void;
  lines: DialogueLine[];
  onLinesChange: (lines: DialogueLine[]) => void;
  onGenerateDialogue: () => void;
  isGenerating: boolean;
}

export function DialogueStudioView({
  speakers,
  onSpeakersChange,
  lines,
  onLinesChange,
  onGenerateDialogue,
  isGenerating,
}: DialogueStudioViewProps) {
  const updateSpeaker = (index: 0 | 1, patch: Partial<DialogueSpeakerConfig>) => {
    const oldName = speakers[index].speaker;
    const nextSpeakers: [DialogueSpeakerConfig, DialogueSpeakerConfig] = [
      index === 0 ? { ...speakers[0], ...patch } : speakers[0],
      index === 1 ? { ...speakers[1], ...patch } : speakers[1],
    ];
    onSpeakersChange(nextSpeakers);

    if (patch.speaker && patch.speaker !== oldName) {
      onLinesChange(
        lines.map((line) => (line.speaker === oldName ? { ...line, speaker: patch.speaker! } : line)),
      );
    }
  };

  const updateLine = (id: string, patch: Partial<DialogueLine>) => {
    onLinesChange(lines.map((line) => (line.id === id ? { ...line, ...patch } : line)));
  };

  const addLine = () => {
    const lastSpeaker = lines[lines.length - 1]?.speaker;
    const nextSpeaker = lastSpeaker === speakers[0].speaker ? speakers[1].speaker : speakers[0].speaker;
    onLinesChange([
      ...lines,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        speaker: nextSpeaker,
        text: "",
        style: "Natural conversational delivery",
      },
    ]);
  };

  const removeLine = (id: string) => {
    if (lines.length <= 1) return;
    onLinesChange(lines.filter((l) => l.id !== id));
  };

  const loadTemplate = (templateId: string) => {
    const tpl = DIALOGUE_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    onSpeakersChange([
      { ...tpl.speakers[0] },
      { ...tpl.speakers[1] },
    ]);
    onLinesChange(
      tpl.lines.map((line, i) => ({
        id: `tpl-${Date.now()}-${i}`,
        ...line,
      })),
    );
  };

  const appendCueToLine = (lineId: string, token: string) => {
    const target = lines.find((l) => l.id === lineId);
    if (!target) return;
    const nextText = target.text.trim() ? `${target.text.trim()} ${token}` : token;
    updateLine(lineId, { text: nextText });
  };

  const hasSpokenText = lines.some((l) => l.text.trim().length > 0);

  return (
    <div className="glass-panel rounded-[24px] p-6 flex flex-col gap-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Two-Speaker Dialogue Script
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-0.5">
            Direct dual-speaker conversations with distinct voices, per-line styles, and vocal bursts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {DIALOGUE_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => loadTemplate(tpl.id)}
              className="btn-glass"
            >
              <span>{tpl.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Speaker Cast Configuration */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4 border-t border-slate-900/10 dark:border-white/10">
        {([0, 1] as const).map((idx) => (
          <div key={idx} className="glass-surface rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="flex items-center gap-2 shrink-0 text-xs font-semibold text-slate-600 dark:text-slate-300">
              <Users className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
              <span>Speaker {idx + 1}</span>
            </div>
            <input
              type="text"
              value={speakers[idx].speaker}
              onChange={(e) => updateSpeaker(idx, { speaker: e.target.value })}
              placeholder={`Speaker ${idx + 1} name`}
              aria-label={`Speaker ${idx + 1} name`}
              className="w-full sm:flex-1 rounded-xl glass-input px-3 py-2 text-base sm:text-sm font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/40"
            />
            <select
              value={speakers[idx].voice}
              onChange={(e) => updateSpeaker(idx, { voice: e.target.value as VoiceId })}
              aria-label={`Speaker ${idx + 1} voice`}
              className="w-full sm:w-auto rounded-xl glass-input px-3 py-2 text-base sm:text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/40"
            >
              {VOICE_PROFILES.map((v) => (
                <option key={v.id} value={v.id} className="bg-white dark:bg-slate-900">
                  {v.name} ({v.register})
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>

      {/* Script Lines */}
      <div className="divide-y divide-slate-900/10 dark:divide-white/10">
        {lines.map((line, index) => (
          <div key={line.id} className="py-5 first:pt-2 flex flex-col gap-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400 w-6">
                  {String(index + 1).padStart(2, "0")}.
                </span>
                <div className="flex items-center gap-1 p-1 rounded-xl glass-surface">
                  {speakers.map((sp) => {
                    const active = line.speaker === sp.speaker;
                    return (
                      <button
                        key={sp.speaker}
                        type="button"
                        onClick={() => updateLine(line.id, { speaker: sp.speaker })}
                        className={`px-3 min-h-[34px] py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? "bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950"
                            : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                        }`}
                      >
                        {sp.speaker || "Unnamed"}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center gap-2 w-full sm:flex-1 sm:max-w-md">
                <input
                  type="text"
                  value={line.style}
                  onChange={(e) => updateLine(line.id, { style: e.target.value })}
                  placeholder="Line style/tone (e.g. Curious, hushed whisper)"
                  aria-label="Line delivery style"
                  className="w-full rounded-xl glass-input px-3 py-2 text-base sm:text-xs text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/40"
                />
                <button
                  type="button"
                  onClick={() => removeLine(line.id)}
                  disabled={lines.length <= 1}
                  aria-label="Delete dialogue line"
                  className="min-h-[38px] min-w-[38px] rounded-xl text-slate-400 hover:text-red-600 dark:hover:text-red-400 disabled:opacity-30 flex items-center justify-center transition-colors shrink-0"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>

            <textarea
              value={line.text}
              onChange={(e) => updateLine(line.id, { text: e.target.value })}
              rows={2}
              placeholder={`What does ${line.speaker} say?`}
              className="w-full rounded-2xl glass-input px-4 py-2.5 text-base sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/40"
            />

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-slate-500 dark:text-slate-400 mr-1">Insert cue:</span>
              {VOCAL_CUES.map((cue) => (
                <button
                  key={cue.token}
                  type="button"
                  onClick={() => appendCueToLine(line.id, cue.token)}
                  className="px-2.5 py-1 rounded-lg glass-surface text-xs font-mono text-slate-700 dark:text-slate-300 hover:bg-white/75 dark:hover:bg-slate-700/60 transition-colors"
                >
                  {cue.label}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Footer Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-4 border-t border-slate-900/10 dark:border-white/10">
        <button
          type="button"
          onClick={addLine}
          className="btn-glass w-full sm:w-auto"
        >
          <Plus className="h-4 w-4" />
          <span>Add Dialogue Line</span>
        </button>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 sm:gap-4">
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 text-center sm:text-left">
            {lines.length} turns
          </span>
          <button
            type="button"
            onClick={onGenerateDialogue}
            disabled={isGenerating || !hasSpokenText}
            className="btn-primary px-6 py-2.5 text-sm"
          >
            <Volume2 className="h-4 w-4" />
            <span>{isGenerating ? "Synthesizing..." : "Generate Dialogue Audio"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
