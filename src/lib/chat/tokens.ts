import 'server-only';
import { Tokenizer } from '@huggingface/tokenizers';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import type { ChatUsage, SavedChatMessage } from '@/lib/types';
import type { AIConnection } from '@/lib/ai/server';

export const CHAT_CONTEXT_TOKENS = 32768;
export const CHAT_REPLY_TOKENS = 4096;
type Role = 'system' | 'user' | 'assistant';
export type PromptMessage = { role: Role; content: string };
const globalCache = globalThis as typeof globalThis & { lecturnTokenizers?: Map<string, Promise<Tokenizer>> };
const tokenizerCache = globalCache.lecturnTokenizers ??= new Map<string, Promise<Tokenizer>>();
async function tokenizerForModel(model: string) {
  if (!tokenizerCache.has(model)) tokenizerCache.set(model, (async () => {
    const models = process.env.OLLAMA_MODELS || path.join(homedir(), '.ollama', 'models');
    const [name, tag = 'latest'] = model.split(':');
    const parts = name.split('/');
    const manifest = path.join(models, 'manifests', 'registry.ollama.ai', ...(parts.length === 1 ? ['library', ...parts] : parts), tag);
    const layers: { name?: string; digest: string }[] = JSON.parse(await readFile(manifest, 'utf8')).layers;
    async function blob(filename: string) {
      const layer = layers.find((item) => item.name === filename);
      if (!layer) throw new Error(`The installed ${model} tokenizer is unavailable.`);
      return JSON.parse(await readFile(path.join(models, 'blobs', layer.digest.replace(':', '-')), 'utf8'));
    }
    const [definition, config] = await Promise.all([blob('tokenizer.json'), blob('tokenizer_config.json')]);
    return new Tokenizer(definition, config);
  })().catch((error) => { tokenizerCache.delete(model); throw error; }));
  return tokenizerCache.get(model)!;
}
export function renderPrompt(messages: PromptMessage[]) {
  // Qwen 3.8's bundled chat template with think:false and no tool/image messages.
  const rendered = messages.map((message, index) => {
    const content = message.content.trim();
    if (message.role === 'system') return index === 0 && content ? `<|im_start|>system\n${content}<|im_end|>\n` : '';
    if (message.role === 'assistant') return `<|im_start|>assistant\n<think>\n\n</think>\n\n${content}<|im_end|>\n`;
    return `<|im_start|>user\n${content}<|im_end|>\n`;
  }).join('');
  return rendered + '<|im_start|>assistant\n<think>\n\n</think>\n\n';
}
export function chatHistory(messages: SavedChatMessage[]): PromptMessage[] {
  const selected = messages.filter((message) => !!message.content && ['complete', 'stopped'].includes(message.status)).map((message) => ({ role: message.role, content: message.status === 'stopped' ? `${message.content}\n[This reply was interrupted.]` : message.content }));
  while (selected[0]?.role === 'assistant') selected.shift();
  return selected;
}
export async function budgetChat(system: string, instructions: string, history: PromptMessage[], draft: string, connection: AIConnection) {
  const model = connection.model;
  // Never send source text to a provider merely to preview context usage.
  const tokenizer = connection.mode === 'local' && model.startsWith('qwen3.8') ? await tokenizerForModel(model).catch(() => null) : null;
  const count = (text: string) => tokenizer ? tokenizer.encode(text).ids.length : Buffer.byteLength(text, 'utf8') + 32;
  const limit = connection.contextLimit;
  const reply = CHAT_REPLY_TOKENS;
  const available = limit - reply;
  const prompt = (past: PromptMessage[], content: string, systemText = system) => count(renderPrompt([{ role: 'system', content: systemText }, ...past, { role: 'user', content }]));
  const sourceOnly = prompt([], '');
  const base = prompt([], '', instructions);
  const positions = [0, ...history.map((message, index) => message.role === 'user' ? index : -1).filter((index) => index > 0), history.length];
  let chosen = history.length;
  let input = prompt([], draft);
  if (input <= available) {
    for (const start of positions) {
      const tokens = prompt(history.slice(start), draft);
      if (tokens <= available) { chosen = start; input = tokens; break; }
    }
  }
  const included = history.slice(chosen);
  const beforeDraft = prompt(included, '');
  const usage: ChatUsage = { input, reply, limit, total: input + reply, fits: input + reply <= limit, sources: Math.max(0, sourceOnly - base), history: Math.max(0, beforeDraft - sourceOnly), draft: Math.max(0, input - beforeDraft), instructions: base, historyUsed: included.length, historyOmitted: history.length - included.length, model, estimated: !tokenizer };
  return { usage, messages: [{ role: 'system', content: system }, ...included, { role: 'user', content: draft }] as PromptMessage[] };
}
