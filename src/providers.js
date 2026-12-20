import { randomUUID } from 'node:crypto';
import { go, goHeaders, goModel, checkGo } from './opencode-go.js';
import { check, InputError } from './devices.js';

export const providers = {
  local: { label: 'On this PC', model: 'Qwen3 4B' },
  ollama: { label: 'Ollama', model: 'qwen3:4b', url: 'http://127.0.0.1:11434/v1/chat/completions' },
  openai: {
    label: 'OpenAI',
    model: 'gpt-4.1-mini',
    url: 'https://api.openai.com/v1/chat/completions',
    env: 'OPENAI_API_KEY'
  },
  anthropic: {
    label: 'Anthropic',
    model: 'claude-sonnet-4-6',
    url: 'https://api.anthropic.com/v1/messages',
    env: 'ANTHROPIC_API_KEY'
  },
  openrouter: {
    label: 'OpenRouter',
    model: 'openai/gpt-4.1-mini',
    url: 'https://openrouter.ai/api/v1/chat/completions',
    env: 'OPENROUTER_API_KEY'
  },
  'opencode-go': go,
  opencode: {
    label: 'OpenCode Zen',
    model: 'kimi-k2.6',
    url: 'https://opencode.ai/inference/openai/v1/chat/completions',
    env: 'OPENCODE_API_KEY'
  },
  custom: { label: 'Local API', model: 'local-model', url: 'http://127.0.0.1:1234/v1/chat/completions' }
};

export function providerKey({ provider, key }) {
  const env = providers[provider].env;
  return (
    key ||
    (env && process.env[env]) ||
    (provider === 'opencode-go' ? process.env.OPENCODE_API_KEY : undefined)
  );
}

export function settings(input, old = {}) {
  const { provider, model, key, url } = input;
  check(Object.hasOwn(providers, provider), 'Unknown model provider.');
  const p = providers[provider];
  const result = { provider, model: provider === 'local' ? p.model : model };
  if (provider === 'opencode-go') {
    result.model = goModel(model);
    result.localFallback = input.localFallback === true;
    result.session = (old.provider === provider && old.session) || randomUUID();
  }
  check(
    typeof result.model === 'string' && /^[\w./:+ -]{1,120}$/.test(result.model),
    'Enter a model ID.'
  );
  if (provider === 'custom') {
    check(URL.canParse(url), 'Enter an HTTP URL for a local chat endpoint.');
    const u = new URL(url);
    check(
      ['127.0.0.1', '[::1]', 'localhost'].includes(u.hostname) &&
        ['http:', 'https:'].includes(u.protocol) &&
        !u.username &&
        !u.password &&
        !u.search &&
        !u.hash,
      'Custom servers must be on the host computer.'
    );
    result.url = u.href;
  }
  if (p.env || provider === 'custom') {
    if (key) {
      check(typeof key === 'string' && /^[!-~]{1,2048}$/.test(key), 'Check your API key.');
      result.key = key;
    } else if (old.provider === provider && old.url === result.url) result.key = old.key;
    check(!p.env || providerKey(result), 'Add an API key for ' + p.label + '.');
  }
  return result;
}

export function buildRequest(config, system, messages) {
  const { provider, model } = config;
  const p = providers[provider];
  const key = providerKey(config);
  const headers = { 'content-type': 'application/json' };
  if (provider === 'opencode-go') {
    check(key, 'Add an API key for OpenCode Go.');
    // Go translates Chat Completions for all text models, including Claude and GPT.
    return {
      url: go.url,
      headers: { ...headers, ...goHeaders(key, config.session || randomUUID()) },
      body: {
        model: goModel(model),
        max_tokens: 4096,
        messages: [{ role: 'system', content: system }, ...messages]
      }
    };
  }
  const zen = provider === 'opencode';
  let url = config.url || p.url;
  let body;
  if (provider === 'anthropic' || (zen && model.startsWith('claude'))) {
    if (zen) url = 'https://opencode.ai/inference/anthropic/v1/messages';
    headers['x-api-key'] = key;
    headers['anthropic-version'] = '2023-06-01';
    body = { system, model, max_tokens: 400, messages };
  } else {
    if (key) headers.authorization = 'Bearer ' + key;
    if (zen && /^gpt-/.test(model)) {
      url = 'https://opencode.ai/inference/openai/v1/responses';
      body = { model, instructions: system, input: messages, max_output_tokens: 800, store: false };
    } else {
      const limit = provider === 'openai' ? { max_completion_tokens: 800 } : { max_tokens: 650 };
      body = { model, ...limit, messages: [{ role: 'system', content: system }, ...messages] };
    }
  }
  return { url, headers, body };
}

export async function external(config, system, messages) {
  const { url, headers, body } = buildRequest(config, system, messages);
  const response = await fetch(url, {
    method: 'POST',
    body: JSON.stringify(body),
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(90000)
  }).catch(() => {
    throw new InputError('The model server did not respond. Check Settings or switch to On this PC.');
  });
  if (config.provider === 'opencode-go') checkGo(response);
  check(
    response.ok,
    `${providers[config.provider].label} returned ${response.status}. Check your model ID, key and quota.`
  );
  const data = await response.json();
  const answer =
    data.choices?.[0]?.message?.content ||
    data.content?.find((c) => c.type === 'text')?.text ||
    data.output?.flatMap((o) => o.content ?? []).find((c) => c.type === 'output_text')?.text;
  const cleaned =
    typeof answer === 'string' ? answer.replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, '').trim() : '';
  check(cleaned, 'The model returned no text. Try a different model.');
  return cleaned.slice(0, 3200);
}
