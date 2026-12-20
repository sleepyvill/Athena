import { check, InputError } from './devices.js';

const base = 'https://opencode.ai/inference/go';
export const go = {
  label: 'OpenCode Go',
  model: 'glm-5.3-flash',
  url: base + '/openai/v1/chat/completions',
  env: 'OPENCODE_GO_API_KEY',
  models: [
    { id: 'glm-5.3-flash', name: 'GLM-5.3-Flash' },
    { id: 'kimi-k3', name: 'Kimi K3' },
    { id: 'glm-5.4', name: 'GLM-5.4' },
    { id: 'qwen3.8-flash', name: 'Qwen3.8 Flash' },
    { id: 'minimax-m4', name: 'MiniMax M4' }
  ]
};

export function goModel(value = go.model) {
  const id = typeof value === 'string' ? value.trim().replace(/^opencode-go\//, '') : '';
  check(/^[\w.-]{1,120}$/.test(id), 'Enter an OpenCode Go chat model ID.');
  return id;
}

export function goHeaders(key, session) {
  return {
    'user-agent': 'Athena/1.0',
    ...(session ? { 'x-opencode-session': session } : {}),
    ...(key ? { authorization: 'Bearer ' + key } : {})
  };
}

export class GoLimit extends InputError {}

export function checkGo(response) {
  if (response.ok) return;
  const message = {
    400: 'Check the model ID and choose a Go chat model.',
    401: 'Check the API key for your OpenCode workspace.',
    402: 'Check the Go subscription and available allowance in OpenCode Console.',
    403: 'Check the workspace’s Go subscription, permissions and model access.',
    404: 'Refresh the Go model list and choose a supported chat model.',
    429: 'The usage or rate limit has been reached. Check usage in OpenCode Console.'
  }[response.status];
  const ErrorType = response.status === 429 ? GoLimit : InputError;
  throw new ErrorType(
    'OpenCode Go returned ' + response.status + '. ' + (message || 'Try again later.')
  );
}

// These GETs never send conversation data. Only the entitlement check needs a key.
async function goInfo(path, key) {
  try {
    const response = await fetch(base + '/v1/' + path, {
      headers: goHeaders(key),
      redirect: 'error',
      signal: AbortSignal.timeout(12000)
    });
    checkGo(response);
    return await response.json();
  } catch (error) {
    if (error instanceof InputError) throw error;
    throw new InputError('Could not contact OpenCode Go. Check your connection and try again.');
  }
}

export async function goModels() {
  const { data } = await goInfo('models');
  const models = Array.isArray(data)
    ? data
        .filter((m) => m?.type === 'chat' && typeof m.id === 'string' && /^[\w.-]{1,120}$/.test(m.id))
        .map((m) => ({ id: m.id, name: typeof m.name === 'string' ? m.name.slice(0, 100) : m.id }))
        .sort((a, b) => a.name.localeCompare(b.name))
    : [];
  check(models.length, 'The OpenCode Go catalog has no chat models. Enter a model ID manually.');
  return { models };
}

export async function goAccess(key) {
  check(key, 'Add your OpenCode Go API key first.');
  const { usage } = await goInfo('usage', key);
  check(usage && typeof usage === 'object', 'OpenCode Go did not return subscription details.');
  const limited = ['rolling', 'weekly', 'monthly'].some((k) => usage[k]?.status === 'rate-limited');
  return { limited };
}
