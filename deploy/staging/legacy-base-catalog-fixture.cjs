// QA fixture only: exact 00_demo_catalog seed from deployed revision 10125493843b9e4099ec461ea07e7113b81f183c.
// Dữ liệu minh họa cho D1–D4, không phải phim hay rạp có thật.
exports.seed = async function (knex) {
  const cinemaId = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
  const roomId = 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
  const movieId = 'cccccccc-cccc-4ccc-cccc-cccccccccccc';
  const showtimeId = 'dddddddd-dddd-4ddd-dddd-dddddddddddd';
  await knex('cinemas').insert({ id: cinemaId, name: 'Rạp mẫu A', address: 'Dữ liệu mẫu' }).onConflict('id').ignore();
  await knex('rooms').insert({ id: roomId, cinema_id: cinemaId, name: 'Phòng 1' }).onConflict('id').ignore();
  await knex('movies').insert({ id: movieId, title: 'Phim demo', duration_minutes: 100 }).onConflict('id').ignore();
  await knex('showtimes').insert({
    id: showtimeId, movie_id: movieId, room_id: roomId,
    starts_at: '2027-01-01T12:00:00+07:00',
    ends_at: '2027-01-01T13:40:00+07:00',
    status: 'draft',
  }).onConflict('id').ignore();
  for (let number = 1; number <= 6; number += 1) {
    const id = `eeeeeeee-eeee-4eee-8eee-${String(number).padStart(12, '0')}`;
    await knex('seats').insert({ id, room_id: roomId, row_label: 'A', seat_number: number, seat_type: number <= 4 ? 'standard' : 'vip' }).onConflict('id').ignore();
  }
  await knex('products').insert([
    {
      id: 'ffffffff-ffff-4fff-8fff-fffffffffff1',
      name: 'Combo bắp nước đơn',
      price_vnd: 79000,
    },
    {
      id: 'ffffffff-ffff-4fff-8fff-fffffffffff2',
      name: 'Combo bắp nước đôi',
      price_vnd: 129000,
    },
  ]).onConflict('id').ignore();
};
