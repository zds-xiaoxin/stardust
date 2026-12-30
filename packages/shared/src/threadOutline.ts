/**
 * The thread outline behind the message dial: one entry per message a person typed, with
 * what agents and tasks sent in between folded into it. The server builds it from the whole
 * thread; a client of an older server builds it from the messages it has loaded.
 */
import type { MessageId, OrchestrationV2ThreadOutlineEntry } from "@t3tools/contracts";

import { assistantCitationsToPlainText, splitsSurrogatePair } from "./assistantCitations.ts";
import {
  isAttachmentOnlyBootstrapPrompt,
  replaceComposerContextReferences,
} from "./composerContextReferences.ts";

export interface OutlineSourceMessage {
  readonly id: MessageId;
  readonly role: "user" | "assistant" | "system";
  readonly text: string;
  readonly at: string;
  readonly streaming?: boolean | undefined;
  readonly createdBy?: string | undefined;
  readonly scheduledTaskId?: string | undefined;
  readonly senderThreadId?: string | undefined;
  readonly linkedSender?: unknown;
  readonly notification?: { readonly summary: string } | undefined;
  readonly delegatedCompletion?: unknown;
  readonly attachmentCount?: number | undefined;
}

const WORDS_LIMIT = 300;
const CONCLUSION_LIMIT = 120;
const SUMMARY_LIMIT = 220;
const LABEL_LIMIT = 80;
// A reply's conclusion is near its top; this bounds the work on a very long answer.
const REPLY_SCAN_LIMIT = 8_000;

function cut(text: string, limit: number): string {
  if (text.length <= limit) return text;
  return text.slice(0, splitsSurrogatePair(text, limit) ? limit - 1 : limit);
}

/** True when a person typed the message, judged by where it came from and never by its words. */
export function isTypedByPerson(
  message: Omit<OutlineSourceMessage, "id" | "text" | "at">,
): boolean {
  return (
    message.role === "user" &&
    (message.createdBy === undefined || message.createdBy === "user") &&
    message.scheduledTaskId === undefined &&
    message.senderThreadId === undefined &&
    message.linkedSender === undefined &&
    message.notification === undefined &&
    message.delegatedCompletion === undefined
  );
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** Markdown marks removed from a single line; link and image targets go, link text stays. */
function plainLine(line: string): string {
  return oneLine(
    line
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/<\/?[a-zA-Z][^>]*>/g, "")
      .replace(/^\s{0,3}(?:#{1,6}\s+|>\s?|[-*+]\s+(?:\[[ xX]\]\s+)?|\d{1,3}[.)、]\s*)+/, "")
      .replace(/\*\*|__|~~|`/g, "")
      .replace(/(^|[\s（(「“])[*_]([^*_]+)[*_](?=$|[\s,.;:!?，。；：！？）)」”])/g, "$1$2"),
  );
}

const hasWords = (text: string) => /[\p{L}\p{N}]/u.test(text);

function firstSentence(text: string): string {
  const match = /^.*?(?:[。！？]|[.!?](?=\s|$))/u.exec(text);
  const sentence = match && match[0].length >= 4 ? match[0] : text;
  return sentence.replace(/[。.]$/u, "").trim();
}

/** A user message as the person's own words: context T3 Code or a bot preset added is dropped. */
export function outlineOwnWords(text: string): string {
  let own = text.replace(/^\s*ultrathink:\s*/i, "");
  if (own.startsWith("[BOT:")) {
    const goal = /\n本轮目标：\n/.exec(own);
    own = goal ? own.slice(goal.index + goal[0].length) : "";
  } else if (own.startsWith("[大管家常驻主控台")) {
    own = "";
  }
  if (isAttachmentOnlyBootstrapPrompt(own)) return "";
  own = assistantCitationsToPlainText(
    replaceComposerContextReferences(cut(own, 4_000), (reference) => reference.label),
  );
  const lines = own.split("\n").map(plainLine).filter(hasWords);
  return cut(lines.length > 0 ? lines.join(" ") : oneLine(own), WORDS_LIMIT);
}

export function isSlashCommand(words: string): boolean {
  return /^\/[a-zA-Z][\w:-]*(?:\s|$)/.test(words);
}

const ACKS = [
  "ok",
  "okay",
  "k",
  "yes",
  "yep",
  "sure",
  "go",
  "go ahead",
  "do it",
  "continue",
  "proceed",
  "ship it",
  "send it",
  "sounds good",
  "lgtm",
  "thanks",
  "thank you",
  "fine",
  "agreed",
  "confirmed",
  "好",
  "好的",
  "好呀",
  "好吧",
  "可以",
  "可以的",
  "行",
  "行吧",
  "嗯",
  "嗯嗯",
  "对",
  "是",
  "是的",
  "继续",
  "继续吧",
  "就这个",
  "就这样",
  "收到",
  "没问题",
  "发吧",
  "改吧",
  "做吧",
  "干吧",
  "删吧",
  "确认",
  "同意",
  "开始吧",
  "执行吧",
  "试试吧",
];
const ACK_SET = new Set(ACKS);

// How people open before getting to the point, such as "OK，还有一件事。" or "哦，对了，".
const OPENING =
  /^(?:(?:ok|okay|also|btw|by the way|so|oh|嗯+|哦+|啊|哎|好的?|行|可以的?|对了?|没错|是的|你说的(?:没错|对)|不是|然后(?:就是)?|那|(?:还有|另外|我(?:现在)?有)(?:一?[个件](?:事情?|问题))?|就是)(?:[\s，,。.!！:：、]+|$))+/iu;

/** The words without how they open, unless little else is left. */
function withoutOpening(words: string): string {
  const rest = words.replace(OPENING, "");
  return Array.from(rest).length >= 6 ? rest : words;
}

/** Too little to tell one message from another, such as "ok" or "继续". */
export function isShortReply(words: string): boolean {
  if (Array.from(words).length <= 2) return true;
  if (words.length > 24) return false;
  const parts = words
    .toLowerCase()
    .split(/[，,。.!！~～、;；]+/u)
    // "可以 A" agrees and picks an option; it still says nothing by itself.
    .map((part) => part.trim().replace(/\s+(?:[a-z]|\d{1,2})$/u, ""))
    .filter(Boolean);
  return parts.length > 0 && parts.every((part) => ACK_SET.has(part));
}

function replyLines(markdown: string): string[] {
  const lines: string[] = [];
  let fenced = false;
  for (const line of cut(markdown, REPLY_SCAN_LIMIT).split("\n")) {
    if (/^\s*(?:```|~~~)/.test(line)) fenced = !fenced;
    else if (!fenced && !/^\s*(?:\||-{3,}\s*$|\*{3,}\s*$)/.test(line)) lines.push(line);
  }
  return lines;
}

// Emphasis is stripped first, so a colon inside or outside bold reads the same.
const CONCLUSION =
  /^(?:(?:先说|一句话|最终|总)?(?:结论|结果)|conclusion|bottom line|short answer|in short|tl;?dr|summary)\s*(?:[:：]\s*(.*)|$)/iu;

const BARE_LABEL = /^(?:结论|结果|conclusion|summary)\s*[:：]?$/iu;

/** The sentence a reply leads with: its "结论" line, else the first sentence of its body. */
export function replyConclusion(markdown: string): string {
  const lines = replyLines(markdown);
  for (let index = 0; index < lines.length; index += 1) {
    const match = CONCLUSION.exec(plainLine(lines[index]!));
    if (!match) continue;
    let rest = (match[1] ?? "").trim();
    if (!hasWords(rest)) {
      rest =
        lines
          .slice(index + 1)
          .map(plainLine)
          .find(hasWords) ?? "";
    }
    if (rest) return cut(firstSentence(rest), CONCLUSION_LIMIT);
  }
  const body = lines
    .filter((line) => !/^\s{0,3}#{1,6}\s/.test(line))
    .map(plainLine)
    // A "结论" line with nothing on it names no conclusion.
    .find((line) => hasWords(line) && !BARE_LABEL.test(line));
  return body ? cut(firstSentence(body), CONCLUSION_LIMIT) : "";
}

function replySummary(markdown: string): string {
  return cut(
    replyLines(cut(markdown, 2_000)).map(plainLine).filter(hasWords).join(" "),
    SUMMARY_LIMIT,
  );
}

// The title T3 Code writes into the text of a finished delegated task.
const DELEGATED_TITLE = /^Delegated task \S+ \((.+?)\)(?= in child thread | \[)/;

function reportLabel(message: OutlineSourceMessage): string {
  const delegated = DELEGATED_TITLE.exec(message.text);
  const label =
    delegated?.[1] ??
    message.notification?.summary ??
    replyLines(cut(message.text, 1_000)).map(plainLine).find(hasWords) ??
    "";
  return cut(oneLine(label), LABEL_LIMIT);
}

/** `messages` in thread order. Reports before the first typed message have no entry to join. */
export function buildThreadOutline(
  messages: ReadonlyArray<OutlineSourceMessage>,
): OrchestrationV2ThreadOutlineEntry[] {
  const entries: Array<{
    id: MessageId;
    at: string;
    words: string;
    attachments: boolean;
    reply: string;
    reports: Array<{ id: MessageId; label: string }>;
  }> = [];
  // The entry whose own turn the following assistant messages answer.
  let answering: (typeof entries)[number] | null = null;
  for (const message of messages) {
    if (message.role === "assistant") {
      if (answering && !message.streaming && message.text.trim()) answering.reply = message.text;
      continue;
    }
    if (message.role !== "user") continue;
    answering = null;
    if (!isTypedByPerson(message)) {
      entries.at(-1)?.reports.push({ id: message.id, label: reportLabel(message) });
      continue;
    }
    const words = outlineOwnWords(message.text);
    if (isSlashCommand(words)) continue;
    answering = {
      id: message.id,
      at: message.at,
      words,
      attachments: (message.attachmentCount ?? 0) > 0,
      reply: "",
      reports: [],
    };
    entries.push(answering);
  }
  return entries.map(({ reply, attachments, ...entry }) => ({
    ...entry,
    conclusion: reply ? replyConclusion(reply) : "",
    summary: reply ? replySummary(reply) : "",
    ...(attachments ? { attachments: true } : {}),
  }));
}

/**
 * What an entry is called: the person's words, or, when those are too short to recognise,
 * the reply's conclusion tagged with the words.
 */
export function outlineTitle(
  entry: Pick<OrchestrationV2ThreadOutlineEntry, "words" | "conclusion" | "attachments">,
  attachmentLabel: string,
): { readonly title: string; readonly tag: string } {
  const words = entry.words || (entry.attachments ? attachmentLabel : "");
  if (entry.words && !isShortReply(entry.words)) {
    const point = withoutOpening(entry.words);
    const sentence = firstSentence(point);
    return { title: sentence.length >= 8 ? sentence : point, tag: "" };
  }
  if (entry.conclusion) return { title: entry.conclusion, tag: words };
  return { title: words, tag: "" };
}

/** The reply text under a title, without repeating a conclusion already used as the title. */
export function outlineSummary(
  entry: Pick<OrchestrationV2ThreadOutlineEntry, "summary">,
  title: string,
): string {
  const rest = entry.summary.replace(/^(?:结论|结果)\s*[:：]\s*/u, "");
  return (rest.startsWith(title) ? rest.slice(title.length) : entry.summary).replace(
    /^[。.\s]+/u,
    "",
  );
}
