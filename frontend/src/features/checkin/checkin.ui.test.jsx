import { afterEach, describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { CheckinPage, CheckinWorkspace } from './CheckinPage.jsx';
import { setAdminAccessToken } from '../admin/admin.api.js';
afterEach(()=>setAdminAccessToken(null));
describe('D-07 UI contract',()=>{
  it('does not render scanner for a missing session',()=>{
    const html=renderToStaticMarkup(<MemoryRouter><CheckinPage/></MemoryRouter>);
    expect(html).toContain('Yêu cầu quyền Staff/Manager');
    expect(html).not.toContain('Mở camera quét QR');
  });
  it('renders labeled manual input, camera action, audience section and loading state',()=>{
    const html=renderToStaticMarkup(<CheckinWorkspace/>);
    expect(html).toContain('Mã vé hoặc nội dung QR'); expect(html).toContain('Mở camera quét QR');
    expect(html).toContain('Xác nhận soát vé'); expect(html).toContain('Danh sách khán giả');
    expect(html).toContain('role="status"'); expect(html).toContain('<label');
  });
});
