/**
 * The boundary between MarketMind and any language model. Nothing outside src/llm knows which model is used,
 * and the research and evidence code never calls a model.
 *
 * No provider is connected. Connecting one (an adapter that implements ModelProvider) needs the owner's approval,
 * because hosted models are paid services: see docs/V3_MODEL_OPTIONS.md.
 */

/** One request to a model. The reply must be JSON that matches `schema`. */
export interface ModelRequest {
  /** Instructions. Never contains text from a source. */
  system: string;
  /** The task and the evidence, with source text marked as data. */
  input: string;
  /** JSON Schema of the reply, for models that can enforce it. The reply is checked again here either way. */
  schema: Record<string, unknown>;
  maxOutputTokens: number;
}

export interface ModelReply {
  /** The raw text of the reply. It is parsed and checked by the caller; nothing in it is trusted. */
  text: string;
  /** Which model answered, as the provider reports it. */
  model: string;
  usage?: { inputTokens: number; outputTokens: number };
}

export interface ModelProvider {
  /** A short name, such as the provider's company, used in answers so a reader knows what wrote a finding. */
  readonly name: string;
  readonly model: string;
  complete(request: ModelRequest): Promise<ModelReply>;
}

/** Adapters register here. None is registered: connecting a paid model needs approval. */
const ADAPTERS = new Map<string, (settings: ModelSettings) => ModelProvider>();

export interface ModelSettings {
  provider: string;
  model: string;
  /** Name of the setting holding the key. The key itself is read by the adapter and never logged or returned. */
  keySetting: string | null;
}

export type ProviderStatus =
  | { status: "not_configured"; reason: string }
  | { status: "unknown_provider"; reason: string }
  | { status: "ready"; provider: ModelProvider };

/**
 * The model chosen in settings (MARKETMIND_MODEL_PROVIDER and MARKETMIND_MODEL), if an adapter for it exists.
 * With nothing set, or with a provider that has no adapter, model features say so instead of answering.
 */
export function chooseProvider(read: (name: string) => string | null): ProviderStatus {
  const provider = read("MARKETMIND_MODEL_PROVIDER");
  const model = read("MARKETMIND_MODEL");
  if (!provider || !model) {
    return { status: "not_configured", reason: "No language model is connected, so interpretations, hypotheses and recommendations are not produced. The evidence is unaffected." };
  }
  const adapter = ADAPTERS.get(provider.toLowerCase());
  if (!adapter) return { status: "unknown_provider", reason: `No adapter exists for the model provider "${provider}".` };
  return { status: "ready", provider: adapter({ provider, model, keySetting: read("MARKETMIND_MODEL_KEY_SETTING") }) };
}

/** For an adapter's own module. Kept separate so that adding one is a deliberate, reviewable change. */
export function registerAdapter(name: string, create: (settings: ModelSettings) => ModelProvider): void {
  ADAPTERS.set(name.toLowerCase(), create);
}
