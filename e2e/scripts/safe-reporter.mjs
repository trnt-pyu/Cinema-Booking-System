import {mkdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {caseId} from './report-contract.mjs';
const statuses=new Set(['passed','failed','timedOut','skipped','interrupted']);
const overall=new Set(['passed','failed','timedout','interrupted']);
export default class SafeReporter {
  onBegin(_config,suite){
    this.rows=new Map(suite.allTests().map(test=>[test.id,{id:caseId(test.title),expected:statuses.has(test.expectedStatus)?test.expectedStatus:'unknown',status:'not-run',attempts:0,durationMs:0}]));
    this.errors=0;
  }
  onError(){this.errors=(this.errors||0)+1}
  onTestEnd(test,result){
    const row=this.rows.get(test.id);
    if(!row){this.errors++;return}
    row.status=statuses.has(result.status)?result.status:'unknown';
    row.attempts++;
    row.durationMs+=Number.isFinite(result.duration)?Math.max(0,Math.round(result.duration)):0;
    // Project only a repository test/helper basename and numeric source location;
    // never output error messages, step arguments, full stack or arbitrary titles.
    if(row.status!=='passed'){
      const source=result.errors?.map(e=>e.stack||'').join('\n')||'';
      const loc=source.match(/(?:^|[\\/])(?:tests|fixtures)[\\/](?:integrated[\\/])?([a-z][a-z0-9.-]*\.(?:js|mjs)):(\d{1,6}):(\d{1,6})\b/m);
      if(loc)row.location=loc[1]+':'+loc[2]+':'+loc[3];
    }
    console.log(row.id+' '+row.status+' ('+row.durationMs+' ms)'+(row.location?' at '+row.location:''));
  }
  onEnd(result){
    const cases=[...(this.rows?.values()||[])];
    const report={status:overall.has(result.status)?result.status:'unknown',globalErrors:this.errors||0,cases};
    const dir=path.resolve(process.env.D10_REPORT_DIR||'test-results');
    mkdirSync(dir,{recursive:true});
    writeFileSync(path.join(dir,'playwright-summary.json'),JSON.stringify(report,null,2)+'\n');
    const rows=cases.map(r=>'<tr><td>'+r.id+'</td><td>'+r.status+'</td><td>'+r.attempts+'</td><td>'+r.durationMs+'</td></tr>').join('');
    writeFileSync(path.join(dir,'playwright-summary.html'),'<!doctype html><html lang="en"><meta charset="utf-8"><title>D10 QA summary</title><h1>D10 QA — '+report.status+'</h1><p>Sanitized summary; no assertion payloads or credentials.</p><p>Global errors: '+report.globalErrors+'</p><table border="1"><thead><tr><th>Case</th><th>Result</th><th>Attempts</th><th>Milliseconds</th></tr></thead><tbody>'+rows+'</tbody></table></html>\n');
  }
}
