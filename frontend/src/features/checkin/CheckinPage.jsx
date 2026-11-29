import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button.jsx';
import { Input } from '@/components/ui/input.jsx';
import { LoadingState } from '@/components/common/LoadingState.jsx';
import { ErrorState } from '@/components/common/ErrorState.jsx';
import { EmptyState } from '@/components/common/EmptyState.jsx';
import { useAuth } from '../auth/AuthProvider.jsx';
import { Card } from '@/components/ui/card.jsx';
import { Form } from '@/components/ui/form.jsx';
import { Select } from '@/components/ui/select.jsx';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table.jsx';
import { getCheckinShowtimes, getAttendees, submitCheckin } from './checkin.api.js';
import { QrScanner } from './QrScanner.jsx';
const labels = { valid:'Chưa soát', used:'Đã soát', cancelled:'Đã hủy' };
const showtimeLabels = { on_sale:'Đang mở bán', started:'Đang chiếu', completed:'Đã kết thúc' };
const date = v => v ? new Intl.DateTimeFormat('vi-VN',{dateStyle:'short',timeStyle:'short',timeZone:'Asia/Ho_Chi_Minh'}).format(new Date(v)) : '—';
function Pager({ value, onPage }) {
  if (!value || value.totalPages<=1) return null;
  return <div className="flex flex-wrap items-center gap-2">
    <Button type="button" variant="secondary" disabled={value.page<=1} onClick={()=>onPage(value.page-1)}>Trước</Button>
    <span className="text-sm">Trang {value.page}/{value.totalPages}</span>
    <Button type="button" variant="secondary" disabled={value.page>=value.totalPages} onClick={()=>onPage(value.page+1)}>Sau</Button>
  </div>;
}
// Retain stale data only on transient failures, never after authorization denial.
const transientError = err => !err?.status || err.status === 429 || err.status >= 500;
export function CheckinPage() {
  const { user, logout } = useAuth() || {}; // display gate only; server always authorizes
  function onUnauthorized(err) {
    // A late response from an older access token must not log out a refreshed session.
    if (err.status === 401 && err.isCurrentSession?.()) {
      // AuthProvider clears the user/token/query cache synchronously and owns cookie logout.
      void logout().catch(() => {});
    }
  }
  if (!user || !['staff','manager'].includes(user.role)) return <section className="space-y-4"><h1 className="text-2xl font-bold">Soát vé & danh sách khán giả</h1><ErrorState title="Yêu cầu quyền Staff/Manager" message="Đăng nhập tài khoản được phân công cụm rạp để tiếp tục."/><Link to="/login" className="text-blue-700 underline">Đăng nhập</Link></section>;
  return <CheckinWorkspace key={user.id} onUnauthorized={onUnauthorized} />;
}
export function CheckinWorkspace({ onUnauthorized } = {}) {
  const [code,setCode] = useState(''); const [busy,setBusy] = useState(false);
  const pending=useRef(false); const mounted=useRef(true);
  useEffect(()=>{mounted.current=true; return ()=>{mounted.current=false;};},[]);
  const [result,setResult] = useState(null); const [failure,setFailure] = useState('');
  const [showPage,setShowPage]=useState(1);
  const [selection,setSelection]=useState({id:'',page:1});
  const {id:showId,page:listPage}=selection;
  const [showRevision,refreshShows]=useState(0);
  const [attendeeRevision,refreshAttendees]=useState(0);
  const [shows,setShows]=useState({loading:true});
  const [attendees,setAttendees]=useState({loading:false});
  const attendeeKey=`${showId}:${listPage}`;
  const currentAttendees=attendees.key===attendeeKey?attendees:{loading:Boolean(showId)};
  useEffect(()=>{
    const controller=new globalThis.AbortController(); let live=true;
    setShows(previous=>previous.page===showPage?{...previous,loading:true,error:undefined}:{page:showPage,loading:true});
    getCheckinShowtimes(showPage,controller.signal).then(value=>{
      if(!live)return;
      setShows({page:showPage,value});
      setSelection(old=>value.data.some(s=>s.id===old.id)?old:{id:value.data[0]?.id||'',page:1});
    }).catch(err=>{
      if(!live)return;
      onUnauthorized?.(err);
      const keep=transientError(err)&&shows.page===showPage&&Boolean(shows.value);
      setShows(previous=>({page:showPage,...(keep?{value:previous.value}:{}),error:err.message}));
      if(!keep)setSelection({id:'',page:1});
    });
    return ()=>{live=false;controller.abort();};
  },[showPage,showRevision]);
  useEffect(()=>{
    if(!showId){setAttendees({loading:false});return;}
    const controller=new globalThis.AbortController(); let live=true;
    setAttendees(previous=>previous.key===attendeeKey?{...previous,loading:true,error:undefined}:{key:attendeeKey,loading:true});
    getAttendees(showId,listPage,controller.signal).then(value=>{
      if(!live)return;
      if(listPage>Math.max(1,value.pagination.totalPages)) {
        setSelection(old=>old.id===showId&&old.page===listPage?{...old,page:Math.max(1,value.pagination.totalPages)}:old);
        return;
      }
      setAttendees({key:attendeeKey,value});
    }).catch(err=>{
      if(!live)return;
      onUnauthorized?.(err);
      setAttendees(previous=>({key:attendeeKey,...(transientError(err)&&previous.key===attendeeKey?{value:previous.value}:{}),error:err.message}));
    });
    return ()=>{live=false;controller.abort();};
  },[showId,listPage,attendeeKey,attendeeRevision]);
  async function submit(event){
    event.preventDefault(); if(pending.current||!code.trim())return;
    pending.current=true;setBusy(true);setResult(null);setFailure('');
    try { const data=await submitCheckin(code); if(!mounted.current)return; setResult(data);setCode('');refreshAttendees(v=>v+1); }
    catch(err){if(mounted.current){onUnauthorized?.(err);setFailure(err.message);}}
    finally{pending.current=false;if(mounted.current)setBusy(false);}
  }
  return <section className="space-y-6 min-w-0 max-w-5xl mx-auto">
    <header><h1 className="text-2xl sm:text-3xl font-bold">Soát vé & danh sách khán giả</h1><p className="text-slate-600 mt-2">Chỉ soát vé thuộc cụm rạp được phân công. Mỗi vé chỉ được sử dụng một lần.</p></header>
    <Card className="p-4 sm:p-6 space-y-4">
      <h2 className="text-lg font-semibold">1. Soát vé</h2>
      <QrScanner onCode={value=>{setCode(value);setFailure('');setResult(null);}}/>
      <Form onSubmit={submit} className="space-y-3">
        <Input label="Mã vé hoặc nội dung QR" value={code} onChange={e=>setCode(e.target.value)} autoComplete="off" maxLength={128} required placeholder="Nhập mã vé ctm_v1_… hoặc quét QR" disabled={busy}/>
        <Button type="submit" disabled={busy||!code.trim()}>{busy?'Đang xác minh...':'Xác nhận soát vé'}</Button>
      </Form>
      {failure && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-800"><strong>Không thể soát vé</strong><p>{failure}</p></div>}
      {result && <div role="status" className="rounded-lg border border-green-200 bg-green-50 p-4 text-green-900 space-y-1"><strong>Soát vé thành công</strong><p>{result.movieTitle} · {result.roomName} · Ghế {result.seatLabel}</p><p>Thời điểm: {date(result.checkedInAt)}</p></div>}
    </Card>
    <Card className="p-4 sm:p-6 space-y-4">
      <div className="flex flex-wrap justify-between gap-2"><h2 className="text-lg font-semibold">2. Danh sách khán giả</h2><Button type="button" variant="secondary" onClick={()=>{refreshShows(v=>v+1);refreshAttendees(v=>v+1);}}>Làm mới</Button></div>
      {shows.page!==showPage||(shows.loading&&!shows.value)?<LoadingState/>:shows.error&&!shows.value?<ErrorState message={shows.error} onRetry={()=>refreshShows(v=>v+1)}/>:!shows.value?.data.length?<>{shows.error && <ErrorState message={shows.error} onRetry={()=>refreshShows(v=>v+1)}/>}<EmptyState title="Không có suất chiếu được phân công"/></>:<>
        {shows.error && <ErrorState title="Không thể làm mới suất chiếu" message={`${shows.error} Đang hiển thị dữ liệu trước đó.`} onRetry={()=>refreshShows(v=>v+1)}/>}
        <Select label="Suất chiếu" value={showId} onChange={e=>setSelection({id:e.target.value,page:1})} className="min-w-0">
          {shows.value.data.map(s=><option key={s.id} value={s.id}>{s.movieTitle} · {s.cinemaName} · {s.roomName} · {date(s.startsAt)} · {showtimeLabels[s.status]||s.status}</option>)}
        </Select>
        <Pager value={shows.value.pagination} onPage={setShowPage}/>
        {currentAttendees.loading&&!currentAttendees.value?<LoadingState/>:currentAttendees.error&&!currentAttendees.value?<ErrorState message={currentAttendees.error} onRetry={()=>refreshAttendees(v=>v+1)}/>:!currentAttendees.value?.data.length?<>{currentAttendees.error && <ErrorState message={currentAttendees.error} onRetry={()=>refreshAttendees(v=>v+1)}/>}<EmptyState title="Chưa có vé cho suất chiếu"/></>:<>
          {currentAttendees.error && <ErrorState title="Không thể làm mới danh sách khán giả" message={`${currentAttendees.error} Đang hiển thị dữ liệu trước đó.`} onRetry={()=>refreshAttendees(v=>v+1)}/>}
          <p className="text-sm text-slate-600">Tổng số vé: {currentAttendees.value.pagination.total}</p>
          <Table><caption className="sr-only">Tình trạng soát vé theo ghế</caption><TableHeader><TableRow><TableHead scope="col">Ghế</TableHead><TableHead scope="col">Trạng thái</TableHead><TableHead scope="col">Thời điểm</TableHead></TableRow></TableHeader><TableBody>{currentAttendees.value.data.map((row,i)=><TableRow key={`${row.seatLabel}-${i}`}><TableCell className="font-medium">{row.seatLabel}</TableCell><TableCell>{labels[row.status]||'Không xác định'}</TableCell><TableCell>{date(row.checkedInAt)}</TableCell></TableRow>)}</TableBody></Table>
          <Pager value={currentAttendees.value.pagination} onPage={page=>setSelection(old=>({...old,page}))}/>
          {currentAttendees.loading && <p role="status" className="text-sm text-slate-600">Đang cập nhật danh sách khán giả...</p>}
        </>}
      </>}
    </Card>
  </section>;
}
