export interface ParsedChapterSegment {
  id: string;
  index: number;
  title: string;
  text: string;
  fileSlug: string;
}

const KEYWORD_GROUP = "(?:Chapter|Slide|Part|Section|Module|Lesson|Unit|Scene|Episode)";

const XML_TAG_REGEX = /<(chapter|slide|part|section)(?:\s+(?:title|name)=["']([^"']+)["']|\s+([^>]*))?>/gi;
const XML_CLOSE_TAG_REGEX = /<\/(?:chapter|slide|part|section)\s*>/gi;

const BRACKET_TAG_REGEX = new RegExp(
  `\\[(${KEYWORD_GROUP}\\b[^\\]]*)\\]`,
  "gi",
);

const MARKDOWN_HEADING_REGEX = new RegExp(
  `(?:^|\\r?\\n)#{1,4}\\s+(${KEYWORD_GROUP}\\b[^\\r\\n]*)`,
  "gi",
);

const INLINE_HEADING_REGEX = new RegExp(
  `(^|[\\s.!?])(${KEYWORD_GROUP}\\s+(?:\\d+|One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten|Eleven|Twelve|Thirteen|Fourteen|Fifteen|Sixteen|Seventeen|Eighteen|Nineteen|Twenty|[IVXLCDM]+))(?:\\s*[:\\-–—]\\s*|\\s*\\r?\\n)`,
  "gi",
);

const DIVIDER_REGEX = /\r?\n\s*(?:---|===)\s*\r?\n/;

function slugifyTitle(title: string, order: number): string {
  const clean = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const prefix = String(order).padStart(2, "0");
  return `${prefix}-${clean || `slide-${order}`}`;
}

function cleanSegmentBody(rawBody: string): string {
  return rawBody
    .replace(XML_CLOSE_TAG_REGEX, "")
    .replace(/^\s*[:\-–—]\s*/, "")
    .trim();
}

function capitalizeWord(word: string): string {
  if (!word) return "";
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

interface RawMatch {
  fullStart: number;
  contentStart: number;
  title: string;
  priority: number;
}

export function parseChaptersOrSlides(rawText: string): ParsedChapterSegment[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  const candidates: RawMatch[] = [];

  // 1. XML-style tags: <chapter title="Intro">, <slide>, <section name="...">
  XML_TAG_REGEX.lastIndex = 0;
  let xmlMatch: RegExpExecArray | null;
  let xmlIndex = 0;
  while ((xmlMatch = XML_TAG_REGEX.exec(trimmed)) !== null) {
    xmlIndex += 1;
    const tagType = capitalizeWord(xmlMatch[1]);
    const attrTitle = (xmlMatch[2] || xmlMatch[3] || "").trim().replace(/^["']|["']$/g, "");
    const title = attrTitle || `${tagType} ${xmlIndex}`;
    candidates.push({
      fullStart: xmlMatch.index,
      contentStart: xmlMatch.index + xmlMatch[0].length,
      title,
      priority: 1,
    });
  }

  // 2. Bracket tags: [Chapter 1], [Slide Two: Overview], [Part 1]
  BRACKET_TAG_REGEX.lastIndex = 0;
  let bracketMatch: RegExpExecArray | null;
  while ((bracketMatch = BRACKET_TAG_REGEX.exec(trimmed)) !== null) {
    candidates.push({
      fullStart: bracketMatch.index,
      contentStart: bracketMatch.index + bracketMatch[0].length,
      title: bracketMatch[1].trim().replace(/\s+/g, " "),
      priority: 2,
    });
  }

  // 3. Markdown headings: # Chapter 1, ## Slide 2: Summary
  MARKDOWN_HEADING_REGEX.lastIndex = 0;
  let mdMatch: RegExpExecArray | null;
  while ((mdMatch = MARKDOWN_HEADING_REGEX.exec(trimmed)) !== null) {
    const leadingNewlineLen = mdMatch[0].startsWith("\r\n")
      ? 2
      : mdMatch[0].startsWith("\n")
        ? 1
        : 0;
    candidates.push({
      fullStart: mdMatch.index + leadingNewlineLen,
      contentStart: mdMatch.index + mdMatch[0].length,
      title: mdMatch[1].trim().replace(/\s+/g, " "),
      priority: 3,
    });
  }

  // 4. Inline or plain-line headings: Chapter One: ..., Slide 2: ...
  INLINE_HEADING_REGEX.lastIndex = 0;
  let inlineMatch: RegExpExecArray | null;
  while ((inlineMatch = INLINE_HEADING_REGEX.exec(trimmed)) !== null) {
    const boundaryLen = inlineMatch[1].length;
    candidates.push({
      fullStart: inlineMatch.index + boundaryLen,
      contentStart: inlineMatch.index + inlineMatch[0].length,
      title: inlineMatch[2].trim().replace(/\s+/g, " "),
      priority: 4,
    });
  }

  // Sort by start position, then highest priority (lowest number)
  candidates.sort((a, b) => a.fullStart - b.fullStart || a.priority - b.priority);

  // Deduplicate overlapping matches
  const matches: RawMatch[] = [];
  for (const cand of candidates) {
    const prev = matches[matches.length - 1];
    if (!prev || cand.fullStart >= prev.contentStart) {
      matches.push(cand);
    }
  }

  if (matches.length >= 1) {
    const segments: ParsedChapterSegment[] = [];

    const preamble = cleanSegmentBody(trimmed.slice(0, matches[0].fullStart));
    if (preamble) {
      segments.push({
        id: "seg-0",
        index: 0,
        title: "Introduction",
        text: preamble,
        fileSlug: slugifyTitle("Introduction", 0),
      });
    }

    for (let i = 0; i < matches.length; i++) {
      const current = matches[i];
      const nextStart = i + 1 < matches.length ? matches[i + 1].fullStart : trimmed.length;
      const body = cleanSegmentBody(trimmed.slice(current.contentStart, nextStart));
      const order = segments.length + 1;
      segments.push({
        id: `seg-${order}`,
        index: order,
        title: current.title,
        text: body || current.title,
        fileSlug: slugifyTitle(current.title, order),
      });
    }

    return segments;
  }

  // 5. Fall back to --- or === slide dividers
  if (DIVIDER_REGEX.test(trimmed)) {
    const parts = trimmed
      .split(DIVIDER_REGEX)
      .map((p) => cleanSegmentBody(p))
      .filter(Boolean);
    if (parts.length > 1) {
      return parts.map((part, idx) => {
        const order = idx + 1;
        const title = `Slide ${order}`;
        return {
          id: `seg-${order}`,
          index: order,
          title,
          text: part,
          fileSlug: slugifyTitle(title, order),
        };
      });
    }
  }

  // 6. Single fallback segment
  return [
    {
      id: "seg-1",
      index: 1,
      title: "Slide 1",
      text: cleanSegmentBody(trimmed),
      fileSlug: slugifyTitle("Slide 1", 1),
    },
  ];
}

export function hasMultipleChaptersOrSlides(rawText: string): boolean {
  return parseChaptersOrSlides(rawText).length > 1;
}
