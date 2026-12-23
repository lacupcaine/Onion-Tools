import { ArrowRight, FileText, Send, Upload, Volume2 } from "lucide-react";
import { useRef, useState } from "react";
import type { DocumentAnalysisData, DocumentQAItem } from "../types/studio";
import { apiUrl, parseApiJson } from "../utils/api";
import { formatBytes } from "../utils/audio";

interface DocumentReaderViewProps {
  onSpeakText: (text: string, title: string) => void;
  onSendToEditor: (text: string) => void;
  isGeneratingAudio: boolean;
}

const ACCEPTED_EXTENSIONS = ".pdf,.docx,.xlsx,.pptx";

export function DocumentReaderView({
  onSpeakText,
  onSendToEditor,
  isGeneratingAudio,
}: DocumentReaderViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<DocumentAnalysisData | null>(null);

  const [question, setQuestion] = useState("");
  const [isAsking, setIsAsking] = useState(false);
  const [qaHistory, setQaHistory] = useState<DocumentQAItem[]>([]);

  const handleFileSelected = async (file: File) => {
    const ext = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
    if (![".pdf", ".docx", ".xlsx", ".pptx"].includes(ext)) {
      setAnalysisError("Unsupported file format. Please upload a .pdf, .docx, .xlsx, or .pptx file.");
      return;
    }

    setSelectedFile(file);
    setAnalysis(null);
    setQaHistory([]);
    setAnalysisError(null);
    setIsAnalyzing(true);

    try {
      const formData = new FormData();
      formData.append("file", file);

      const response = await fetch(apiUrl("/api/documents/analyze"), {
        method: "POST",
        body: formData,
      });

      const payload = await parseApiJson<{ analysis: DocumentAnalysisData }>(
        response,
        "Failed to analyze uploaded document.",
      );

      setAnalysis(payload.analysis as DocumentAnalysisData);
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : "Document analysis failed.");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleFileSelected(file);
    }
  };

  const handleAskQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile || !question.trim() || isAsking) return;

    const currentQ = question.trim();
    setIsAsking(true);
    setAnalysisError(null);

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);
      formData.append("question", currentQ);

      const response = await fetch(apiUrl("/api/documents/ask"), {
        method: "POST",
        body: formData,
      });

      const payload = await parseApiJson<{ answer: string }>(
        response,
        "Failed to answer question.",
      );

      setQaHistory((prev) => [
        {
          id: `${Date.now()}`,
          question: currentQ,
          answer: payload.answer,
          askedAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
        ...prev,
      ]);
      setQuestion("");
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : "Could not answer document question.");
    } finally {
      setIsAsking(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
      {/* Left: Upload & Document Q&A */}
      <div className="lg:col-span-5 glass-panel rounded-[24px] p-6 flex flex-col gap-6">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Document Reader
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            Upload a PDF, Word, Excel, or PowerPoint file to extract key points, structured data, and spoken narration.
          </p>
        </div>

        {/* Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`rounded-2xl border-2 border-dashed p-6 text-center transition-colors ${
            isDragging
              ? "border-blue-600 bg-blue-600/10 dark:border-blue-400 dark:bg-blue-400/10"
              : "border-slate-900/15 dark:border-white/15 glass-surface"
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept={ACCEPTED_EXTENSIONS}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleFileSelected(file);
            }}
            className="hidden"
          />

          <div className="mx-auto h-11 w-11 rounded-xl bg-blue-700/10 dark:bg-blue-400/15 text-blue-700 dark:text-blue-400 flex items-center justify-center mb-3">
            <Upload className="h-5 w-5" />
          </div>

          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            Drop a file here, or browse from your device
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono">
            .pdf · .docx · .xlsx · .pptx · Max 25 MB
          </p>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isAnalyzing}
            className="btn-primary mt-4"
          >
            <FileText className="h-3.5 w-3.5" />
            <span>
              {isAnalyzing ? "Analyzing Document..." : selectedFile ? "Choose Another File" : "Select Document"}
            </span>
          </button>
        </div>

        {selectedFile && (
          <div className="flex items-center gap-3 pt-2 border-t border-slate-900/10 dark:border-white/10">
            <FileText className="h-4 w-4 text-blue-700 dark:text-blue-400 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                {selectedFile.name}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                {formatBytes(selectedFile.size)}
              </p>
            </div>
          </div>
        )}

        {analysisError && (
          <div
            role="alert"
            className="rounded-xl bg-red-600/10 border border-red-600/25 px-4 py-3 text-xs text-red-700 dark:text-red-300"
          >
            {analysisError}
          </div>
        )}

        {/* Grounded Document Q&A */}
        <div className="pt-4 border-t border-slate-900/10 dark:border-white/10 flex flex-col gap-3 mt-auto">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Ask About This File
          </h2>
          <form onSubmit={handleAskQuestion} className="flex items-center gap-2">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              disabled={!selectedFile || isAnalyzing || isAsking}
              placeholder={selectedFile ? "Ask a question grounded in this document..." : "Upload a document first"}
              className="flex-1 min-w-0 min-h-[40px] rounded-xl glass-input px-3.5 py-2 text-base sm:text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/40 disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={!selectedFile || !question.trim() || isAsking || isAnalyzing}
              aria-label="Ask document question"
              className="btn-primary px-3"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>

          {qaHistory.length > 0 && (
            <div className="divide-y divide-slate-900/10 dark:divide-white/10 mt-1">
              {qaHistory.map((item) => (
                <div key={item.id} className="py-3 flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {item.question}
                    </p>
                    <span className="text-[11px] font-mono text-slate-400 shrink-0">{item.askedAt}</span>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                    {item.answer}
                  </p>
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => onSpeakText(item.answer, `Answer: ${item.question}`)}
                      disabled={isGeneratingAudio}
                      className="btn-glass"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                      <span>Read Answer Aloud</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Right: Structured Analysis & Narration Output */}
      <div className="lg:col-span-7 glass-panel rounded-[24px] p-6 flex flex-col gap-6 min-h-[420px]">
        {isAnalyzing ? (
          <div className="flex flex-col gap-4 py-8">
            <div className="h-6 w-2/5 rounded-lg bg-slate-900/10 dark:bg-white/10 animate-pulse" />
            <div className="h-20 w-full rounded-xl bg-slate-900/8 dark:bg-white/8 animate-pulse" />
            <div className="h-32 w-full rounded-xl bg-slate-900/8 dark:bg-white/8 animate-pulse" />
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
              Reading document structure...
            </p>
          </div>
        ) : analysis ? (
          <>
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {analysis.documentType} · Grounded Extraction
                </p>
                <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {analysis.documentTitle}
                </h2>
              </div>

              <button
                type="button"
                onClick={() => onSpeakText(analysis.executiveSummary, `${analysis.documentTitle} Summary`)}
                disabled={isGeneratingAudio}
                className="btn-glass"
              >
                <Volume2 className="h-3.5 w-3.5" />
                <span>Read Summary Aloud</span>
              </button>
            </div>

            <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
              {analysis.executiveSummary}
            </p>

            {/* Key Points */}
            <div className="pt-4 border-t border-slate-900/10 dark:border-white/10 flex flex-col gap-2.5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Key Points
              </h3>
              <ul className="space-y-2">
                {analysis.keyPoints.map((point, idx) => (
                  <li key={idx} className="flex items-start gap-3 text-sm text-slate-700 dark:text-slate-300">
                    <span className="font-mono text-xs text-slate-400 mt-1 shrink-0">
                      {String(idx + 1).padStart(2, "0")}.
                    </span>
                    <span className="leading-relaxed">{point}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Structured Data Table */}
            {analysis.structuredData.length > 0 && (
              <div className="pt-4 border-t border-slate-900/10 dark:border-white/10 flex flex-col gap-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Extracted Structured Data
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[420px] text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-900/10 dark:border-white/10 text-xs text-slate-500 dark:text-slate-400">
                        <th className="py-2 pr-4 font-medium">Field</th>
                        <th className="py-2 pr-4 font-medium">Category</th>
                        <th className="py-2 font-medium text-right">Value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-900/8 dark:divide-white/8 text-xs">
                      {analysis.structuredData.map((row, idx) => (
                        <tr key={idx}>
                          <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-slate-100">
                            {row.label}
                          </td>
                          <td className="py-2.5 pr-4 text-slate-500 dark:text-slate-400">
                            {row.category}
                          </td>
                          <td className="py-2.5 text-right font-mono text-slate-800 dark:text-slate-200">
                            {row.value}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Read-Aloud Script */}
            <div className="pt-4 border-t border-slate-900/10 dark:border-white/10 flex flex-col gap-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Prepared Spoken Narration
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Formatted cleanly for natural voice synthesis without markdown artifacts.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onSendToEditor(analysis.readAloudScript)}
                    className="btn-glass"
                  >
                    <span>Edit in Studio</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onSpeakText(analysis.readAloudScript, analysis.documentTitle)}
                    disabled={isGeneratingAudio}
                    className="btn-primary"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                    <span>Read Script Aloud</span>
                  </button>
                </div>
              </div>

              <div className="rounded-2xl glass-input p-4 text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                {analysis.readAloudScript}
              </div>
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-center py-14 px-6">
            <div className="h-12 w-12 rounded-2xl glass-surface flex items-center justify-center text-blue-700 dark:text-blue-400 mb-4">
              <FileText className="h-5 w-5" />
            </div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              No Document Analyzed Yet
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mt-1.5 leading-relaxed">
              Upload a PDF report, Word document, Excel workbook, or PowerPoint deck on the left to extract structured insights and convert them directly into expressive audio.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
