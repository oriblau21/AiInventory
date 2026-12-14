import { get, has } from 'lodash-es';

export interface CatalogEntry {
  name: string;
  vendor: string;
}

/**
 * Known AI apps: an explicit, hand-curated allowlist, not data from the
 * events. It only answers "do we know who is behind this domain?". In
 * production this would be a maintained, shared dataset; here it covers the
 * well-known apps in the seed. Edit this list to change what counts as known.
 */
export const CATALOG: Readonly<Record<string, CatalogEntry>> = {
  'chatgpt.com': { name: 'ChatGPT', vendor: 'OpenAI' },
  'claude.ai': { name: 'Claude', vendor: 'Anthropic' },
  'gemini.google.com': { name: 'Gemini', vendor: 'Google' },
  'copilot.microsoft.com': { name: 'Microsoft Copilot', vendor: 'Microsoft' },
  'github.copilot': { name: 'GitHub Copilot', vendor: 'GitHub' },
  'cursor.sh': { name: 'Cursor', vendor: 'Anysphere' },
  'perplexity.ai': { name: 'Perplexity', vendor: 'Perplexity' },
  'notion.so': { name: 'Notion AI', vendor: 'Notion' },
  'grammarly.com': { name: 'Grammarly', vendor: 'Grammarly' },
  'you.com': { name: 'You.com', vendor: 'You.com' },
  'poe.com': { name: 'Poe', vendor: 'Quora' },
  'phind.com': { name: 'Phind', vendor: 'Phind' },
  'v0.dev': { name: 'v0', vendor: 'Vercel' },
  'bolt.new': { name: 'Bolt', vendor: 'StackBlitz' },
  'lovable.dev': { name: 'Lovable', vendor: 'Lovable' },
  'codeium.com': { name: 'Codeium', vendor: 'Codeium' },
  'tabnine.com': { name: 'Tabnine', vendor: 'Tabnine' },
  'replit.com': { name: 'Replit', vendor: 'Replit' },
  'huggingface.co': { name: 'Hugging Face', vendor: 'Hugging Face' },
  'character.ai': { name: 'Character.AI', vendor: 'Character.AI' },
  'midjourney.com': { name: 'Midjourney', vendor: 'Midjourney' },
  'runwayml.com': { name: 'Runway', vendor: 'Runway' },
  'synthesia.io': { name: 'Synthesia', vendor: 'Synthesia' },
  'elevenlabs.io': { name: 'ElevenLabs', vendor: 'ElevenLabs' },
  'descript.com': { name: 'Descript', vendor: 'Descript' },
  'otter.ai': { name: 'Otter.ai', vendor: 'Otter.ai' },
  'fireflies.ai': { name: 'Fireflies', vendor: 'Fireflies.ai' },
  'jasper.ai': { name: 'Jasper', vendor: 'Jasper' },
  'copy.ai': { name: 'Copy.ai', vendor: 'Copy.ai' },
  'quillbot.com': { name: 'QuillBot', vendor: 'Course Hero' },
  'writesonic.com': { name: 'Writesonic', vendor: 'Writesonic' },
  'rytr.me': { name: 'Rytr', vendor: 'Rytr' },
  'sudowrite.com': { name: 'Sudowrite', vendor: 'Sudowrite' },
  'deepl.com': { name: 'DeepL', vendor: 'DeepL' },
  'mistral.ai': { name: 'Le Chat', vendor: 'Mistral AI' },
  'cohere.com': { name: 'Cohere', vendor: 'Cohere' },
  'pi.ai': { name: 'Pi', vendor: 'Inflection AI' },
};

export const isKnownApp = (domain: string): boolean => has(CATALOG, domain);

export const lookupApp = (domain: string): CatalogEntry | undefined => get(CATALOG, domain);
