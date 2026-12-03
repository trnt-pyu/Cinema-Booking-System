// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CheckinPage, CheckinWorkspace } from './CheckinPage.jsx';
import { DashboardLayout } from '../../layouts/DashboardLayout.jsx';
import { getAttendees, getCheckinShowtimes, submitCheckin } from './checkin.api.js';
const auth = vi.hoisted(()=>({role:'staff',logout:vi.fn()}));
vi.mock('../auth/AuthProvider.jsx',()=>({useAuth:()=>({user:{id:'staff-id',role:auth.role,email:'qa@example.test'},logout:auth.logout})}));
vi.mock('../cinema/cinema.api.js',()=>({allCinemas:async()=>[]}));
vi.mock('./checkin.api.js',()=>({getAttendees:vi.fn(),getCheckinShowtimes:vi.fn(),submitCheckin:vi.fn()}));
const shows={data:[{id:'a',movieTitle:'Movie A',cinemaName:'Cinema',roomName:'Room A',startsAt:'2026-11-24T12:00:00Z',status:'on_sale'},{id:'b',movieTitle:'Movie B',cinemaName:'Cinema',roomName:'Room B',startsAt:'2026-11-24T12:00:00Z',status:'started'}],pagination:{page:1,totalPages:1,total:2,limit:20}};
const rows=(id,page)=>({data:[{seatLabel:`${id}-${page}`,status:'valid',checkedInAt:null}],pagination:{page,totalPages:2,total:21,limit:20}});
beforeEach(()=>{
  vi.resetAllMocks();
  auth.role='staff';
  auth.logout.mockResolvedValue(undefined);
  getCheckinShowtimes.mockResolvedValue(shows);
  getAttendees.mockImplementation(async(id,page)=>rows(id,page));
  submitCheckin.mockResolvedValue({movieTitle:'Movie B',roomName:'Room B',seatLabel:'b-2',checkedInAt:'2026-11-24T12:00:00Z'});
});
afterEach(cleanup);
describe('D-07 Role B follow-up',()=>{
  it.each([['admin',false],['staff',true],['manager',true]])('sidebar role %s: check-in link visible=%s',(role,visible)=>{
    auth.role=role;
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={queryClient}><MemoryRouter><DashboardLayout/></MemoryRouter></QueryClientProvider>);
    expect(Boolean(screen.queryByRole('link',{name:/Soát Vé Check-in/i}))).toBe(visible);
  });
  it('keeps selection and attendee page on check-in and manual refresh',async()=>{
    render(<CheckinWorkspace/>);
    const selector=await screen.findByLabelText('Suất chiếu');
    fireEvent.change(selector,{target:{value:'b'}});
    await screen.findByText('b-1');
    fireEvent.click(screen.getByRole('button',{name:'Sau'}));
    await screen.findByText('b-2');
    const showCalls=getCheckinShowtimes.mock.calls.length;
    let finish;
    getAttendees.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    fireEvent.change(screen.getByLabelText('Mã vé hoặc nội dung QR'),{target:{value:'ctm_v1_'+'a'.repeat(32)}});
    fireEvent.click(screen.getByRole('button',{name:'Xác nhận soát vé'}));
    await screen.findByText('Soát vé thành công');
    await waitFor(()=>expect(finish).toBeTypeOf('function'));
    expect(getCheckinShowtimes.mock.calls.length).toBe(showCalls);
    expect(screen.getByLabelText('Suất chiếu')).toBe(selector);
    expect(selector.value).toBe('b');
    expect(screen.getByText('Trang 2/2')).toBeTruthy();
    await act(async()=>finish({...rows('b',2),data:[{seatLabel:'b-2',status:'used',checkedInAt:'2026-11-24T12:00:00Z'}]}));
    await screen.findByText('Đã soát');
    fireEvent.click(screen.getByRole('button',{name:'Làm mới'}));
    await waitFor(()=>expect(getCheckinShowtimes.mock.calls.length).toBe(showCalls+1));
    await waitFor(()=>expect(getAttendees).toHaveBeenLastCalledWith('b',2,expect.anything()));
    expect(screen.getByLabelText('Suất chiếu').value).toBe('b');
    expect(screen.getByText('Trang 2/2')).toBeTruthy();
    fireEvent.change(selector,{target:{value:'a'}});
    await screen.findByText('a-1');
    expect(screen.getByText('Trang 1/2')).toBeTruthy();
  });
  it('retains selected showtime, attendee page and rows when both refreshes fail, then recovers', async()=>{
    render(<CheckinWorkspace/>);
    fireEvent.change(await screen.findByLabelText('Suất chiếu'),{target:{value:'b'}});
    await screen.findByText('b-1');
    fireEvent.click(screen.getByRole('button',{name:'Sau'}));
    await screen.findByText('b-2');
    getCheckinShowtimes.mockRejectedValueOnce(new Error('Network offline'));
    getAttendees.mockRejectedValueOnce(Object.assign(new Error('Service unavailable'),{status:503}));
    fireEvent.click(screen.getByRole('button',{name:'Làm mới'}));
    await screen.findByText('Không thể làm mới suất chiếu');
    await screen.findByText('Không thể làm mới danh sách khán giả');
    expect(screen.getByLabelText('Suất chiếu').value).toBe('b');
    expect(screen.getByText('Trang 2/2')).toBeTruthy();
    expect(screen.getByText('b-2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'Làm mới'}));
    await waitFor(()=>expect(screen.queryByText('Không thể làm mới suất chiếu')).toBeNull());
    await waitFor(()=>expect(screen.queryByText('Không thể làm mới danh sách khán giả')).toBeNull());
    expect(screen.getByText('b-2')).toBeTruthy();
  });
  it('does not retain prior rows when audience access is denied',async()=>{
    render(<CheckinWorkspace/>);
    await screen.findByText('a-1');
    getAttendees.mockRejectedValueOnce(Object.assign(new Error('Access denied'),{status:403}));
    fireEvent.click(screen.getByRole('button',{name:'Làm mới'}));
    await screen.findByText('Access denied');
    expect(screen.queryByText('a-1')).toBeNull();
  });
  it('does not retain prior selection after showtime access is denied',async()=>{
    render(<CheckinWorkspace/>);
    await screen.findByText('a-1');
    getCheckinShowtimes.mockRejectedValueOnce(Object.assign(new Error('No scope'),{status:403}));
    fireEvent.click(screen.getByRole('button',{name:'Làm mới'}));
    await screen.findByText('No scope');
    expect(screen.queryByLabelText('Suất chiếu')).toBeNull();
    expect(screen.queryByText('a-1')).toBeNull();
  });
  it('shows initial fetch error without selecting stale data and supports retry',async()=>{
    getCheckinShowtimes.mockRejectedValueOnce(new Error('Offline'));
    render(<CheckinWorkspace/>);
    await screen.findByText('Offline');
    expect(screen.queryByLabelText('Suất chiếu')).toBeNull();
    expect(getAttendees).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:'Thử lại'}));
    await screen.findByText('a-1');
  });
  it.each([true,false])('handles rejected session without replaying POST (current=%s)',async(current)=>{
    render(<MemoryRouter><CheckinPage/></MemoryRouter>);
    await screen.findByText('a-1');
    submitCheckin.mockRejectedValueOnce(Object.assign(new Error('Session expired'),{status:401,isCurrentSession:()=>current}));
    fireEvent.change(screen.getByLabelText('Mã vé hoặc nội dung QR'),{target:{value:'ctm_v1_'+'a'.repeat(32)}});
    fireEvent.click(screen.getByRole('button',{name:'Xác nhận soát vé'}));
    await screen.findByText('Session expired');
    expect(auth.logout).toHaveBeenCalledTimes(current?1:0);
    expect(submitCheckin).toHaveBeenCalledTimes(1);
  });
  it('rejects admin in the page using shared AuthProvider role',()=>{
    auth.role='admin';
    render(<MemoryRouter><CheckinPage/></MemoryRouter>);
    expect(screen.getByText('Yêu cầu quyền Staff/Manager')).toBeTruthy();
    expect(getCheckinShowtimes).not.toHaveBeenCalled();
  });
  it('handles current 401 from initial showtime fetch via shared logout',async()=>{
    getCheckinShowtimes.mockRejectedValueOnce(Object.assign(new Error('Login required'),{status:401,isCurrentSession:()=>true}));
    render(<MemoryRouter><CheckinPage/></MemoryRouter>);
    await screen.findByText('Login required');
    expect(auth.logout).toHaveBeenCalledTimes(1);
    expect(getAttendees).not.toHaveBeenCalled();
  });
});
