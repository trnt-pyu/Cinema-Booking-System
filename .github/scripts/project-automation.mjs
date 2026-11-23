import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const STATUS_OPTIONS = {
  'In progress': '47fc9ee4',
  'In review': '780d5787',
  Done: '98236657',
};

/**
 * Quyết định trạng thái đích cho PR và Issue liên kết theo sự kiện GitHub.
 * Quy tắc quan trọng:
 * - KHÔNG chuyển Issue sang Done khi PR merge (kể cả PR ghi Refs #xx hay Closes #xx);
 *   Issue chỉ chuyển sang Done khi có sự kiện `issues.closed` thực tế.
 * - Review `approved` đưa PR (và open linked issues) về `In review`.
 * - Review `changes_requested` đưa PR (và open linked issues) về `In progress`.
 */
export function decideTransitions({
  eventName,
  eventAction,
  prDraft = false,
  prMerged = false,
  reviewState = '',
}) {
  if (eventName === 'issues') {
    if (eventAction === 'closed') return { prStatus: null, issueStatus: 'Done' };
    if (eventAction === 'assigned' || eventAction === 'reopened') {
      return { prStatus: null, issueStatus: 'In progress' };
    }
    return { prStatus: null, issueStatus: null };
  }

  if (eventName === 'pull_request') {
    if (eventAction === 'closed') {
      return prMerged ? { prStatus: 'Done', issueStatus: null } : { prStatus: null, issueStatus: null };
    }
    if (eventAction === 'converted_to_draft') {
      return { prStatus: 'In progress', issueStatus: 'In progress' };
    }
    if (eventAction === 'opened') {
      const target = prDraft ? 'In progress' : 'In review';
      return { prStatus: target, issueStatus: target };
    }
    if (eventAction === 'ready_for_review' || eventAction === 'review_requested') {
      return { prStatus: 'In review', issueStatus: 'In review' };
    }
    return { prStatus: null, issueStatus: null };
  }

  if (eventName === 'pull_request_review' && eventAction === 'submitted') {
    const state = String(reviewState).toLowerCase();
    if (state === 'changes_requested') {
      return { prStatus: 'In progress', issueStatus: 'In progress' };
    }
    if (state === 'approved') {
      return { prStatus: 'In review', issueStatus: 'In review' };
    }
  }

  return { prStatus: null, issueStatus: null };
}

/**
 * Trích xuất danh sách số Issue được tham chiếu trong PR body (Closes/Fixes/Resolves/Refs #123).
 */
export function extractLinkedIssueNumbers(prBody = '') {
  const linked = new Set();
  const regex = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?|refs?)\s+#(\d+)/gi;
  let match;
  while ((match = regex.exec(prBody || '')) !== null) {
    linked.add(Number(match[1]));
  }
  return [...linked];
}

/**
 * Chỉ cho phép cập nhật Issue khi:
 * - Chuyển sang Done từ sự kiện `issues.closed`.
 * - Chuyển sang In progress / In review chỉ khi Issue đang `open` (không kéo ngược Issue đã closed).
 */
export function shouldUpdateIssue({ eventName, issueState, targetStatus }) {
  if (!targetStatus) return false;
  if (targetStatus === 'Done') {
    return eventName === 'issues' && issueState === 'closed';
  }
  return issueState === 'open';
}

function defaultGhGraphql(query, vars) {
  const args = ['api', 'graphql', '-f', `query=${query}`];
  for (const [k, v] of Object.entries(vars)) {
    args.push('-f', `${k}=${v}`);
  }
  const out = execFileSync('gh', args, { encoding: 'utf8' });
  return JSON.parse(out);
}

function defaultFetchIssue(owner, repo, num) {
  return JSON.parse(
    execFileSync('gh', ['api', `repos/${owner}/${repo}/issues/${num}`], { encoding: 'utf8' }),
  );
}

function defaultFetchPullRequest(owner, repo, num) {
  return JSON.parse(
    execFileSync('gh', ['api', `repos/${owner}/${repo}/pulls/${num}`], { encoding: 'utf8' }),
  );
}

export function runAutomation(config, deps = {}) {
  const {
    projectId,
    statusFieldId,
    statusOptions = STATUS_OPTIONS,
    eventName,
    eventAction,
    prNumber,
    reviewState = '',
    issueNumber,
    issueNodeId,
    issueState = 'open',
    repoFull = '',
    dryRun = false,
  } = config;

  let {
    prNodeId = '',
    prDraft = false,
    prMerged = false,
    prBody = '',
  } = config;

  const ghGraphql = deps.ghGraphql || defaultGhGraphql;
  const fetchIssue = deps.fetchIssue || defaultFetchIssue;
  const fetchPullRequest = deps.fetchPullRequest || defaultFetchPullRequest;
  const log = deps.log || console.log;

  // Khi chạy thủ công qua workflow_dispatch với pr_number, tự resolve node_id, body, draft, merged từ GitHub API
  if (eventName !== 'issues' && prNumber && !prNodeId && repoFull) {
    const [owner, repo] = repoFull.split('/');
    const pr = fetchPullRequest(owner, repo, prNumber);
    if (pr?.node_id) {
      prNodeId = pr.node_id;
      prBody = pr.body || '';
      prDraft = Boolean(pr.draft);
      prMerged = Boolean(pr.merged);
      log(`Resolved PR #${prNumber} from GitHub API (node_id=${prNodeId}, draft=${prDraft}, merged=${prMerged})`);
    }
  }

  const { prStatus, issueStatus } = decideTransitions({
    eventName,
    eventAction,
    prDraft,
    prMerged,
    reviewState,
  });

  const actions = [];

  function applyUpdate(label, contentNodeId, targetStatus) {
    const optionId = statusOptions[targetStatus];
    if (!optionId) throw new Error(`Unknown status option: ${targetStatus}`);
    if (dryRun) {
      log(`[DRY-RUN] Would set ${label} (${contentNodeId}) -> "${targetStatus}" (${optionId})`);
      actions.push({ label, contentNodeId, targetStatus, optionId, dryRun: true });
      return;
    }

    const added = ghGraphql(
      `mutation($projectId: ID!, $contentId: ID!) {
        addProjectV2ItemById(input: { projectId: $projectId, contentId: $contentId }) {
          item { id }
        }
      }`,
      { projectId, contentId: contentNodeId },
    );
    const itemId = added?.data?.addProjectV2ItemById?.item?.id;
    if (!itemId) {
      throw new Error(`Failed to add/resolve project item for ${label} (${contentNodeId})`);
    }

    ghGraphql(
      `mutation($projectId: ID!, $itemId: ID!, $fieldId: ID!, $optionId: String!) {
        updateProjectV2ItemFieldValue(input: {
          projectId: $projectId,
          itemId: $itemId,
          fieldId: $fieldId,
          value: { singleSelectOptionId: $optionId }
        }) { projectV2Item { id } }
      }`,
      { projectId, itemId, fieldId: statusFieldId, optionId },
    );
    log(`Updated ${label} (item=${itemId}) -> "${targetStatus}" (${optionId})`);
    actions.push({ label, contentNodeId, itemId, targetStatus, optionId, dryRun: false });
  }

  if (!prStatus && !issueStatus) {
    log(`No status transition needed for ${eventName}.${eventAction}`);
    return actions;
  }

  if (eventName === 'issues') {
    if (issueNodeId && shouldUpdateIssue({ eventName, issueState, targetStatus: issueStatus })) {
      applyUpdate(`Issue #${issueNumber || '?'}`, issueNodeId, issueStatus);
    }
    return actions;
  }

  if (prNodeId && prStatus) {
    applyUpdate(`PR #${prNumber || '?'}`, prNodeId, prStatus);
  }

  if (issueStatus && repoFull) {
    const [owner, repo] = repoFull.split('/');
    for (const num of extractLinkedIssueNumbers(prBody)) {
      try {
        const info = fetchIssue(owner, repo, num);
        if (!info?.node_id || info.pull_request) continue;
        if (!shouldUpdateIssue({ eventName, issueState: info.state, targetStatus: issueStatus })) {
          log(`Skipped Issue #${num} (state=${info.state}, target=${issueStatus})`);
          continue;
        }
        applyUpdate(`Issue #${num}`, info.node_id, issueStatus);
      } catch (err) {
        log(`Skipped linked Issue #${num}: ${err.message}`);
      }
    }
  }

  return actions;
}

// CLI entrypoint
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env;
  const dryRun = env.DRY_RUN === 'true';

  if (!dryRun && !env.GH_TOKEN && !env.USE_GH_KEYRING) {
    console.log(
      "::notice::PROJECT_TOKEN secret is not configured yet. Add a PAT with 'project' scope in Repository Secrets to enable automatic Project #4 status updates.",
    );
    process.exit(0);
  }

  runAutomation({
    projectId: env.PROJECT_ID || 'PVT_kwHOC6eIZM4BrGZ0',
    statusFieldId: env.STATUS_FIELD_ID || 'PVTSSF_lAHOC6eIZM4BrGZ0zhpamG4',
    eventName: env.EVENT_NAME,
    eventAction: env.EVENT_ACTION,
    prNumber: env.PR_NUMBER,
    prNodeId: env.PR_NODE_ID,
    prDraft: env.PR_DRAFT === 'true',
    prMerged: env.PR_MERGED === 'true',
    prBody: env.PR_BODY || '',
    reviewState: env.REVIEW_STATE || '',
    issueNumber: env.ISSUE_NUMBER,
    issueNodeId: env.ISSUE_NODE_ID,
    issueState: env.ISSUE_STATE || (env.EVENT_ACTION === 'closed' ? 'closed' : 'open'),
    repoFull: env.REPO_FULL || '',
    dryRun,
  });
}
