/**
 * How much we know about, and trust, the vendor behind an app domain.
 * Enterprise: major vendor with enterprise data controls (no training on
 * business data, admin controls, DPAs). Established: known company and
 * product, consumer-grade terms. Unknown: not in the catalog.
 */
export enum VendorTier {
  Enterprise = 'enterprise',
  Established = 'established',
  Unknown = 'unknown',
}

export enum AppCategory {
  Assistant = 'assistant',
  Coding = 'coding',
  Writing = 'writing',
  Media = 'media',
  Meetings = 'meetings',
  Search = 'search',
  Translation = 'translation',
  Platform = 'platform',
  Unknown = 'unknown',
}

export interface CatalogEntry {
  name: string;
  vendor: string;
  category: AppCategory;
  tier: Exclude<VendorTier, VendorTier.Unknown>;
}

const { Enterprise, Established } = VendorTier;
const C = AppCategory;

/**
 * A small built-in catalog of known AI apps. In production this would be a
 * maintained, shared dataset; here it covers the apps in the seed data.
 * Domains not listed are "unknown", which is itself a risk signal.
 */
export const CATALOG: Readonly<Record<string, CatalogEntry>> = {
  'chatgpt.com': { name: 'ChatGPT', vendor: 'OpenAI', category: C.Assistant, tier: Enterprise },
  'claude.ai': { name: 'Claude', vendor: 'Anthropic', category: C.Assistant, tier: Enterprise },
  'gemini.google.com': { name: 'Gemini', vendor: 'Google', category: C.Assistant, tier: Enterprise },
  'copilot.microsoft.com': { name: 'Microsoft Copilot', vendor: 'Microsoft', category: C.Assistant, tier: Enterprise },
  'github.copilot': { name: 'GitHub Copilot', vendor: 'GitHub', category: C.Coding, tier: Enterprise },
  'notion.so': { name: 'Notion AI', vendor: 'Notion', category: C.Writing, tier: Enterprise },
  'grammarly.com': { name: 'Grammarly', vendor: 'Grammarly', category: C.Writing, tier: Enterprise },
  'deepl.com': { name: 'DeepL', vendor: 'DeepL', category: C.Translation, tier: Enterprise },
  'cursor.sh': { name: 'Cursor', vendor: 'Anysphere', category: C.Coding, tier: Established },
  'perplexity.ai': { name: 'Perplexity', vendor: 'Perplexity', category: C.Search, tier: Established },
  'you.com': { name: 'You.com', vendor: 'You.com', category: C.Search, tier: Established },
  'poe.com': { name: 'Poe', vendor: 'Quora', category: C.Assistant, tier: Established },
  'phind.com': { name: 'Phind', vendor: 'Phind', category: C.Coding, tier: Established },
  'v0.dev': { name: 'v0', vendor: 'Vercel', category: C.Coding, tier: Established },
  'bolt.new': { name: 'Bolt', vendor: 'StackBlitz', category: C.Coding, tier: Established },
  'lovable.dev': { name: 'Lovable', vendor: 'Lovable', category: C.Coding, tier: Established },
  'codeium.com': { name: 'Codeium', vendor: 'Codeium', category: C.Coding, tier: Established },
  'tabnine.com': { name: 'Tabnine', vendor: 'Tabnine', category: C.Coding, tier: Established },
  'replit.com': { name: 'Replit', vendor: 'Replit', category: C.Coding, tier: Established },
  'huggingface.co': { name: 'Hugging Face', vendor: 'Hugging Face', category: C.Platform, tier: Established },
  'character.ai': { name: 'Character.AI', vendor: 'Character.AI', category: C.Assistant, tier: Established },
  'midjourney.com': { name: 'Midjourney', vendor: 'Midjourney', category: C.Media, tier: Established },
  'runwayml.com': { name: 'Runway', vendor: 'Runway', category: C.Media, tier: Established },
  'synthesia.io': { name: 'Synthesia', vendor: 'Synthesia', category: C.Media, tier: Established },
  'elevenlabs.io': { name: 'ElevenLabs', vendor: 'ElevenLabs', category: C.Media, tier: Established },
  'descript.com': { name: 'Descript', vendor: 'Descript', category: C.Media, tier: Established },
  'otter.ai': { name: 'Otter.ai', vendor: 'Otter.ai', category: C.Meetings, tier: Established },
  'fireflies.ai': { name: 'Fireflies', vendor: 'Fireflies.ai', category: C.Meetings, tier: Established },
  'jasper.ai': { name: 'Jasper', vendor: 'Jasper', category: C.Writing, tier: Established },
  'copy.ai': { name: 'Copy.ai', vendor: 'Copy.ai', category: C.Writing, tier: Established },
  'quillbot.com': { name: 'QuillBot', vendor: 'Course Hero', category: C.Writing, tier: Established },
  'writesonic.com': { name: 'Writesonic', vendor: 'Writesonic', category: C.Writing, tier: Established },
  'rytr.me': { name: 'Rytr', vendor: 'Rytr', category: C.Writing, tier: Established },
  'sudowrite.com': { name: 'Sudowrite', vendor: 'Sudowrite', category: C.Writing, tier: Established },
  'mistral.ai': { name: 'Le Chat', vendor: 'Mistral AI', category: C.Assistant, tier: Established },
  'cohere.com': { name: 'Cohere', vendor: 'Cohere', category: C.Platform, tier: Established },
  'pi.ai': { name: 'Pi', vendor: 'Inflection AI', category: C.Assistant, tier: Established },
};

export const lookupApp = (domain: string): CatalogEntry | undefined => CATALOG[domain];
