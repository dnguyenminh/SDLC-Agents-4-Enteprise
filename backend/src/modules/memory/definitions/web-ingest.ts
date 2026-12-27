/**
 * Web-ingest tool definition — mem_ingest_url (SA4E-478). Allowlisted domains only; disabled by default
 * (admin config screen: kbRag.webIngestEnabled + kbRag.webIngestAllowlist).
 */
export const WEB_INGEST_TOOLS = [
  {
    name: 'mem_ingest_url',
    description: 'Fetch an allowlisted web page, convert it to markdown and ingest it with provenance (URL, fetched_at, content_hash, trust tier web). '
      + 'Non-allowlisted, private/SSRF-risky, oversize or wrong-content-type URLs are refused with an explicit status and create no entry. '
      + 'The entry is held in quarantine until reviewed. Re-ingesting an unchanged URL creates no duplicate.',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Absolute http(s) URL whose domain is in the web-ingest allowlist' },
        type: { type: 'string', description: 'Entry type (default CONTEXT)' },
        tags: { type: 'string', description: 'Comma-separated extra tags' },
        scope: { type: 'string', description: 'USER | PROJECT | SHARED (default PROJECT)' },
        actor: { type: 'string', description: 'Attribution of the ingest (audit)' },
      },
      required: ['url'],
    },
  },
];
