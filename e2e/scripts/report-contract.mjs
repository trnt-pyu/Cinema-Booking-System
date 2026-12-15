import assert from 'node:assert/strict';
export const foundationCases=Object.freeze({'D10-F01':1,'D10-F02':1,'D10-F03':1,'D10-F04':1,'D10-F05':1,'D10-F06':1,'D10-F07':3,'D10-F08':1,'D10-F09':1});
export const integratedCases=Object.freeze({...foundationCases,'D10-E2E-01':1,'D10-E2E-02':1,'D10-E2E-03':1,'D10-E2E-04':1,'D10-E2E-05':1});
export const caseId=title=>String(title).match(/^(D10-(?:F\d{2}|E2E-\d{2}|R\d{2}))(?:\s|$)/)?.[1] || 'UNCLASSIFIED';
export function assertPlaywrightSummary(summary,expected=foundationCases){
  assert.equal(summary?.status,'passed');
  assert.equal(summary.globalErrors,0);
  assert.ok(Array.isArray(summary.cases));
  const actual={};
  for(const row of summary.cases){
    assert.ok(Object.hasOwn(expected,row.id),'unexpected test ID');
    assert.equal(row.expected,'passed','mandatory test cannot be marked expected failure or skip');
    assert.equal(row.status,'passed','mandatory test did not pass');
    assert.equal(row.attempts,1,'no retries accepted as PASS');
    actual[row.id]=(actual[row.id]||0)+1;
  }
  assert.deepEqual(actual,expected);
  return summary.cases.length;
}
