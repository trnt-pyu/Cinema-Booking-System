import { readFileSync, writeFileSync } from 'node:fs';
const spec = JSON.parse(readFileSync('generated.json', 'utf8'));
if (!spec?.openapi || !spec?.info || !spec?.paths) throw new Error('Invalid OpenAPI document');
// Preserve the tracked spec. Serve a derived staging copy with a same-origin server.
spec.servers = [{ url: '/', description: 'Same-origin cloud staging; only implemented Core endpoints are available' }];
// Remove operation/path overrides that would point browsers at internal container hosts.
for(const item of Object.values(spec.paths)){
  delete item.servers;
  for(const [method,op] of Object.entries(item))if(['get','post','put','patch','delete','options','head','trace'].includes(method))delete op.servers;
}
spec.info.description = `${spec.info.description || ''}

STAGING: Read-only API contract documentation. Payment/Notification and pending endpoints may not be deployed. /internal routes are not exposed. Try it out is disabled.`;
writeFileSync('openapi.json', JSON.stringify(spec));
