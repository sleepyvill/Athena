import { availableParallelism } from 'node:os';
import { chatFile, available } from './paths.js';
import { external } from './providers.js';
import { UNTRUSTED_RULE } from './untrusted.js';

export const looksLikeAction = (text) =>
  /^(?:please\s+)?(?:open|launch|start|turn|switch|set|dim|play|pause|stop|next|previous|skip|toggle|mute|unmute|volume|run|remind|add|create|make|delete|remove|close|type|send)\b/i.test(
    String(text || '').trim()
  );

export function plannerSystem(capabilities) {
  return `You plan actions for a personal assistant. The user is speaking to a computer.
Available capabilities (use only these "do" values and fields):
${capabilities.map((c) => '- ' + c.do + ': ' + c.fields).join('\n')}
Return ONLY compact JSON, no markdown: {"calls":[{"do":"...",...}]}
Rules: at most 3 calls; use real device names from the context; if the user is just chatting, asking a question, or the command is unsupported, return {"calls":[]}. Never invent state or claims. ${UNTRUSTED_RULE}`;
}

export function parsePlan(raw) {
  if (typeof raw !== 'string') return null;
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let parsed;
  try {
    parsed = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.calls)) return null;
  if (parsed.calls.length > 3) return null;
  const calls = [];
  for (const call of parsed.calls) {
    if (!call || typeof call !== 'object' || typeof call.do !== 'string') return null;
    calls.push(call);
  }
  return { calls };
}

let engine;
let tail = Promise.resolve();
async function createEngine() {
  const { getLlama, LlamaChatSession } = await import('node-llama-cpp');
  const llama = await getLlama({
    gpu: process.env.ATHENA_GPU === 'off' ? false : 'auto',
    build: 'never',
    progressLogs: false
  });
  const model = await llama.loadModel({ modelPath: chatFile });
  const context = await model.createContext({
    contextSize: 2048,
    threads: Math.max(1, Math.min(6, Math.floor(availableParallelism() / 2)))
  });
  const session = new LlamaChatSession({ contextSequence: context.getSequence() });
  return { session, context, model, llama };
}

export async function planAction(text, { config = { provider: 'local' }, capabilities = [] } = {}) {
  if (!capabilities.length) return null;
  const system = plannerSystem(capabilities);
  try {
    if (config.provider !== 'local') {
      const raw = await external(config, system, [{ role: 'user', content: String(text).slice(0, 500) }]);
      return parsePlan(raw);
    }
    if (!available().chat) return null;
    const next = tail.then(async () => {
      engine ??= await createEngine();
      const { session } = engine;
      session.setChatHistory([{ type: 'system', text: system }]);
      const raw = await session.prompt('User: ' + String(text).slice(0, 500), {
        temperature: 0.05,
        topP: 0.8,
        maxTokens: 140
      });
      return raw.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    });
    tail = next.catch(() => {});
    return parsePlan(await next);
  } catch {
    return null;
  }
}
