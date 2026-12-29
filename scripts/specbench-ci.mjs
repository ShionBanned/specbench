/**
 * SpecBench CI Runner (zero dependencies, Node 20+)
 *
 * Usage:
 *   API_KEY=... node scripts/specbench-ci.mjs --cases ./cases.json --model gpt-4o-mini --min-pass 80
 */
import fs from 'node:fs';

function arg(name, fallback) {
  const idx = process.argv.indexOf(`--${name}`);
  return idx !== -1 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
}

const casesPath = arg('cases', '');
const endpoint = arg('endpoint', 'https://api.openai.com/v1/chat/completions');
const model = arg('model', 'gpt-4o-mini');
const minPass = Number(arg('min-pass', '80'));
const apiKey = process.env.API_KEY;

if (!casesPath || !apiKey) {
  console.error('Usage: API_KEY=... node scripts/specbench-ci.mjs --cases cases.json [--endpoint url] [--model id] [--min-pass 80]');
  process.exit(1);
}

const cases = JSON.parse(fs.readFileSync(casesPath, 'utf8'));
let passed = 0;

for (const tc of cases) {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: tc.prompt }],
      temperature: 0,
    }),
  });
  const data = await res.json();
  const out = data.choices?.[0]?.message?.content ?? '';
  const lower = out.toLowerCase();
  const terms = (tc.expectedContains ?? []).map((t) => String(t).trim().toLowerCase()).filter(Boolean);
  const ok = terms.every((t) => (t.startsWith('!') ? !lower.includes(t.slice(1)) : lower.includes(t)));
  if (ok) passed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${tc.name ?? tc.id}`);
}

const passRate = cases.length ? Math.round((passed / cases.length) * 100) : 0;
console.log(`Pass rate: ${passRate}% (threshold: ${minPass}%)`);
process.exit(passRate >= minPass ? 0 : 1);
