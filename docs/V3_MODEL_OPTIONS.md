# MarketMind V3: language model options (none connected)

**Status:** no language model is connected, and none will be without your explicit approval. Everything below is for that decision. MarketMind's evidence work does not need a model. Only the interpretation, hypothesis and recommendation layer (`src/llm/`) does.

**How prices were gathered.** By web search on **21 December 2026**, from the pages listed under each provider.
- Several pages disagreed with each other, and some figures came from snapshots or announcements, not the live price page. The disagreements are stated, not resolved.
- **Check each provider's live price page before approving anything.** Prices change often, and several are scheduled to change on 1 January 2027.
- Prices are in US dollars per million tokens (input / output).

## What MarketMind needs from a model

- **Structured output.** JSON that matches a schema. Every reply is checked by `src/llm/analysis.ts` either way, but a model that enforces the schema wastes fewer replies.
- **Following rules about evidence.** Cite evidence ids, use only numbers from the evidence, and say "not supported" when it isn't. The checks reject failures, but a model that fails often produces empty answers.
- **Arabic,** for GCC sources and Arabic brand or consumer text. None of the options has been tested on MarketMind's tasks: **Arabic suitability is UNKNOWN until tested on our own cases.**
- **Low cost per answer.** One analysis sends roughly 2,000–8,000 input tokens of evidence and receives up to 2,000 output tokens. That is an estimate from the size of current research answers, not a measurement.

## Options

### Hosted APIs (paid per token; need a key and a billing account)

| Provider and model | Price (input / output per 1M tokens) | Structured output | Notes | Sources |
|---|---|---|---|---|
| Anthropic, Claude Haiku 5.5 | $0.10 / $0.50 (prompts up to 100K tokens); $0.50 / $2.50 above | Yes: JSON Schema and tool use | Cheapest Claude model. Batch is about 50% off; prompt caching up to 90% off repeated input | [Claude pricing](https://platform.claude.com/docs/en/about-claude/pricing), [Haiku 5.5](https://www.anthropic.com/claude-haiku-5-5) |
| Anthropic, Claude Sonnet 5.5 | $2 / $10 | Yes | One Anthropic note says the planned rise to $3 / $15 will not happen; older snapshots still show $3 / $15 | [Claude pricing](https://platform.claude.com/docs/en/about-claude/pricing), [list prices 2026-11-09](https://assets.claude.com/a04aca860a54b7323e33f449706e9b43680e1346.pdf) |
| OpenAI, low-cost model ("Luna") | $0.10 / $0.50 | Yes (structured outputs) | Figures differ between OpenAI pages | [OpenAI pricing](https://developers.openai.com/api/docs/pricing?amp=), [compare models](https://developers.openai.com/api/docs/models/compare) |
| OpenAI, mid-tier ("Sol"/"Terra") | $2 / $10, or $2 / $12, or a promotion at $4 / $20, depending on the page | Yes | **Conflicting figures**; confirm on the price page | [OpenAI pricing](https://developers.openai.com/api/docs/pricing?amp=), [community post](https://community.openai.com/t/20-price-reduction-for-gpt-5-6-sol-api-codex-credits-and-chatgpt-work/1391726) |
| Google, Gemini Flash-Lite / Flash (free tier) | Free tier on some models. Paid: Flash-Lite $0.10 / $0.40; Flash $0.50 / $3.00 | Yes (response schema) | The free tier varies by model and needs a project. Whether free-tier prompts may be used by Google to improve its products was not checked in this search; it is a common condition of free tiers, so **read the terms** before sending any user data. Many paid rates rise from 1 January 2027 | [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing), [billing](https://ai.google.dev/gemini-api/docs/billing), [rate limits](https://ai.google.dev/gemini-api/docs/rate-limits) |

### Cloudflare Workers AI (same account as MarketMind)

- **Free allowance:** 10,000 "Neurons" a day per account, on the Free plan too.
- **Above that:** $0.011 per 1,000 Neurons, but only on the paid plan; on the Free plan requests stop at the limit.
- **Limits:** some models return 403 on the Free plan, and which ones was not found.
- **Arabic:** which Workers AI models handle Arabic well is **UNKNOWN**; the catalogue was not checked.
- **Why consider it:** it is the only option that cannot produce a bill on the Free plan, and it runs inside the existing Worker with no new key. It still needs your approval.
- Sources: [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/), [changelog](https://developers.cloudflare.com/changelog/product/workers-ai/).

### Arabic-first models (leads, not verified)

| Model | What the sources say | Confidence in these claims |
|---|---|---|
| ALLaM (HUMAIN, Saudi Arabia) | One aggregator lists some ALLaM models as free and ALLaM 1 13B at $1.80 per 1M tokens, with a 4K context. Sources disagree on which have open weights | Low: aggregator and blogs only; check HUMAIN's own pages |
| Jais (MBZUAI / Inception, UAE) | One source says the hosted Jais 2 API was retired in August 2026, with the weights still on Hugging Face. Another describes an open-weight Jais 3 family released in October 2026 | Low: not corroborated |
| Falcon-H1 Arabic (TII, UAE) | Reported to lead the Open Arabic LLM Leaderboard in early 2026 | Low: secondary source |

Sources: [Jais (Wikipedia)](https://en.wikipedia.org/wiki/Jais_(language_model)), [Arabic LLM benchmark landscape 2026](https://annota8.ai/blog/arabic-llm-benchmark-landscape-2026.html), [asas.ai Arabic LLM benchmark](https://asas.ai/tools/arabic-llm-benchmark), [AI API pricing comparison](https://lmmarketcap.com/ai-api-pricing-comparison).

**Self-hosting any open model** is not compatible with the free Cloudflare plan, and would need paid compute.

## Reliability: what is and is not known

- **Not measured** for any option on MarketMind's tasks. Published benchmarks measure other things, and vendor figures are self-reported.
- **Before choosing,** run the same set of tasks through each candidate, using the evidence from real research answers. Measure:
  - how many findings pass the checks in `src/llm/analysis.ts`;
  - how many are rejected, and why;
  - Arabic quality, judged by a person;
  - cost and time per answer.
- The checks make results comparable: a model that invents numbers or cites nothing is rejected automatically.

## Recommendation for the decision

1. **First trial, if you approve one:** a free allowance with no billing account attached. Either Cloudflare Workers AI on the Free plan (it stops at the limit and cannot bill) or Gemini's free tier, after reading its data-use terms. This tests the whole path at no cost.
2. **For quality,** compare one low-cost hosted model (Claude Haiku 5.5 or OpenAI's low-cost model) on the same tasks.
3. **Keep the choice in settings** (`MARKETMIND_MODEL_PROVIDER`, `MARKETMIND_MODEL`). Each adapter is a small module, registered on purpose, so changing models never touches the research code.
