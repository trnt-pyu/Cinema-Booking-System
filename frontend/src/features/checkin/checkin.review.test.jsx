// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { CheckinWorkspace } from './CheckinPage.jsx';
import { DashboardLayout } from '../../layouts/DashboardLayout.jsx';
import { getAttendees, getCheckinShowtimes, submitCheckin } from './checkin.api.js';
const auth = vi.hoisted(()=>({role:'staff'}));
vi.mock('../auth/AuthProvider.jsx',()=>({useAuth:()=>({user:{role:auth.role,email:'qa@example.test'},logout:vi.fn()})}));
vi.mock('./checkin.api.js',()=>({getAttendees:vi.fn(),getCheckinShowtimes:vi.fn(),submitCheckin:vi.fn()}));
const shows={data:[{id:'a',movieTitle:'Movie A',cinemaName:'Cinema',roomName:'Room A',startsAt:'2026-11-24T12:00:00Z',status:'on_sale'},{id:'b',movieTitle:'Movie B',cinemaName:'Cinema',roomName:'Room B',startsAt:'2026-11-24T12:00:00Z',status:'started'}],pagination:{page:1,totalPages:1,total:2,limit:20}};
const rows=(id,page)=>({data:[{seatLabel:`${id}-${page}`,status:'valid',checkedInAt:null}],pagination:{page,totalPages:2,total:21,limit:20}});
beforeEach(()=>{
  vi.resetAllMocks();
  getCheckinShowtimes.mockResolvedValue(shows);
  getAttendees.mockImplementation(async(id,page)=>rows(id,page));
  submitCheckin.mockResolvedValue({movieTitle:'Movie B',roomName:'Room B',seatLabel:'b-2',checkedInAt:'2026-11-24T12:00:00Z'});
});
afterEach(cleanup);
describe('D-07 Role B follow-up',()=>{
  it.each([['admin',false],['staff',true],['manager',true]])('sidebar role %s: check-in link visible=%s',(role,visible)=>{
    auth.role=role;
    render(<MemoryRouter><DashboardLayout/></MemoryRouter>);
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
    fireEvent.change(screen.getByLabelText('Mã vé hoặc nội dung QR'),{target:{value:'11111111-1111-4111-8111-111111111111'}});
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
});
