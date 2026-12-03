// Disposable D08 CI fixture; read via stdin in the local QA container only.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { loadConfig } from './staging/config.mjs';
const cfg=loadConfig();
const url=new URL(process.env.DATABASE_URL);
assert.ok(cfg.local && process.env.RENDER !== 'true' && process.env.D08_DB_QA==='true');
assert.match(process.env.D08_QA_PROJECT||'',/^cinema-d08-qa-[a-f0-9]{12}$/);
assert.equal(url.hostname,'db');assert.equal(url.pathname,'/cinema_staging');assert.equal(url.username,'cinema_staging');
const {db}=await import('./src/config/db.js');
try{
  const info=(await db.raw('SELECT current_database() AS name, current_user AS username')).rows[0];
  assert.equal(info.name,'cinema_staging');assert.equal(info.username,'cinema_staging');
  const id=await db.transaction(async trx=>{
    const insert=async(table,data)=>(await trx(table).insert(data).returning('id'))[0].id;
    const cinemaId=await insert('cinemas',{name:'D08 Seat QA '+randomUUID(),address:'Disposable synthetic data'});
    const roomId=await insert('rooms',{cinema_id:cinemaId,name:'D08 Seat QA'});
    const movieId=await insert('movies',{title:'D08 Seat QA',duration_minutes:100});
    const showtimeId=await insert('showtimes',{movie_id:movieId,room_id:roomId,starts_at:trx.raw("CURRENT_TIMESTAMP + INTERVAL '1 day'"),ends_at:trx.raw("CURRENT_TIMESTAMP + INTERVAL '1 day 100 minutes'"),status:'on_sale'});
    const seatId=await insert('seats',{room_id:roomId,row_label:'A',seat_number:1,seat_type:'standard'});
    await trx('prices').insert({showtime_id:showtimeId,seat_type:'standard',amount_vnd:85000});
    await trx('showtime_seats').insert({showtime_id:showtimeId,seat_id:seatId,status:'available'});
    return showtimeId;
  });
  console.log('D08_SEAT_FIXTURE='+id);
}finally{await db.destroy();}
