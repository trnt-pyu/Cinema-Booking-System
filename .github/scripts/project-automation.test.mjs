import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decideTransitions,
  extractLinkedIssueNumbers,
  shouldUpdateIssue,
  runAutomation,
} from './project-automation.mjs';

test('PR merged only moves PR to Done and NEVER moves Refs/linked Issue to Done', () => {
  const decision = decideTransitions({
    eventName: 'pull_request',
    eventAction: 'closed',
    prMerged: true,
  });
  assert.deepEqual(decision, { prStatus: 'Done', issueStatus: null });

  let graphqlCalls = 0;
  const actions = runAutomation(
    {
      projectId: 'PVT_1',
      statusFieldId: 'FIELD_1',
      eventName: 'pull_request',
      eventAction: 'closed',
      prNumber: 71,
      prNodeId: 'PR_NODE_71',
      prMerged: true,
      prBody: 'Refs #36 #44',
      repoFull: 'trnt-pyu/Cinema-Booking-System',
      dryRun: false,
    },
    {
      ghGraphql: () => {
        graphqlCalls += 1;
        return { data: { addProjectV2ItemById: { item: { id: 'ITEM_71' } } } };
      },
      fetchIssue: () => {
        throw new Error('Must not fetch/update linked issues on PR merge');
      },
      log: () => {},
    },
  );

  assert.equal(actions.length, 1);
  assert.equal(actions[0].label, 'PR #71');
  assert.equal(actions[0].targetStatus, 'Done');
  assert.equal(graphqlCalls, 2); // add + update for PR only
});

test('Issue only moves to Done when issues.closed fires after acceptance', () => {
  assert.deepEqual(
    decideTransitions({ eventName: 'issues', eventAction: 'closed' }),
    { prStatus: null, issueStatus: 'Done' },
  );
  assert.equal(
    shouldUpdateIssue({ eventName: 'issues', issueState: 'closed', targetStatus: 'Done' }),
    true,
  );
  assert.equal(
    shouldUpdateIssue({ eventName: 'pull_request', issueState: 'open', targetStatus: 'Done' }),
    false,
  );
});

test('Review CHANGES_REQUESTED moves PR & open linked Issue to In progress; APPROVED moves them back to In review', () => {
  assert.deepEqual(
    decideTransitions({
      eventName: 'pull_request_review',
      eventAction: 'submitted',
      reviewState: 'changes_requested',
    }),
    { prStatus: 'In progress', issueStatus: 'In progress' },
  );

  assert.deepEqual(
    decideTransitions({
      eventName: 'pull_request_review',
      eventAction: 'submitted',
      reviewState: 'approved',
    }),
    { prStatus: 'In review', issueStatus: 'In review' },
  );
});

test('Already-closed linked issues are never reverted back to In review or In progress', () => {
  const actions = runAutomation(
    {
      projectId: 'PVT_1',
      statusFieldId: 'FIELD_1',
      eventName: 'pull_request',
      eventAction: 'opened',
      prNumber: 71,
      prNodeId: 'PR_NODE_71',
      prBody: 'Refs #36 #44',
      repoFull: 'trnt-pyu/Cinema-Booking-System',
      dryRun: true,
    },
    {
      fetchIssue: (_o, _r, num) => ({
        node_id: `ISSUE_${num}`,
        state: num === 44 ? 'closed' : 'open',
      }),
      log: () => {},
    },
  );

  assert.deepEqual(
    actions.map((a) => [a.label, a.targetStatus, a.dryRun]),
    [
      ['PR #71', 'In review', true],
      ['Issue #36', 'In review', true],
    ],
  );
});

test('DRY_RUN=true never calls GraphQL mutations', () => {
  let called = false;
  const actions = runAutomation(
    {
      projectId: 'PVT_1',
      statusFieldId: 'FIELD_1',
      eventName: 'pull_request_review',
      eventAction: 'submitted',
      reviewState: 'approved',
      prNumber: 71,
      prNodeId: 'PR_NODE_71',
      prBody: 'Closes #36',
      repoFull: 'trnt-pyu/Cinema-Booking-System',
      dryRun: true,
    },
    {
      ghGraphql: () => {
        called = true;
        return {};
      },
      fetchIssue: () => ({ node_id: 'ISSUE_36', state: 'open' }),
      log: () => {},
    },
  );

  assert.equal(called, false);
  assert.equal(actions.length, 2);
  assert.equal(actions[0].targetStatus, 'In review');
  assert.equal(actions[1].targetStatus, 'In review');
});

test('extractLinkedIssueNumbers parses Closes, Fixes, Resolves, Refs uniquely', () => {
  assert.deepEqual(
    extractLinkedIssueNumbers('Closes #10, Fixes #12, Refs #10 and Resolves #25'),
    [10, 12, 25],
  );
});

test('workflow_dispatch resolves PR_NODE_ID, PR_BODY, draft and merged from GitHub API when only pr_number is provided', () => {
  let fetchedPrNum = null;
  const actions = runAutomation(
    {
      projectId: 'PVT_1',
      statusFieldId: 'FIELD_1',
      eventName: 'pull_request',
      eventAction: 'opened',
      prNumber: '71',
      prNodeId: '',
      prBody: '',
      repoFull: 'trnt-pyu/Cinema-Booking-System',
      dryRun: true,
    },
    {
      fetchPullRequest: (_o, _r, num) => {
        fetchedPrNum = num;
        return {
          node_id: 'PR_RESOLVED_71',
          body: 'Refs #36 #44',
          draft: false,
          merged: false,
        };
      },
      fetchIssue: (_o, _r, num) => ({
        node_id: `ISSUE_${num}`,
        state: num === 44 ? 'closed' : 'open',
      }),
      log: () => {},
    },
  );

  assert.equal(fetchedPrNum, '71');
  assert.deepEqual(
    actions.map((a) => [a.label, a.contentNodeId, a.targetStatus, a.dryRun]),
    [
      ['PR #71', 'PR_RESOLVED_71', 'In review', true],
      ['Issue #36', 'ISSUE_36', 'In review', true],
    ],
  );
});
