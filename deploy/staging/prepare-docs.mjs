import { readFileSync, writeFileSync } from 'node:fs';
import { parse } from 'yaml';
const spec = parse(readFileSync('openapi.yaml', 'utf8'));
if (!spec?.openapi || !spec?.info || !spec?.paths) throw new Error('Invalid OpenAPI document');
// Preserve the tracked spec. Serve a derived staging copy with a same-origin server.
spec.servers = [{ url: '/', description: 'Same-origin cloud staging; only implemented Core endpoints are available' }];
spec.info.description = `${spec.info.description || ''}

STAGING: Read-only API contract documentation. Payment/Notification and pending endpoints may not be deployed. /internal routes are not exposed. Try it out is disabled.`;
writeFileSync('openapi.json', JSON.stringify(spec));
