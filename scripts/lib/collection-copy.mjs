// collection-copy.mjs — the editorial collections (/collections/<slug> and collections/<slug>.md): the words of each one,
// joined to its filter (lib/collections.mjs), the row marks some of them print, and the runnable quickstart example the
// OpenAI-compatible collection shows. No page markup: the repository docs (scripts/repo-docs.mjs) read it to write the
// Markdown file of each collection.

import { COLLECTIONS as SHARED_COLLECTIONS } from './collections.mjs';
import { humanDate } from './dates.mjs';
import { curlChatQuickstart, pythonChatQuickstart } from './quickstart.mjs';

const COLLECTION_COPY = [
  {
    slug: 'no-credit-card',
    answer: '{n} of {total} tracked providers need no payment method to start. That includes trial credits as well as permanent free tiers, so read the Type column. Each row says what is free and the catch. This collection is a live filter and changes when a provider changes its terms.',
    metaDesc: '{n} LLM APIs you can start calling without a payment method, filtered live from a dated dataset. Dataset of {date}.',
    title: 'Free LLM APIs with no credit card',
    h1: 'Free LLM APIs with no credit card required',
    desc: 'LLM APIs you can start calling without entering a payment method — filtered live from a continuously-verified dataset.',
    intro: 'Every provider below offers free API access with **no card required** to get started (`card_required: false`, confirmed against their own docs). Rows where the requirement is not stated are excluded rather than assumed.',
    guides: ['free-llm-api-without-credit-card', 'free-llm-api-no-signup', 'free-llm-api-no-credit-card-no-phone'],
    faq: [
      { q: 'Can I use an LLM API for free without a credit card?', a: 'Yes — every provider on this page offers a free tier with no card required, confirmed against its own docs. You are limited by rate, not billing.' },
      { q: 'Will I be charged if I go over the free limit?', a: 'Usually not. Without a payment method on file there is nothing to charge, so reaching a limit means being rate-limited (HTTP 429). Read the catch on each row, because terms change.' },
      { q: 'How often does this collection change?', a: 'It is a live filter of the dataset: it is regenerated whenever the dataset changes, and every row shows the day its source was read.' },
      { q: 'How do I report a mistake?', a: 'Open an issue on GitHub with the row and the evidence; the maintainers re-read the provider’s own page.' },
    ],
  },
  {
    slug: 'no-phone',
    answer: '{n} of {total} tracked providers do not ask for a phone number at signup, or give their listed free access without an account. Some still require an email or a sign-in with another account. A provider whose phone rule is not known is left out rather than assumed, and this collection updates when a provider changes its signup.',
    metaDesc: '{n} LLM APIs you can use free with no SMS or phone verification, filtered live from a dated dataset. Dataset of {date}.',
    title: 'Free LLM APIs with no phone verification',
    h1: 'Free LLM APIs with no phone number required',
    desc: 'LLM APIs you can use free with no SMS/phone verification — a live slice of a continuously-verified dataset.',
    intro: 'Providers whose free access you can use **without phone verification** (`phone_required: false`). Providers that gate signup behind a phone number, or whose rule is not known, are left out.',
    guides: ['free-llm-api-no-signup', 'free-llm-api-no-credit-card-no-phone'],
    faq: [
      { q: 'Is there a free LLM API with no phone verification?', a: 'Yes — every provider on this page either asks for no phone number at signup or gives its listed free access without an account, according to its own docs. A provider whose rule is not known is not listed.' },
      { q: 'Do these APIs need any account at all?', a: 'Some do: they ask for an email or a sign-in with an existing account, only not for a phone number. Others give their free access with no account.' },
      { q: 'How often does this collection change?', a: 'It is a live filter of the dataset: it is regenerated whenever the dataset changes, and every row shows the day its source was read.' },
      { q: 'How do I report a mistake?', a: 'Open an issue on GitHub with the row and the evidence; the maintainers re-read the provider’s own page.' },
    ],
  },
  {
    slug: 'anonymous-access',
    answer: '{n} of {total} tracked providers say on their own pages that their API can be called with no account, through an anonymous endpoint or a shared key. Anonymous use has the tightest limits and lowest priority, and each row quotes the sentence it rests on. Providers whose pages do not say so are left out.',
    metaDesc: '{n} AI APIs whose own pages say they can be called with no account: anonymous endpoint or shared key, each with the quoted sentence. Dataset of {date}.',
    title: 'Free AI APIs with no account needed',
    h1: 'Free AI APIs you can call with no account',
    desc: 'APIs whose own pages say they work with no account at all: an anonymous endpoint or a shared public key. Each row quotes the provider. A live slice of a verified dataset.',
    intro: 'Providers whose **own page says the API can be called with no account** (`anonymous_access`: the page, the day it was read and the sentence). Expect the lowest limits and queue priority. A provider whose pages do not say it is not listed, which never means it needs an account.',
    header: 'Each row ends with the provider’s own sentence about anonymous access and any condition its pages attach to it.',
    rowMark: (p) => anonMark(p.anonymous_access),
    guides: ['free-llm-api-no-signup', 'free-llm-api-no-credit-card-no-phone'],
    faq: [
      { q: 'Can I call an AI API with no account at all?', a: 'Yes, a few providers allow it, according to their own pages: each row on this page quotes the sentence and the day it was read. Anonymous use has the tightest limits and the lowest priority.' },
      { q: 'Is anonymous access the same as no signup form?', a: 'No. A provider that asks for no card and no phone may still want an email or a sign-in; the no-card and no-phone collections include those. This page lists only APIs that work with no account.' },
      { q: 'How often does this collection change?', a: 'It is a live filter of the dataset: it is regenerated whenever the dataset changes, and every row shows the day its source was read.' },
      { q: 'How do I report a mistake?', a: 'Open an issue on GitHub with the row and the evidence; the maintainers re-read the provider’s own page.' },
    ],
  },
  {
    slug: 'commercial-use',
    answer: '{n} of {total} tracked free tiers say commercial or production use is allowed, according to each provider’s own terms. Tiers for evaluation only, tiers that allow it only under a condition and tiers whose terms do not say are left out. Confirm with the provider before you launch.',
    metaDesc: '{n} free LLM API tiers that allow production use, checked against each provider’s terms. Dataset of {date}.',
    title: 'Free LLM APIs for commercial use',
    // The question as it is asked and the count (AEO baseline, 27 Nov 2026). `title` stays the short name of the chips.
    pageTitle: 'Free LLM API for commercial use: what each provider’s terms allow ({n} checked)',
    h1: 'Free LLM API for commercial use: what each provider’s terms allow ({n} checked)',
    desc: 'Free LLM API tiers that permit production/commercial use — not restricted to evaluation. Verified against each provider’s terms.',
    intro: 'Free tiers that **allow commercial/production use** (`commercial_ok: true`). Evaluation-only tiers (`commercial_ok: false`), tiers that allow it only under a condition (`"conditional"`) and tiers whose terms do not say are deliberately left out — read their rows in the main list for the restriction.',
    guides: ['openai-compatible-free-apis', 'free-llm-api-without-credit-card', 'choose-free-llm-api-for-production'],
    faq: [
      { q: 'Can I use this collection in a commercial product?', a: 'Yes. Free LLM API Hub and its dataset are MIT licensed, so you can reuse, fork and adapt them, including commercially. A link back is appreciated but not required. Each provider’s page has a Commercial use line that reads allowed, allowed with conditions, evaluation only or not stated, and the explorer on the home page marks allowed and evaluation only with an icon. Not stated means the provider’s terms, as we read them, do not say that commercial use is allowed: some terms do not clearly say so, and for other providers the question is still open. It is not a permission. The data describes other companies’ free tiers, whose terms change without notice, so confirm against the provider’s own docs before you ship. This dataset is independent: it is not affiliated with, endorsed by or sponsored by any provider on it, and it is not legal advice.' },
      { q: 'Which free LLM APIs allow commercial use?', a: 'Every provider on this page permits commercial/production use on its free tier (`commercial_ok: true`), confirmed against its own terms. Tiers for evaluation only and tiers that allow it only under a condition are excluded.' },
      { q: 'Is a free tier safe to ship to production?', a: 'Check the rate limits and whether the free tier is renewing or a one-time credit — both are on each provider’s row. For steady load, a renewing free tier or a paid plan is safer than a trial credit.' },
      { q: 'How often does this collection change?', a: 'It is a live filter of the dataset: it is regenerated whenever the dataset changes, and every row shows the day its source was read.' },
      { q: 'How do I report a mistake?', a: 'Open an issue on GitHub with the row and the evidence; the maintainers re-read the provider’s own page.' },
    ],
  },
  {
    slug: 'openai-compatible',
    answer: '{n} of {total} tracked free APIs accept OpenAI-style requests, so you point the OpenAI SDK at a new base_url and key and keep your code. The table gives each provider’s base URL. Compatibility can be partial: the catch column notes limits.',
    metaDesc: '{n} free LLM APIs with an OpenAI-compatible endpoint: change base_url and key, keep your SDK. Dataset of {date}.',
    title: 'OpenAI-compatible free LLM APIs',
    h1: 'Free LLM APIs with an OpenAI-compatible endpoint',
    desc: 'Free LLM APIs that expose an OpenAI-compatible endpoint — point the OpenAI SDK at a new base_url and you are done.',
    intro: 'These providers expose an **OpenAI-compatible endpoint** (`openai_compatible: true`), so migrating is usually a one-line change: keep the OpenAI SDK, swap `base_url` and `api_key`. Grab each provider’s exact base URL from its linked docs.',
    quickstart: true,
    guides: ['openai-compatible-free-apis', 'openai-api-alternatives'],
    faq: [
      { q: 'What does OpenAI-compatible mean?', a: 'The API accepts the same request format as OpenAI’s <code>/chat/completions</code>, so the OpenAI SDK works by changing only <code>base_url</code> and the API key.' },
      { q: 'Is every feature supported?', a: 'Not necessarily: compatibility can be partial, and a feature a provider lacks fails at the provider. Read the catch on each row.' },
      { q: 'How often does this collection change?', a: 'It is a live filter of the dataset: it is regenerated whenever the dataset changes, and every row shows the day its source was read.' },
      { q: 'How do I report a mistake?', a: 'Open an issue on GitHub with the row and the evidence; the maintainers re-read the provider’s own page.' },
    ],
  },
  {
    slug: 'always-free',
    answer: '{n} of {total} tracked providers list models at $0 on a perpetual basis, with no trial window counting down. That describes what the provider says today, not a promise: prices and limits can change, so each row shows the day it was read.',
    metaDesc: '{n} LLM APIs with models priced at $0 on an ongoing basis, not a trial countdown. Dataset of {date}.',
    title: 'Permanently free LLM APIs',
    h1: 'Permanently free LLM APIs (no trial clock)',
    desc: 'LLM APIs with models priced at $0 on an ongoing basis — no trial window counting down. Verified from a live dataset.',
    intro: 'Providers with models that are **free on a permanent basis** (`free_type: perpetual`) — not a trial credit that runs out. Rate limits still apply; check each row.',
    faq: [
      { q: 'Are there LLM APIs that are free with no trial clock?', a: 'Yes — the providers on this page list models at $0 on a perpetual basis, according to their own pages. Rate limits still apply.' },
      { q: 'Does permanently free mean free forever?', a: 'No. It describes what the provider says today; prices and limits can change, so every row shows the day it was read.' },
      { q: 'How often does this collection change?', a: 'It is a live filter of the dataset: it is regenerated whenever the dataset changes, and every row shows the day its source was read.' },
      { q: 'How do I report a mistake?', a: 'Open an issue on GitHub with the row and the evidence; the maintainers re-read the provider’s own page.' },
    ],
  },
  {
    slug: 'multimodal',
    answer: '{n} of {total} tracked free tiers go beyond text: vision, image, speech, embeddings, rerank or OCR. The What’s free column describes each tier and the catch column its limits. The guides linked below go deeper on each modality, with the limits side by side.',
    metaDesc: '{n} free API tiers beyond text: vision, image, audio, embeddings, rerank and OCR. Dataset of {date}.',
    title: 'Free multimodal LLM APIs',
    h1: 'Free multimodal APIs — vision, audio, embeddings',
    desc: 'Free API tiers that go beyond text: vision, image, audio/speech, embeddings and rerank. A live slice of a verified dataset.',
    intro: 'Free tiers that reach **beyond plain text** — vision, image, audio/speech, embeddings or rerank on the free plan.',
    guides: ['free-embeddings-apis', 'free-speech-to-text-apis', 'free-image-generation-apis', 'free-ocr-document-ai-apis'],
    faq: [
      { q: 'Are there free APIs for images, speech and embeddings — not just text?', a: 'Yes — the providers here reach beyond text on their free tier: vision, image generation, speech (STT/TTS), embeddings or rerank. See the modality-specific guides linked above.' },
      { q: 'Can one free API cover several modalities?', a: 'Some do: a provider can span text, vision, audio and embeddings on a single free key. The What’s free column of each row says which modalities that provider offers free.' },
      { q: 'How often does this collection change?', a: 'It is a live filter of the dataset: it is regenerated whenever the dataset changes, and every row shows the day its source was read.' },
      { q: 'How do I report a mistake?', a: 'Open an issue on GitHub with the row and the evidence; the maintainers re-read the provider’s own page.' },
    ],
  },
  {
    slug: 'no-training',
    answer: 'Only providers with a sentence of their own saying they do not train on prompts are listed: {n} of {total}. Each provider page cites its source and read date. A provider that says nothing is not listed, which does not mean it trains. Many sources do not say if it covers the free plan.',
    metaDesc: '{n} of {total} tracked providers say in their own terms that they do not train on your prompts. Source and date on each provider page.',
    title: 'Free LLM APIs that say they do not train on your prompts',
    h1: 'Free LLM APIs that say they do not train on your prompts',
    desc: 'Free LLM and AI APIs whose own terms or privacy page say they do not use your prompts to train their models; each provider’s page on this site cites the source and the day it was read. A live slice of a verified dataset.',
    intro: 'Providers whose **own page says they do not train on your prompts** (`data_policy.trains_on_prompts: false`). Each provider’s own page on this site shows the page its policy rests on (a link, with the day it was read). Read the conditions: some say it only holds unless you opt in, or in a privacy notice rather than a contract. Providers that do not state it are not listed, which never means they train.',
    // A row is the provider's own sentence; whether it covers the free plan is a separate fact, shown per row (see planMark).
    header: 'Each row is the provider’s own sentence. Many sources do not say whether it covers the free plan; read the row’s note.',
    rowMark: (p) => planMark(p.data_policy),
    guides: ['choose-free-llm-api-for-production'],
    faq: [
      { q: 'Which free LLM APIs say they do not train on my prompts?', a: 'The providers on this page, each according to its own terms or privacy page, cited with the day it was read on the provider’s page on this site. The wording differs: for some it holds only while you have not opted in to training, and a privacy notice is not a contract.' },
      { q: 'Does a provider missing from this collection train on my data?', a: 'Not necessarily. A provider is missing when its own page says it may train on prompts, says nothing we could cite, or could not be read. Check the provider before you send sensitive data.' },
      { q: 'How often does this collection change?', a: 'It is a live filter of the dataset: it is regenerated whenever the dataset changes, and every row shows the day its source was read.' },
      { q: 'How do I report a mistake?', a: 'Open an issue on GitHub with the row and the evidence; the maintainers re-read the provider’s own page.' },
    ],
  },
  {
    slug: 'renewing-free-tier',
    answer: '{n} of {total} tracked providers give a free allowance that renews: a daily or monthly quota or credit that resets, not a one-time balance. Renewing does not mean unlimited — limits are hard and some tiers are evaluation-only, so read the Type and catch columns. This collection is a live filter.',
    metaDesc: '{n} AI APIs whose free allowance renews instead of running out once, filtered live from a dated dataset. Dataset of {date}.',
    title: 'Free LLM APIs whose free tier renews',
    h1: 'Free LLM APIs with a renewing free allowance',
    desc: 'LLM and AI APIs whose free allowance resets (daily, monthly or per minute) instead of running out once — a live slice of a verified dataset.',
    intro: 'Providers whose free access **renews**: a quota (`free_type: renewing-quota`) or a credit (`free_type: recurring-credit`) that resets on a schedule. One-time signup credits and permanently free models are listed in other collections. A renewing allowance can still be evaluation-only (for example Cohere) — read the catch.',
    guides: ['free-llm-api-without-credit-card', 'openai-compatible-free-apis'],
    faq: [
      { q: 'Which free LLM APIs reset their limits?', a: 'The providers on this page: their free allowance renews on a schedule rather than being a one-time credit.' },
      { q: 'Is a renewing allowance the same as permanently free?', a: 'No. Permanently free (see that collection) means models priced at $0 with no trial window; a renewing allowance resets and may change or carry commercial restrictions.' },
      { q: 'How often does this collection change?', a: 'It is a live filter of the dataset: it is regenerated whenever the dataset changes, and every row shows the day its source was read.' },
      { q: 'How do I report a mistake?', a: 'Open an issue on GitHub with the row and the evidence; the maintainers re-read the provider’s own page.' },
    ],
  },
  {
    slug: 'free-signup-credit',
    answer: '{n} of {total} tracked providers start you with a one-time credit or token balance rather than a renewing quota. It is the right choice for a prototype or an evaluation, and it ends: check whether it expires and whether a card is needed.',
    metaDesc: '{n} AI APIs that start with a one-time free credit, filtered live from a dated dataset. Dataset of {date}.',
    title: 'Free LLM APIs with a free signup credit',
    h1: 'Free LLM APIs that start with a free credit',
    desc: 'AI APIs that give a one-time free credit or token balance at signup, which runs out instead of renewing — a live slice of a verified dataset.',
    intro: 'Providers whose free access is a **one-time credit** (`free_type: trial-credit`): it is spent, not renewed. Renewing allowances are in their own collection. Some credits expire, with windows from 30 days to a year in the dataset, and a provider that has not been re-verified is left out.',
    guides: ['free-llm-api-without-credit-card'],
    faq: [
      { q: 'Do free signup credits expire?', a: 'Some do, with windows from 30 days to a year in the dataset; others say the credit does not expire. Each row shows the catch.' },
      { q: 'Is a signup credit the same as a free tier?', a: 'No. A credit is a balance that runs out; a free tier renews or is permanent. See the renewing and permanently free collections.' },
      { q: 'How often does this collection change?', a: 'It is a live filter of the dataset: it is regenerated whenever the dataset changes, and every row shows the day its source was read.' },
      { q: 'How do I report a mistake?', a: 'Open an issue on GitHub with the row and the evidence; the maintainers re-read the provider’s own page.' },
    ],
  },
];

export const COLLECTIONS = SHARED_COLLECTIONS.map(({ slug, filter }) => {
  const copy = COLLECTION_COPY.find((c) => c.slug === slug);
  if (!copy) throw new Error(`Missing collection copy: ${slug}`);
  return { ...copy, filter };
});
if (COLLECTION_COPY.length !== COLLECTIONS.length) throw new Error('Collection copy and filters must cover the same collections');

// The plan mark of a data_policy row. `plan_named` is an optional field (true | false | null) that records whether the source
// itself names the plan; until it is set the row says it was not checked, never that the source names no plan.
export function planMark(dp) {
  if (dp && dp.plan_named === true) return 'plan named in the source';
  if (dp && dp.plan_named === false) return 'plan not named in the source';
  return 'plan: not checked yet';
}

// The row mark of an anonymous_access row: the provider's own sentence, its reading date and any condition, as plain text
// (both table renderers escape it).
export function anonMark(aa) {
  if (!aa) return '';
  return `“${aa.quote}” (read ${humanDate(aa.checked) || aa.checked})${aa.note ? ` — ${aa.note}` : ''}`;
}

/** The quickstart of the OpenAI-compatible collection: a concrete, runnable example drawn from the data. */
export function quickstartExample(providers) {
  // Concrete, runnable example drawn from the data (Groq: verified, no card, well-known free models).
  const QUICKSTART_EXAMPLE = providers.find((p) => p.slug === 'groq' && p.openai_base_url) || providers.find((p) => p.openai_base_url);
  const QS_BASE = QUICKSTART_EXAMPLE ? QUICKSTART_EXAMPLE.openai_base_url : 'https://<provider-base-url>/v1';
  const QS_NAME = QUICKSTART_EXAMPLE ? QUICKSTART_EXAMPLE.name : 'the provider';
  const QS_MODEL = QUICKSTART_EXAMPLE && QUICKSTART_EXAMPLE.slug === 'groq' ? 'llama-3.1-8b-instant' : '<a-free-model>';
  const QS_PYTHON = pythonChatQuickstart(QS_BASE, QS_MODEL);
  const QS_CURL = curlChatQuickstart(QS_BASE, QS_MODEL, { apiKeyVariable: 'YOUR_FREE_API_KEY', spacedJson: true });
  return { name: QS_NAME, python: QS_PYTHON, curl: QS_CURL };
}
