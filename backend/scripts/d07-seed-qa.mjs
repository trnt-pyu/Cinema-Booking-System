import knex from 'knex';
import QRCode from 'qrcode';
import { assertDatabase, makeFixtures } from './d07-fixtures.mjs';
const connection = process.env.DATABASE_URL;
assertDatabase(connection, ['/cinema_d07_qa']);
const db = knex({client:'pg',connection});
try {
  const f = await makeFixtures(db);
  // A4 only: disposable QR image for physical camera QA; never commit the image.
  await QRCode.toFile('/tmp/d07-qa.png', f.ticketsA[3].qrCode, { width: 360 });
  console.log(JSON.stringify({ staffEmail:f.staffA.email, password:f.password, otherStaffEmail:f.staffB.email, managerEmail:f.manager.email, customerEmail:f.customer.email,
    showtimeA:f.showtimes[0],showtimeB:f.showtimes[1], manualCode:f.ticketsA[0].manualCode, concurrentCode:f.ticketsA[1].manualCode,
    cancelledCode:f.ticketsA[2].manualCode, cameraImage:'/tmp/d07-qa.png', spareCode:f.ticketsA[4].manualCode, crossCinemaCode:f.ticketsB[0].manualCode },null,2));
} finally { await db.destroy(); }
