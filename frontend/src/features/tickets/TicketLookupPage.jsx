import { useState } from 'react';
import { useNavigate } from 'react-router';
import { requestTicketLookup, verifyTicketLookup } from './ticket.api.js';
import { useTicketSession } from './TicketSession.jsx';

export function TicketLookupPage() {
  const navigate = useNavigate();
  const { setVerifiedData } = useTicketSession();
  const [referenceCode, setReferenceCode] = useState('');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [lookupId, setLookupId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function onRequest(event) {
    event.preventDefault();
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await requestTicketLookup({ referenceCode: referenceCode.trim(), email: email.trim() });
      setLookupId(result.lookupId); setMessage(result.message);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function onVerify(event) {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      const result = await verifyTicketLookup({ lookupId, code });
      setVerifiedData({
        ...result,
        cancellation: {
          referenceCode: referenceCode.trim(),
          email: email.trim().toLowerCase(),
        },
      });
      setCode('');
      navigate('/tickets/detail', { replace: true });
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  return (
    <section className="max-w-xl mx-auto space-y-6">
      <header>
        <h1 className="text-3xl font-bold text-slate-900">Tra cứu vé điện tử</h1>
        <p className="mt-2 text-slate-600">Nhập mã đặt vé và email. Hệ thống sẽ gửi mã xác minh để bảo vệ thông tin vé.</p>
      </header>
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm p-6 space-y-5">
        <form onSubmit={onRequest} className="space-y-4">
          <div>
            <label htmlFor="ticket-reference" className="block text-sm font-semibold mb-1">Mã đặt vé</label>
            <input id="ticket-reference" type="text" required minLength={4} maxLength={80}
              autoComplete="off" value={referenceCode} onChange={e => setReferenceCode(e.target.value)}
              disabled={busy || Boolean(lookupId)}
              className="w-full border border-slate-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-blue-500"/>
          </div>
          <div>
            <label htmlFor="ticket-email" className="block text-sm font-semibold mb-1">Email nhận vé</label>
            <input id="ticket-email" type="email" required maxLength={255} autoComplete="email"
              value={email} onChange={e => setEmail(e.target.value)} disabled={busy || Boolean(lookupId)}
              className="w-full border border-slate-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-blue-500"/>
          </div>
          {!lookupId && <button disabled={busy} type="submit"
            className="w-full bg-blue-600 text-white rounded-lg px-4 py-2.5 font-semibold hover:bg-blue-700 disabled:opacity-50">
            {busy ? 'Đang gửi yêu cầu...' : 'Gửi mã xác minh'}
          </button>}
        </form>
        {message && <p role="status" className="p-3 text-sm bg-blue-50 text-blue-800 rounded-lg">{message}</p>}
        {lookupId && (
          <form onSubmit={onVerify} className="space-y-3 border-t border-slate-200 pt-5">
            <label htmlFor="ticket-code" className="block text-sm font-semibold">Mã xác minh gồm 6 chữ số</label>
            <input id="ticket-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required
              value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))}
              className="w-full border border-slate-300 rounded-lg px-3 py-2"/>
            <button type="submit" disabled={busy || code.length !== 6}
              className="w-full bg-blue-600 text-white rounded-lg px-4 py-2.5 font-semibold disabled:opacity-50">
              {busy ? 'Đang xác minh...' : 'Xác minh và xem vé'}
            </button>
            <button type="button" className="text-blue-700 text-sm underline" disabled={busy}
              onClick={() => { setLookupId(''); setCode(''); setMessage(''); setError(''); }}>
              Nhập lại thông tin / yêu cầu mã mới
            </button>
          </form>
        )}
        {error && <p role="alert" className="p-3 text-sm bg-red-50 text-red-800 rounded-lg">{error}</p>}
      </div>
    </section>
  );
}
