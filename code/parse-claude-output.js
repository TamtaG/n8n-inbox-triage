// n8n Code node: "Parse & validate"
// Mode: Run Once for Each Item · Language: JavaScript
// Input:  Anthropic "Message a model" output (Simplify Output on) -> content[0].text
// Output: one clean, validated row for Google Sheets. Never throws: on bad
//         model output it falls back to safe values and sets parse_ok = false.

const CATEGORIES = ['urgent', 'normal', 'spam'];
const src = $('Webhook').item.json.body ?? {};   // original request, trusted for email/message
const raw = $json.content?.[0]?.text ?? '';

// Claude sometimes wraps JSON in ```json fences or adds a sentence; tolerate both.
function extractJson(text) {
  const cleaned = String(text).replace(/```(?:json)?/gi, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('no JSON object in model output');
  const obj = JSON.parse(cleaned.slice(start, end + 1));
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('model output is not a JSON object');
  return obj;
}

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

let parsed = {};
const errors = [];
try {
  parsed = extractJson(raw);
} catch (e) {
  errors.push(`parse: ${e.message}`);
}

let category = str(parsed.category, 20).toLowerCase();
if (!CATEGORIES.includes(category)) {
  if (!errors.length) errors.push(`invalid category: ${JSON.stringify(parsed.category)}`);
  category = 'normal'; // fallback; parse_ok=false makes the IF node alert anyway
}

const topic = str(parsed.topic, 100);
const request = str(parsed.request, 500);
if (!errors.length && (!topic || !request)) errors.push('missing topic or request');

return {
  json: {
    timestamp: $now.toISO(),                        // n8n's Luxon DateTime, in GENERIC_TIMEZONE
    name: str(parsed.name, 100) || str(src.name, 100),
    email: str(src.email, 200),                     // from the request, not the model
    topic: topic || '(unparsed)',
    request: request || str(src.message, 500),
    category,
    raw_message: str(src.message, 5000),
    parse_ok: errors.length === 0,
    parse_error: errors.join('; '),
  },
};
