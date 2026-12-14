import {describe,it,expect} from 'vitest';
import express from 'express';
import request from 'supertest';
import {createApp} from '../src/app.js';
import {publicCatalogCompression} from '../src/middleware/public-compression.js';
function fixture(){
  const app=express();app.use(publicCatalogCompression());
  app.use(express.json());app.use((req,res)=>{
    if(req.query.private==='1')res.set('Cache-Control','no-store');
    if(req.query.cookie==='1')res.set('Set-Cookie','synthetic=1; HttpOnly');
    if(req.query.stream==='1')return res.type('text/event-stream').send('x'.repeat(4000));
    res.status(req.query.error==='1'?400:200).json({data:'a'.repeat(4000)});
  });return app;
}
describe('D13 safe compression',()=>{
  it('compresses public catalogue JSON and preserves the decoded DTO',async()=>{
    const r=await request(fixture()).get('/api/v1/movies').set('Accept-Encoding','gzip').expect(200);
    expect(r.headers['content-encoding']).toBe('gzip');expect(r.headers.vary).toMatch(/Accept-Encoding/i);expect(r.body.data).toBe('a'.repeat(4000));
  });
  it.each(['/api/v1/auth/login','/api/v1/bookings/me','/internal/v1/payments/refund','/share/movies/1','/api/v1/movies?private=1','/api/v1/movies?cookie=1','/api/v1/movies?error=1','/api/v1/movies?stream=1'])('does not compress %s',async path=>{
    const r=await request(fixture()).get(path).set('Accept-Encoding','gzip');expect(r.headers['content-encoding']).toBeUndefined();
  });
  it.each(['Authorization','Cookie','Range'])('does not compress requests with %s',async header=>{
    const r=await request(fixture()).get('/api/v1/movies').set('Accept-Encoding','gzip').set(header,'synthetic');expect(r.headers['content-encoding']).toBeUndefined();
  });
  it('respects identity encoding and HEAD',async()=>{
    expect((await request(fixture()).get('/api/v1/movies').set('Accept-Encoding','identity')).headers['content-encoding']).toBeUndefined();
    expect((await request(fixture()).head('/api/v1/movies').set('Accept-Encoding','gzip')).headers['content-encoding']).toBeUndefined();
  });
});

describe('D13 compression at actual mounted Core routes',()=>{
  const data={data:[{id:'synthetic-catalogue-row',description:'a'.repeat(4000)}]};
  function core(){
    const app=createApp();
    app.set('movieService',{listMovies:async()=>data,searchMovies:async()=>data});
    app.set('showtimeService',{listShowtimes:async()=>data});
    app.set('cinemaService',{listCinemas:async()=>data});
    app.set('bookingService',{listProducts:async()=>data});
    return app;
  }
  it.each(['movies','showtimes','cinemas','products'])('compresses mounted /api/v1/%s and preserves its DTO',async resource=>{
    const path='/api/v1/'+resource+(resource==='products'?'':'?page=1&limit=10');
    const r=await request(core()).get(path).set('Accept-Encoding','gzip').expect(200);
    expect(r.headers['content-encoding']).toBe('gzip');
    expect(r.headers.vary).toMatch(/Accept-Encoding/i);
    expect(r.body).toEqual(data);
  });
  it.each(['Authorization','Cookie','Range'])('excludes mounted catalogue requests carrying %s',async header=>{
    const r=await request(core()).get('/api/v1/movies?page=1&limit=10')
      .set('Accept-Encoding','gzip').set(header,'synthetic').expect(200);
    expect(r.headers['content-encoding']).toBeUndefined();
    expect(r.body).toEqual(data);
  });
  it('does not extend the allowlist to a nested non-list route',async()=>{
    const r=await request(core()).get('/api/v1/movies/search?q=qa')
      .set('Accept-Encoding','gzip').expect(200);
    expect(r.headers['content-encoding']).toBeUndefined();
    expect(r.body).toEqual(data);
  });
});
