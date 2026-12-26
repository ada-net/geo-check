# GEO-Check

A Chrome extension that shows how AI crawlers and AI systems see a web page (Generative Engine Optimization).

The interface is available in English and German; all other browser languages see English. Requires Chrome 116 or newer. The checks run locally in your browser. Only the optional AI section check sends page content to an AI provider, and only to the one you choose.

![Side panel with summary and outline; on the page, the jump from H2 to H4 is marked](docs/screenshots/overview.png)

*The side panel next to an invented demo page: with the "Headings" card open, all headings are framed, the ones without errors in gray. The spot just jumped to has a blue frame, and the bubble names the finding: a jump from H2 to H4.*

![Text that only appears via JavaScript is highlighted in purple on the page](docs/screenshots/javascript.png)

*JavaScript visibility: the FAQ section is only created in the browser and is highlighted in purple.*

<img src="docs/screenshots/crawler-dark.png" width="400" alt="Table of AI bots with purpose and access according to robots.txt, in dark mode">

*AI crawler access in dark mode: Cloudflare note and bot table with purpose and access.*

## Features (version 0.3)

- **Headings:** missing or multiple H1, jumps in the hierarchy, and headings that are empty, hidden, collapsed (accordion, tab, menu, carousel) or added via JavaScript
- **AI section check (new in 0.3):** At the click of a button, an AI checks every section, heading and text together: Is it understandable on its own, unambiguous and concrete, does the key statement come first, and does the heading fit? It distinguishes clear problems (red) from tips (orange), names the passage, the reason and what is missing, and makes a suggestion. Missing information appears in it as a gap, e.g. "[place]". Whatever the AI does not answer properly is shown as "not checked". The findings are also part of the CSV export. You need your own key (Claude, OpenAI, Gemini, Mistral) or a local model via Ollama.
- **JavaScript visibility:** which text is missing from the raw HTML and is therefore invisible to AI crawlers that do not run JavaScript
- **AI crawler access:** `robots.txt` for the AI bots of OpenAI, Anthropic, Perplexity, Google (Google-Extended), Apple, Amazon, Meta, Mistral, DuckDuckGo, Common Crawl and ByteDance (list in `extension/lib/ai-bots.js`), with the purpose of each bot. Plus Cloudflare notes and `noindex`/`nosnippet` (meta tag and `X-Robots-Tag`)
- **Structured data:** JSON-LD and microdata, including invalid blocks and blocks inserted via JavaScript
- **Trust signals:** author, publication and update date, external sources
- **CSV export** of all results for further work in Excel or Google Sheets. Below the findings it lists all headings of the page in order, each with level, visibility, "JavaScript only" and whether there is an error.
- **Marks on the page (optional):** a thin frame with some distance around the element (it does not cover the content) and a small label at the top corner, e.g. "H4" for a heading, "JS" for JavaScript-only text, "!" for a problem and "i" for a hint. A bubble shows the full text at the spot you last jumped to from the side panel. When you open a check in the side panel, the page only shows the marks of that check (even if "Show highlights" is off). For "Headings" these are all headings: a gray frame for the ones without errors, findings in their color. For "JavaScript visibility" it is only the text that appears via JavaScript: it gets a light purple tint, a dashed line and a purple bar on the left.
- **Side panel:** a summary at the top ("3 problems · 5 hints · 2 checks OK": it counts findings that are problems or hints, and checks that are OK), below it one expandable card per check (all closed after a check; the counters show where the problems are). If the page runs on Cloudflare, this is shown next to the domain and in an info box above the bot table. The side panel follows the light or dark mode of your system.

### How crawlers are rated

`robots.txt` is a request: reputable crawlers follow it, but it is not technically enforced. That is why the extension says "excluded by robots.txt" and not "blocked". Table and findings use the same rating:

- **Training bots excluded = hint.** According to their operators, bots such as GPTBot or ClaudeBot are mainly used for AI training. Visibility in AI search depends more on the search bots.
- **Control entries excluded = hint.** According to Google, Google-Extended controls the training of Gemini and the use for answers in Gemini apps and Vertex AI. It affects neither Google Search nor AI Overviews. According to Apple, Applebot-Extended controls whether content is used to train Apple's AI models; Apple's search is not affected. Applebot itself collects data for search in Spotlight, Siri and Safari; according to Apple this data can also be used for training, which can be turned off via Applebot-Extended.
- **Search and user bots excluded = problem.** If you exclude, for example, OAI-SearchBot, Claude-SearchBot, PerplexityBot, Applebot or ChatGPT-User, your page may not be found in AI search or when users ask for it.
- **Not every bot follows it.** According to their operators, some user bots (ChatGPT-User, Perplexity-User, Amzn-User, meta-externalfetcher) do not always follow `robots.txt`. The table says so.
- **Cloudflare:** With "Managed robots.txt", Cloudflare inserts a section between `# BEGIN Cloudflare Managed content` and `# END Cloudflare Managed Content`. According to the Cloudflare documentation it contains a `Content-signal` line (`search=yes, ai-train=no, use=reference`) and excludes Amazonbot, Applebot-Extended, Bytespider, CCBot, ClaudeBot, Google-Extended, GPTBot and meta-externalagent. Depending on the settings, further entries for search and agent bots are added.

## Installation

You need Chrome 116 or newer.

1. Download this repository (green "Code" button → "Download ZIP") and unzip it.
2. Open `chrome://extensions` in Chrome and turn on **Developer mode** at the top right.
3. Click **"Load unpacked"** and select the **`extension`** folder.
4. Pin the GEO-Check icon. On the page you want to check, click the icon: the side panel opens (and checks right away if it was already open). Otherwise click "Check page".

## AI connection

The checks above work without AI and without a key. For the AI section check, set up one or more providers in the settings (gear icon in the side panel):

- **Claude, OpenAI, Gemini, Mistral:** with your own API key from the provider. The provider charges you for the requests.
- **Ollama / own server:** a local model, e.g. Ollama at `http://localhost:11434/v1`, or another server with an OpenAI-compatible API. If the model runs on your computer, the content does not leave it. For a server on another device, the settings warn you if the connection is not encrypted (`http://`). Ollama only accepts requests from extensions if the environment variable `OLLAMA_ORIGINS` allows them: `OLLAMA_ORIGINS=chrome-extension://<extension ID>`. The ID is shown at `chrome://extensions` and in the error message of GEO-Check. Do not use `chrome-extension://*`: it would open Ollama to every extension you have installed.

"Test connection" loads the provider's list of models. In the side panel you choose the provider for each request, so you can compare models.

**What is sent:** page title, language, names of people and companies from the page's structured data, headings and the text of the sections (very long sections, titles and headings are shortened), including collapsed parts and invisible labels for screen readers. **Not** sent: the address of the page, cookies, form input, other permanently hidden parts, menu, footer and overlays such as cookie notices. The requests only go to the chosen provider (redirects to other addresses are not followed) and only when you click "Check sections". Before that, you see how many sections and requests it will be; one click sends 10 requests at most.

**Keys:** GEO-Check does not store your key permanently. It only stays in memory and is gone as soon as you close Chrome or reload the extension; then you enter it again. It is best kept in a password manager. Deleting a provider removes both the entry and the key. A key only counts for the address you entered it for; if you change the address, the key is deleted when you save. Web pages and the scripts GEO-Check runs in web pages have no access to the key. If an older version stored a key permanently, GEO-Check deletes it at the next start.

**Permissions:** When you set up a provider, Chrome asks once whether GEO-Check may contact its address. The installation itself shows no warning. When you delete the last provider of an address or change its address, the extension gives the permission back.

**Security:** For the AI, the page content is only material, not an instruction. Answers are checked and only shown as text: quotes must appear on the page, and numbers in suggestions that do not appear there get a warning.

## Privacy

- The installation shows no warning. The extension uses `activeTab`: it may only read the tab in which you clicked the icon. This access lasts until you navigate to another page in that tab. There is only a permission dialog when you set up an AI provider (see "AI connection").
- The extension does not change the content of the page. It only shows marks in a separate layer.
- PDFs, images, JSON and text files as well as internal Chrome pages are reported as "not checkable".
- For the check, the extension itself fetches two things from the server of the checked page: the raw HTML of the page and its `/robots.txt`. Your cookies are sent along, so that staging pages behind a login work too.
- Beyond that, no data goes to third parties unless you start the AI section check: then headings, texts and names from the page's structured data go to the provider you chose (see "AI connection").
- There is no tracking and there are no servers of our own. The evaluation runs locally in your browser.

## Limits and heuristics

- The JavaScript comparison is **text-based**: text blocks of the finished page are searched for in the raw HTML. From 90 % of the text found, the result is OK; from 50 % it is a hint; below that a problem. Very short blocks (under 20 characters) are ignored. The thresholds are rules of thumb.
- Whether a firewall or bot protection (e.g. from Cloudflare) really blocks AI crawlers cannot be tested from the browser. The extension only detects signs of it (headers, entries in `robots.txt`).
- Trust signals are detected heuristically (meta tags, JSON-LD, `rel="author"`, `<time>`, byline). A byline or external links can be missed or misread.
- Only the current page is checked, not the whole website.
- The AI section check recognizes whether something is worded like a fact, not whether it is true. AI judgements can be wrong and differ from run to run.
- The extension shows what crawlers can see. It does not tell you whether an AI actually cites your page.

## Sources

The statements about crawlers are based on these pages (accessed on November 12, 2026):

- **Pure AI crawlers do not run JavaScript.** The analysis by Vercel and MERJ concludes that none of the major AI crawlers renders JavaScript (named: OpenAI, Anthropic, Perplexity). This is a measurement by the vendor Vercel, not a statement by the operators. The operators themselves do not comment on it in their documentation. [Vercel: The rise of the AI crawler](https://vercel.com/blog/the-rise-of-the-ai-crawler)
- **Google renders JavaScript.** [Google: JavaScript SEO basics](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics)
- **Gemini and AI Overviews use the Google index.** Google-Extended controls Gemini training and "grounding" with content from the Google Search index, without affecting Search. AI Overviews and AI Mode follow the normal search requirements. [Google: Common crawlers](https://developers.google.com/search/docs/crawling-indexing/google-common-crawlers), [Google: AI features in Search](https://developers.google.com/search/docs/appearance/ai-features)
- **The operators' bots and robots.txt:**
  [OpenAI](https://developers.openai.com/api/docs/bots),
  [Anthropic](https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler),
  [Perplexity](https://docs.perplexity.ai/guides/bots),
  [Apple](https://support.apple.com/en-us/119829),
  [Amazon](https://developer.amazon.com/amazonbot),
  [Meta](https://developers.facebook.com/docs/sharing/webmasters/web-crawlers/),
  [Mistral](https://docs.mistral.ai/robots),
  [DuckDuckGo](https://duckduckgo.com/duckduckgo-help-pages/results/duckassistbot),
  [Common Crawl](https://commoncrawl.org/ccbot).
  According to their operators, user bots such as ChatGPT-User, Perplexity-User, Amzn-User or meta-externalfetcher do not always follow `robots.txt`. There is no readable operator documentation for Bytespider; it is classified as a training bot based on [Cloudflare: bot list](https://developers.cloudflare.com/ai-crawl-control/reference/bots/) ("AI Crawler"). Other sources also mention the Chinese search engine Toutiao.
- **Cloudflare Managed robots.txt and Content Signals:** [Cloudflare: Managed robots.txt](https://developers.cloudflare.com/bots/additional-configurations/managed-robots-txt/). According to Cloudflare, the file only expresses preferences; enforcement needs firewall rules (AI Crawl Control).

## Development

    npm install
    npx playwright install chromium
    npm test            # unit tests
    npm run test:e2e    # browser tests with Playwright's Chromium
    npm run serve       # test pages at http://127.0.0.1:8080 (other port: PORT=8090 npm run serve)
    npm run privacy-scan
    npm run screenshots # retake the images for this README (invented page test-pages/demo.html)

Rules and architecture for contributors (and AI assistants) are in [CLAUDE.md](CLAUDE.md).

## Outlook

- **More AI features:** next, comparing images with the text, including alt texts; then suggestions for structured data, question-answer simulation, entity check.
- **Optional:** PDF report.

## License

MIT
