// Offline CONTENT migration preflight. This is not an importer or an authentication boundary.
const keys = ['owners','workspaces','campaigns','items','scenes','links','wallets','transactions','jobs'];
const validId = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(value);
const effect = {
 grant: amount => amount > 0, purchase: amount => amount > 0,
 reserve: amount => amount < 0, refund: amount => amount > 0, consume: amount => amount === 0,
};
const terminal = new Set(['completed','failed','cancelled','refunded']);
export function checkContentMigration(input) {
 if (!input || input.mode !== 'synthetic-rehearsal' || keys.some(k => !Array.isArray(input[k]) ||
     input[k].length > 10000 || input[k].some(r => !r || typeof r !== 'object' || Array.isArray(r))))
  throw new TypeError('Expected a bounded synthetic CONTENT rehearsal');
 const issues = new Map();
 const problem = code => issues.set(code, (issues.get(code) ?? 0) + 1);
 function index(rows, field) {
  const map = new Map();
  for (const row of rows) {
   const id = row[field];
   if (!validId(id) || map.has(id)) problem('invalid_or_duplicate_key');
   else map.set(id, row);
  }
  return map;
 }
 const owners = index(input.owners, 'id'), workspaces = index(input.workspaces, 'id');
 const campaigns = index(input.campaigns, 'id'), items = index(input.items, 'id');
 index(input.scenes, 'id'); index(input.jobs, 'id');
 const links = index(input.links, 'ownerId'), wallets = index(input.wallets, 'ownerId');
 index(input.transactions, 'eventId'); index(input.transactions, 'idempotencyKey');
 if (!owners.size) problem('empty_owner_inventory');
 const destination = new Set();
 for (const link of input.links) {
  if (!owners.has(link.ownerId) || !validId(link.principalId) || !validId(link.tenantId) ||
      link.product !== 'content' || link.ownerBinding !== 'verified_provider_subject' ||
      link.active !== true) problem('unverified_content_owner');
  if (destination.has(link.principalId)) problem('duplicate_destination_principal');
  destination.add(link.principalId);
 }
 for (const ownerId of owners.keys()) {
  if (!links.has(ownerId)) problem('missing_owner_binding');
  if (!wallets.has(ownerId)) problem('missing_wallet_snapshot');
 }
 for (const workspace of workspaces.values())
  if (!owners.has(workspace.ownerId)) problem('orphan_workspace');
 for (const campaign of campaigns.values())
  if (!owners.has(campaign.ownerId) || workspaces.get(campaign.workspaceId)?.ownerId !== campaign.ownerId)
   problem('campaign_owner_mismatch');
 for (const item of items.values())
  if (!campaigns.has(item.campaignId)) problem('orphan_content_item');
 for (const scene of input.scenes)
  if (!items.has(scene.itemId)) problem('orphan_scene');
 for (const job of input.jobs) {
  if (!owners.has(job.ownerId) || (job.campaignId && campaigns.get(job.campaignId)?.ownerId !== job.ownerId))
   problem('job_owner_mismatch');
  if (!terminal.has(job.status)) problem('job_needs_disposition');
 }
 const sums = new Map();
 for (const row of input.transactions) {
  if (!wallets.has(row.ownerId)) problem('ledger_without_wallet');
  if (!Number.isSafeInteger(row.amount) || !Object.hasOwn(effect,row.type) || !effect[row.type](row.amount)) {
   problem('unknown_credit_semantics'); continue;
  }
  const total = (sums.get(row.ownerId) ?? 0n) + BigInt(row.amount);
  sums.set(row.ownerId,total);
 }
 for (const wallet of wallets.values()) {
  if (!owners.has(wallet.ownerId)) problem('orphan_wallet');
  if (!Number.isSafeInteger(wallet.balance) || wallet.balance < 0) problem('invalid_balance_snapshot');
  else if (BigInt(wallet.balance) !== (sums.get(wallet.ownerId) ?? 0n))
   problem('wallet_ledger_mismatch');
 }
 return {
  mode: 'synthetic-rehearsal', canWrite: false, canActivateCredits: false,
  verdict: issues.size ? 'hold' : 'eligible_for_manual_review',
  counts: Object.fromEntries(keys.map(key => [key,input[key].length])),
  issues: Object.fromEntries([...issues.entries()].sort(([a],[b])=>a.localeCompare(b))),
 };
}
