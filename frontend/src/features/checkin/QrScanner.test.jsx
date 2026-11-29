// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QrScanner } from './QrScanner.jsx';
const decode=vi.hoisted(()=>vi.fn());
vi.mock('jsqr',()=>({default:decode}));
let media, track, stream, frame;
beforeEach(()=>{
  decode.mockReset();
  track={stop:vi.fn()}; stream={getTracks:()=>[track]};
  media=vi.fn().mockResolvedValue(stream);
  vi.stubGlobal('navigator', { ...globalThis.navigator, mediaDevices:{getUserMedia:media} });
  vi.stubGlobal('requestAnimationFrame',vi.fn(cb=>{frame=cb;return 1;}));
  vi.stubGlobal('cancelAnimationFrame',vi.fn());
  vi.spyOn(globalThis.HTMLMediaElement.prototype,'play').mockResolvedValue(undefined);
  vi.spyOn(globalThis.HTMLCanvasElement.prototype,'getContext').mockReturnValue({drawImage:vi.fn(),getImageData:()=>({data:new Uint8ClampedArray(4),width:1,height:1})});
});
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.unstubAllGlobals();frame=undefined;});
const open=()=>fireEvent.click(screen.getByRole('button',{name:'Mở camera quét QR'}));
describe('D-07 QrScanner lifecycle',()=>{
  it('does not request camera on mount and handles unsupported camera',async()=>{
    vi.stubGlobal('navigator',{});
    render(<QrScanner onCode={vi.fn()}/>);
    expect(media).not.toHaveBeenCalled();
    open();
    expect((await screen.findByRole('alert')).textContent).toMatch(/localhost hoặc HTTPS/);
  });
  it.each([[{name:'NotAllowedError'},/Quyền camera bị từ chối/],[null,/Không thể mở camera/]])('handles camera rejection %s',async(error,message)=>{
    media.mockRejectedValueOnce(error);
    render(<QrScanner onCode={vi.fn()}/>); open();
    expect((await screen.findByRole('alert')).textContent).toMatch(message);
    expect(screen.getByRole('button',{name:'Mở camera quét QR'}).disabled).toBe(false);
  });
  it('decodes both inversion modes, stops camera and emits code once',async()=>{
    const onCode=vi.fn(); render(<QrScanner onCode={onCode}/>);
    const video=screen.getByLabelText('Khung hình camera quét QR');
    Object.defineProperties(video,{videoWidth:{value:1},videoHeight:{value:1},readyState:{value:2}});
    decode.mockReturnValue({data:'synthetic-qr'}); open();
    await waitFor(()=>expect(frame).toBeTypeOf('function'));
    const scan=frame;
    act(()=>scan(150)); act(()=>scan(300));
    expect(decode).toHaveBeenCalledWith(expect.anything(),1,1,{inversionAttempts:'attemptBoth'});
    expect(onCode).toHaveBeenCalledTimes(1); expect(onCode).toHaveBeenCalledWith('synthetic-qr');
    expect(track.stop).toHaveBeenCalledTimes(1);
  });
  it('stops a late camera stream after manual close',async()=>{
    let resolveStream; media.mockImplementationOnce(()=>new Promise(resolve=>{resolveStream=resolve;}));
    render(<QrScanner onCode={vi.fn()}/>);open();
    await waitFor(()=>expect(resolveStream).toBeTypeOf('function'));
    fireEvent.click(screen.getByRole('button',{name:'Tắt camera'}));
    await act(async()=>{resolveStream(stream);});
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(globalThis.requestAnimationFrame).not.toHaveBeenCalled();
  });
  it('releases camera and animation frame on unmount',async()=>{
    const view=render(<QrScanner onCode={vi.fn()}/>);open();
    await waitFor(()=>expect(frame).toBeTypeOf('function'));
    view.unmount();
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(globalThis.cancelAnimationFrame).toHaveBeenCalledWith(1);
  });
});
