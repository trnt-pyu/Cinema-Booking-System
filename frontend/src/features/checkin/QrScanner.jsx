import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button.jsx';

// Camera only runs after a user action; stop on decode, close or unmount.
// jsQR is lazy-imported so the initial application bundle is unaffected.
export function QrScanner({ onCode }) {
  const video = useRef(null);
  const active = useRef(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  function stop() {
    const session = active.current;
    active.current = null;
    if (!session) return;
    if (session.frame != null) globalThis.cancelAnimationFrame(session.frame);
    session.stream?.getTracks().forEach(track => track.stop());
    if (video.current) video.current.srcObject = null;
  }
  useEffect(() => () => stop(), []);
  async function start() {
    stop(); setError(''); setRunning(true);
    const session = { stream:null, frame:null }; active.current = session;
    try {
      if (!globalThis.navigator?.mediaDevices?.getUserMedia) { stop(); setRunning(false); setError('Camera cần localhost hoặc HTTPS và trình duyệt hỗ trợ. Hãy nhập mã thủ công.'); return; }
      const { default: jsQR } = await import('jsqr');
      if (active.current !== session) return;
      const stream = await globalThis.navigator.mediaDevices.getUserMedia({ video:{facingMode:{ideal:'environment'}}, audio:false });
      if (active.current !== session) { stream.getTracks().forEach(t=>t.stop()); return; }
      session.stream = stream;
      const el = video.current;
      el.srcObject = stream; await el.play();
      if (active.current !== session) return;
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d',{willReadFrequently:true});
      if (!ctx) { stop(); setRunning(false); setError('Không thể khởi tạo bộ đọc QR. Hãy nhập mã thủ công.'); return; }
      let last = 0;
      const scan = (time) => {
        if (active.current !== session) return;
        try {
          if (time-last >= 120 && el.videoWidth > 0 && el.readyState >= 2) {
            last=time; const ratio=Math.min(1,640/el.videoWidth);
            canvas.width=Math.round(el.videoWidth*ratio); canvas.height=Math.round(el.videoHeight*ratio);
            ctx.drawImage(el,0,0,canvas.width,canvas.height);
            const frame=ctx.getImageData(0,0,canvas.width,canvas.height);
            const found=jsQR(frame.data,frame.width,frame.height,{inversionAttempts:'attemptBoth'});
            if(found?.data) { stop(); setRunning(false); onCode(found.data); return; }
          }
          session.frame=globalThis.requestAnimationFrame(scan);
        } catch { stop(); setRunning(false); setError('Không thể đọc camera. Hãy nhập mã thủ công.'); }
      };
      session.frame=globalThis.requestAnimationFrame(scan);
    } catch (err) {
      if(active.current!==session) return;
      stop(); setRunning(false);
      setError(err?.name==='NotAllowedError'?'Quyền camera bị từ chối. Có thể nhập mã thủ công.': 'Không thể mở camera. Kiểm tra quyền, thiết bị hoặc nhập mã thủ công.');
    }
  }
  return <div className="space-y-3">
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" onClick={start} disabled={running}>Mở camera quét QR</Button>
      {running && <Button type="button" variant="secondary" onClick={()=>{stop();setRunning(false);}}>Tắt camera</Button>}
    </div>
    <video ref={video} muted playsInline aria-label="Khung hình camera quét QR" className={running?'w-full max-h-64 rounded-lg bg-slate-900 object-contain':'hidden'} />
    {running && <p role="status" className="text-sm">Đưa mã QR vào khung hình. Kiểm tra mã trước khi xác nhận.</p>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
  </div>;
}
