// purpose: training = training data, search = AI search, user = fetch on behalf of a user,
// control = control entry only (does not crawl itself, only regulates the use for AI training)
// respectsRobots: true = the operator names robots.txt as the way to exclude the bot, 'partial' = not always, according to the operator,
// false = usually not, according to the operator. If the field is missing, the operator makes no clear statement.
// Sources (accessed on 2026-11-12):
//   OpenAI:     https://developers.openai.com/api/docs/bots
//   Anthropic:  https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler
//   Perplexity: https://docs.perplexity.ai/guides/bots
//   Google:     https://developers.google.com/search/docs/crawling-indexing/google-common-crawlers
//   Apple:      https://support.apple.com/en-us/119829
//   Amazon:     https://developer.amazon.com/amazonbot
//   Meta:       https://developers.facebook.com/docs/sharing/webmasters/web-crawlers/
//   Mistral:    https://docs.mistral.ai/robots
//   DuckDuckGo: https://duckduckgo.com/duckduckgo-help-pages/results/duckassistbot
//   Common Crawl: https://commoncrawl.org/ccbot
//   ByteDance:  no readable operator documentation (checked on 2026-11-16). Cloudflare's list
//               (https://developers.cloudflare.com/ai-crawl-control/reference/bots/) has Bytespider as "AI Crawler"
//               (not "AI Search"), and Cloudflare's managed robots.txt has it among the training bots.
//               Third parties also mention the search engine Toutiao; it hardly matters for German-language
//               pages, hence "training". respectsRobots stays empty: reports that it ignores robots.txt
//               only come from third parties, not from the operator.
// Applebot: according to Apple for search in Spotlight, Siri and Safari; the data can also be used to train
//   Apple's models. Applebot-Extended controls the training, so Applebot stays "search".
export const AI_BOTS = [
  { token: 'GPTBot', vendor: 'OpenAI', purpose: 'training', respectsRobots: true },
  { token: 'OAI-SearchBot', vendor: 'OpenAI', purpose: 'search', respectsRobots: true },
  { token: 'ChatGPT-User', vendor: 'OpenAI', purpose: 'user', respectsRobots: 'partial' },
  { token: 'ClaudeBot', vendor: 'Anthropic', purpose: 'training', respectsRobots: true },
  { token: 'Claude-SearchBot', vendor: 'Anthropic', purpose: 'search', respectsRobots: true },
  { token: 'Claude-User', vendor: 'Anthropic', purpose: 'user', respectsRobots: true },
  { token: 'PerplexityBot', vendor: 'Perplexity', purpose: 'search' },
  { token: 'Perplexity-User', vendor: 'Perplexity', purpose: 'user', respectsRobots: false },
  { token: 'Google-Extended', vendor: 'Google', purpose: 'control', respectsRobots: true },
  { token: 'Applebot', vendor: 'Apple', purpose: 'search', respectsRobots: true },
  { token: 'Applebot-Extended', vendor: 'Apple', purpose: 'control', respectsRobots: true },
  { token: 'Amazonbot', vendor: 'Amazon', purpose: 'training', respectsRobots: true },
  { token: 'Amzn-SearchBot', vendor: 'Amazon', purpose: 'search', respectsRobots: true },
  { token: 'Amzn-User', vendor: 'Amazon', purpose: 'user', respectsRobots: 'partial' },
  { token: 'meta-externalagent', vendor: 'Meta', purpose: 'training', respectsRobots: true },
  { token: 'meta-webindexer', vendor: 'Meta', purpose: 'search' },
  { token: 'meta-externalfetcher', vendor: 'Meta', purpose: 'user', respectsRobots: 'partial' },
  { token: 'MistralAI-User', vendor: 'Mistral', purpose: 'user' },
  { token: 'DuckAssistBot', vendor: 'DuckDuckGo', purpose: 'search', respectsRobots: true },
  { token: 'CCBot', vendor: 'Common Crawl', purpose: 'training', respectsRobots: true },
  { token: 'Bytespider', vendor: 'ByteDance', purpose: 'training' },
];
