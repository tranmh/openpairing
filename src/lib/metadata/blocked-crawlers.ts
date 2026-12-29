/**
 * Crawlers that get nothing (`Disallow: /`). Production logs of 2026-12-21
 * (Caddy access log, 8.8 h): ExaSearchBot alone sent 46 % of all requests,
 * walking the whole DWZ archive; the SEO backlink crawlers and the AI training
 * crawlers bring no visitors either. Only bots that read robots.txt stop here
 * — the rest is blocked in Cloudflare (WAF rules).
 *
 * Deliberately NOT listed: search engines (Googlebot, Bingbot, …) and the
 * user-initiated assistants (Claude-User, ChatGPT-User, Perplexity-User),
 * which fetch a page because a person asked — `/api/mcp` is a feature.
 */
export const BLOCKED_CRAWLERS = [
  // AI search / training crawlers
  "ExaSearchBot",
  "GPTBot",
  "ClaudeBot",
  "anthropic-ai",
  "CCBot",
  "Bytespider",
  "Meta-ExternalAgent",
  "Google-Extended",
  "Applebot-Extended",
  "PerplexityBot",
  "Amazonbot",
  "Amzn-SearchBot",
  "cohere-ai",
  "Diffbot",
  "omgili",
  "img2dataset",
  // SEO backlink crawlers
  "MJ12bot",
  "AhrefsBot",
  "SemrushBot",
  "SERankingBacklinksBot",
  "DotBot",
  "DomainIndexPOC",
] as const;
