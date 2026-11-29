import { afterEach, describe, expect, it, vi } from 'vitest';
import { credentialPayload, submitCheckin, getAttendees } from './checkin.api.js';
import { setAdminAccessToken } from '../admin/admin.api.js';
const id='11111111-1111-4111-8111-111111111111';
const manual='ctm_v1_'+'a'.repeat(32);
afterEach(()=>{setAdminAccessToken(null);vi.unstubAllGlobals();});
describe('D-07 client',()=>{
  it('recognizes manual and opaque QR credentials',()=>{
    expect(credentialPayload(` ${manual} `)).toEqual({ticketCode:manual});
    const qr='ctk_v1_'+'a'.repeat(43); expect(credentialPayload(qr)).toEqual({qrCode:qr});
    expect(()=>credentialPayload('BK-123')).toThrow();
    expect(()=>credentialPayload(id)).toThrow();
  });
  it('sends actual bearer token, no credentials in URL, no client role or cinema',async()=>{
    setAdminAccessToken('test-token');
    const mock=vi.fn().mockResolvedValue({ok:true,json:async()=>({data:{status:'used'}})});vi.stubGlobal('fetch',mock);
    expect(await submitCheckin(manual)).toEqual({status:'used'});
    const [url,opts]=mock.mock.calls[0];expect(url).toBe('/api/v1/tickets/check-in');expect(opts.headers.Authorization).toBe('Bearer test-token');expect(opts.cache).toBe('no-store');expect(JSON.parse(opts.body)).toEqual({ticketCode:manual});
  });
  it('rejects missing session and preserves server error',async()=>{
    await expect(submitCheckin(manual)).rejects.toThrow('Phiên đăng nhập');
    setAdminAccessToken('test-token');vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:false,status:409,json:async()=>({error:{code:'TICKET_ALREADY_CHECKED_IN',message:'Vé đã được soát.'}})}));
    await expect(submitCheckin(manual)).rejects.toMatchObject({status:409,code:'TICKET_ALREADY_CHECKED_IN'});
  });
  it('paginates attendees and attaches bearer token',async()=>{
    setAdminAccessToken('test-token');const mock=vi.fn().mockResolvedValue({ok:true,json:async()=>({data:[],pagination:{page:2}})});vi.stubGlobal('fetch',mock);
    expect((await getAttendees(id,2)).pagination.page).toBe(2);expect(mock.mock.calls[0][0]).toContain(`${id}/attendees?page=2&limit=20`);
  });
  it('identifies a current 401 and never replays the check-in POST',async()=>{
    setAdminAccessToken('current');
    const mock=vi.fn().mockResolvedValue({ok:false,status:401,json:async()=>({error:{code:'UNAUTHORIZED',message:'Expired'}})});
    vi.stubGlobal('fetch',mock);
    const error=await submitCheckin(manual).catch(err=>err);
    expect(error).toMatchObject({status:401,code:'UNAUTHORIZED'});
    expect(error.isCurrentSession()).toBe(true);
    setAdminAccessToken('refreshed');
    expect(error.isCurrentSession()).toBe(false);
    expect(mock).toHaveBeenCalledTimes(1);
  });
});
