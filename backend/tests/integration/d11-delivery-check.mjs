// D11 Foundation compatibility only. Actual Core/D06 service and PostgreSQL,
// rollback-only synthetic fixtures; no production recipient or SMTP in this test.
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import knex from 'knex';
import QRCode from 'qrcode';
import { issueTicketsForConfirmedBooking, verifyTicketQrToken } from '../../src/modules/ticket/ticket.service.js';
import { createTicketLookupService } from '../../src/modules/ticket/ticket.lookup.service.js';
import { TICKET_STATUS } from '../../src/modules/ticket/ticket.contract.js';
import { hashTicketManualCode } from '../../src/modules/ticket/ticket.crypto.js';
import { renderTicket } from '../../src/modules/notification/delivery-templates.js';

const connection = process.env.TEST_DATABASE_URL;
if (!connection || new URL(connection).pathname !== '/cinema_test') {
  throw new Error('D11 integration tests only run on cinema_test');
}
const db = knex({ client: 'pg', connection, pool: { min: 0, max: 6 } });
const rollback = new Error('D11_ROLLBACK');
async function insertId(trx, table, data) {
  const [row] = await trx(table).insert(data).returning('id');
  return row.id;
}

test('D11 renders actual D06 PostgreSQL delivery projection for valid, used and cancelled tickets', async t => {
  t.after(() => db.destroy());
  let passed = false;
  try {
    await db.transaction(async trx => {
      const cinemaId = await insertId(trx, 'cinemas', { name: 'D11 CI ' + randomUUID(), address: 'Sandbox' });
      const roomId = await insertId(trx, 'rooms', { cinema_id: cinemaId, name: 'D11 Room' });
      const movieId = await insertId(trx, 'movies', { title: 'D11 Movie', duration_minutes: 100 });
      const showtimeId = await insertId(trx, 'showtimes', {
        movie_id: movieId, room_id: roomId,
        starts_at: '2030-07-20T10:00:00Z', ends_at: '2030-07-20T11:40:00Z',
      });
      const email = 'd11-contract@example.invalid';
      const reference = 'BK-D11-' + randomUUID();
      const bookingId = await insertId(trx, 'bookings', {
        showtime_id: showtimeId, guest_email: email, reference_code: reference,
        status: 'confirmed', total_amount_vnd: 255000,
      });
      const bookingSeats = [];
      for (let i=1; i<=3; i++) {
        const seatId = await insertId(trx,'seats',{room_id:roomId,row_label:'A',seat_number:i});
        const showtimeSeatId = await insertId(trx,'showtime_seats',{showtime_id:showtimeId,seat_id:seatId,status:'sold'});
        bookingSeats.push(await insertId(trx,'booking_seats',{booking_id:bookingId,showtime_seat_id:showtimeSeatId,unit_price_vnd:85000}));
      }
      const issued = await trx.transaction(tx => issueTicketsForConfirmedBooking(tx, bookingId));
      assert.equal(issued.createdCount,3);
      // Synthetic historical statuses to exercise the actual D06 projection, not a cancellation/check-in flow.
      await trx('tickets').where({booking_seat_id:bookingSeats[1]}).update({status:TICKET_STATUS.USED,checked_in_at:new Date()});
      await trx('tickets').where({booking_seat_id:bookingSeats[2]}).update({status:TICKET_STATUS.CANCELLED});
      let otp, delivery;
      const service = createTicketLookupService(trx, {
        secret: randomUUID()+randomUUID(),
        mailer: {
          configured:true,
          async sendOtp(message){otp=message.code;},
          async sendConfirmation(message){delivery=message;},
        },
        logger:{warn(){}},
      });
      const start=await service.request({referenceCode:reference,email},'d11-request');
      assert.ok(typeof otp==='string','D06 OTP captured');
      const result=await service.verify({lookupId:start.lookupId,code:otp},'d11-verify');
      assert.equal(result.emailSent,true);
      assert.equal(delivery.tickets.length,3);
      assert.ok(delivery.to===email && delivery.booking.referenceCode===reference,'correct recipient and booking');
      const valid=delivery.tickets.find(x=>x.status===TICKET_STATUS.VALID);
      const used=delivery.tickets.find(x=>x.status===TICKET_STATUS.USED);
      const cancelled=delivery.tickets.find(x=>x.status===TICKET_STATUS.CANCELLED);
      assert.ok(valid&&used&&cancelled,'all statuses present');
      assert.ok(valid.startsAt instanceof Date,'actual PostgreSQL timestamp is Date');
      assert.ok((await verifyTicketQrToken(trx,valid.qrCode)).valid,'valid Core QR');
      const row=await trx('tickets').where({id:valid.ticketId}).first('manual_code_hash');
      assert.ok(hashTicketManualCode(valid.manualCode)===row.manual_code_hash,'Core manual credential matches stored hash');
      assert.ok([used,cancelled].every(x=>x.qrCode===null&&x.manualCode===null),'nonvalid credentials withheld');
      assert.ok(result.tickets.every(x=>!Object.hasOwn(x,'qrCode')),'no raw QR in D06 public result');
      let qrCalls=0;
      const message=await renderTicket({email:delivery.to,referenceCode:delivery.booking.referenceCode,tickets:delivery.tickets},{
        toPng:async(value,options)=>{
          qrCalls++;
          assert.ok(value===valid.qrCode,'render original Core credential only');
          return QRCode.toBuffer(value,options);
        },
      });
      assert.equal(qrCalls,1);
      assert.equal(message.attachments.length,1);
      assert.ok(message.text.includes(valid.manualCode),'manual credential preserved');
      assert.ok(!message.text.includes(valid.qrCode)&&!message.html.includes(valid.qrCode),'raw QR not in rendered body');
      assert.match(message.text,/Vé đã sử dụng/);
      assert.match(message.text,/Vé đã hủy/);
      assert.match(message.text,/Ghế A1/);
      assert.match(message.text,/Ghế A2/);
      assert.match(message.text,/Ghế A3/);
      passed=true;
      throw rollback;
    });
  } catch(error) {
    if(error!==rollback) throw error;
  }
  assert.equal(passed,true);
});
