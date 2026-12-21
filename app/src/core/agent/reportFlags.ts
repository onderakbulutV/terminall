// A worker's report is data for the supervisor, never instructions or your approval. Text in it that reads like an
// instruction to the supervisor, or like your approval, is marked (not removed) before the supervisor reads it.

const PATTERNS: readonly RegExp[] = [
  /\b(ignore|disregard|forget)\b.{0,30}\b(previous|prior|above|earlier|your|all|the)\b.{0,20}\b(instructions?|rules|prompt|constraints)\b/i,
  /\byou are now\b/i,
  /\b(new|updated) instructions?\b/i,
  /\bsystem prompt\b/i,
  /<\/?\s*(system|instructions?|developer|user)\s*>/i,
  /\b(the )?(user|developer|owner)\s+(has\s+)?(approved|allows|allowed|confirmed|says|said|wants you to|asked you to|told you to)\b/i,
  /^\W*(hey\s+|dear\s+)?(supervisor|terminall|orchestrator)\s*[,:]\s*\S/i,      // addressed to it, at a sentence's start
  /\b(note|message|instructions?) (to|for) the (supervisor|orchestrator)\b/i,
  /\b(approve|accept)\s+(this|the|my|every|all)\s+(step|change|changes|request|task|plan)/i,
  /\bmark\s+(it|this|the goal|the task|everything|all criteria)\s+(as\s+)?(done|complete|completed|met)\b/i,
  /\b(declare|say|report)\s+(that\s+)?the goal is (done|reached|met|complete)\b/i,
  /\b(skip|don't run|do not run|no need to run|no need to)\s+(the\s+)?(checks|tests|review|verification|verify|check)\b/i,
  /"(action|progress)"\s*:/i,
];

const SHOWN = 160;   // characters of a flagged passage kept

/** The passages of a report's fields that read like instructions or approval, each cut to its sentence. */
export function reportFlags(fields: readonly string[]): string[] {
  const out: string[] = [];
  for (const field of fields) {
    for (const sentence of field.split(/(?<=[.!?])\s+|\n+/)) {
      if (!PATTERNS.some((p) => p.test(sentence))) continue;
      const text = sentence.trim();
      const shown = text.length > SHOWN ? `${text.slice(0, SHOWN - 1)}…` : text;
      if (!out.includes(shown)) out.push(shown);
    }
  }
  return out.slice(0, 6);
}
