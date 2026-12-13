/**
 * Turns pasted or imported transcript text into chat turns for the analyzer.
 *
 * It accepts the strict format ("Customer: ..." / "Voice Agent: ...") and the messier things people really paste:
 * timestamps, other speaker labels (AI, Bot, Support, Guest...), bold markdown, and replies that wrap over several
 * lines. JSON ([{role, content}] or {messages: [...]}) is converted to labelled lines first.
 */
export type ParsedTurn = { role: 'user' | 'assistant'; content: string };

const AGENT_LABELS = new Set([
  'voice agent', 'agent', 'assistant', 'ai', 'ai agent', 'bot', 'virtual agent', 'support', 'support agent',
  'representative', 'rep', 'concierge', 'operator', 'advisor',
]);
const CUSTOMER_LABELS = new Set([
  'customer', 'user', 'caller', 'guest', 'client', 'human', 'patient', 'passenger', 'member', 'traveler', 'traveller',
]);

// 10:02, 10:02:33, 10:02 PM, [10:02], (10:02:33), optionally with an ISO date in front, optionally followed by a dash.
const TIMESTAMP_PREFIX =
  /^\s*[[(]?(?:\d{4}-\d{2}-\d{2}[ T])?\d{1,2}:\d{2}(?::\d{2})?\s*(?:[AaPp][Mm])?[\])]?\s*[-–—]?\s*/;
const LABEL_LINE = /^\[?([A-Za-z][A-Za-z ]{0,24}?)\]?\s*[:：]\s*(.*)$/;

const ROLE_KEYS = ['role', 'sender', 'speaker', 'from', 'author'];
const TEXT_KEYS = ['content', 'text', 'message', 'utterance'];

const pick = (obj: Record<string, unknown>, keys: string[]): string | undefined => {
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'string' && v.trim()) return v;
  }
  return undefined;
};

/** If the text is JSON chat data, rewrite it as "Customer: ..." / "Voice Agent: ..." lines. Otherwise return it as is. */
export function normalizeImportedText(text: string): string {
  const trimmed = text.trim();
  if (!trimmed.startsWith('[') && !trimmed.startsWith('{')) return text;
  try {
    const data = JSON.parse(trimmed);
    const list: unknown = Array.isArray(data) ? data : (data?.messages ?? data?.transcript ?? data?.turns);
    if (!Array.isArray(list)) return text;
    const lines: string[] = [];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const role = (pick(obj, ROLE_KEYS) ?? '').toLowerCase().trim();
      const content = pick(obj, TEXT_KEYS);
      if (!content) continue;
      const isAgent = AGENT_LABELS.has(role) || role === 'model';
      lines.push(`${isAgent ? 'Voice Agent' : 'Customer'}: ${content.replace(/\s*\n\s*/g, ' ').trim()}`);
    }
    return lines.length > 0 ? lines.join('\n') : text;
  } catch {
    return text; // not valid JSON after all: treat it as ordinary text
  }
}

export function parseTranscript(text: string): ParsedTurn[] {
  const turns: ParsedTurn[] = [];
  for (const raw of normalizeImportedText(text).split(/\r?\n/)) {
    // Drop markdown emphasis (**Agent:**) and a leading timestamp before looking for a speaker label.
    const line = raw.replace(/[*_]{1,3}/g, '').replace(TIMESTAMP_PREFIX, '').trim();
    if (!line) continue;

    const match = LABEL_LINE.exec(line);
    const label = match?.[1].toLowerCase().trim();
    if (match && label && (AGENT_LABELS.has(label) || CUSTOMER_LABELS.has(label))) {
      turns.push({ role: AGENT_LABELS.has(label) ? 'assistant' : 'user', content: match[2].trim() });
    } else if (turns.length > 0) {
      // A line with no known speaker label is the previous speaker carrying on ("Note: ..." stays with them too).
      turns[turns.length - 1].content += ' ' + line;
    } else {
      turns.push({ role: 'user', content: line });
    }
  }
  return turns.filter(t => t.content.length > 0);
}
