import {randomUUID} from 'node:crypto';
import {expect} from '@playwright/test';
import {ORIGIN,login} from './qa.js';
import {action,read,vietnamDate} from './business.js';

const roles={admin:'admin',manager_sg:'manager.sg',manager_hn:'manager.hn',staff_sg:'staff.sg',staff_hn:'staff.hn'};
export function uniqueName(kind){return 'D10 QA '+kind+' '+randomUUID().slice(0,12)}
export async function signInRole(page,role){
  const password=process.env['B12_DEMO_'+role.toUpperCase()+'_PASSWORD'];
  if(!roles[role]||!password)throw Error('Missing disposable QA role credential');
  await page.goto('/login');
  const session=await login(page,{email:roles[role]+'@cinenova-demo.example.invalid',password});
  // HTTP 200 is not the end of login: AuthProvider still reads /users/me,
  // persists the session identity and navigates. Do not interrupt that work.
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByRole('heading',{name:'Hồ sơ tài khoản',exact:true})).toBeVisible();
  const profile=await read(page.request,'/api/v1/users/me',session.accessToken);
  expect(profile.id===session.userId&&profile.role===role.split('_')[0]).toBe(true);
  return session;
}
export async function roleContext(browser,role){
  const context=await browser.newContext({baseURL:ORIGIN});
  context.setDefaultTimeout(15_000);context.setDefaultNavigationTimeout(30_000);
  const page=await context.newPage();
  try{return {context,page,session:await signInRole(page,role)}}catch(error){await context.close();throw error}
}
async function mutation(page,method,path,button,status){
  const response=await action(page,method,path,button);
  expect(response.status()).toBe(status);
  return (await response.json()).data;
}
export async function createCinema(page,request){
  const name=uniqueName('cinema'),address='QA synthetic address';
  await page.goto('/admin/cinemas');
  await expect(page).toHaveURL(/\/admin\/cinemas$/);
  await expect(page.getByRole('heading',{name:'Quản lý cụm rạp',exact:true})).toBeVisible();
  await page.locator('#cinema-name').fill(name);
  await page.locator('#cinema-address').fill(address);
  const cinema=await mutation(page,'POST','/api/v1/cinemas','Lưu',201);
  expect(cinema.name).toBe(name);
  await expect(page.getByRole('heading',{name,exact:true})).toBeVisible();
  const persisted=await read(request,'/api/v1/cinemas/'+cinema.id);
  expect(persisted).toMatchObject({id:cinema.id,name,address});
  return cinema;
}
export async function createRoomAndSeats(page,request,cinemaId){
  const name=uniqueName('room');
  await page.goto('/admin/rooms?cinemaId='+cinemaId);
  await page.locator('#room-name').fill(name);
  const room=await mutation(page,'POST','/api/v1/cinemas/'+cinemaId+'/rooms','Lưu',201);
  expect(room).toMatchObject({cinemaId,name});
  const row=page.locator('article').filter({has:page.getByRole('heading',{name,exact:true})});
  await row.getByRole('button',{name:'Cấu hình ghế',exact:true}).click();
  await page.getByRole('button',{name:'Thêm ghế',exact:true}).click();
  await page.getByRole('button',{name:'Thêm ghế',exact:true}).click();
  await page.getByRole('button',{name:'Thêm ghế',exact:true}).click();
  await page.getByLabel('Loại ghế 3',{exact:true}).selectOption('vip');
  await page.getByRole('button',{name:'Thêm cặp ghế đôi',exact:true}).click();
  // Verify a duplicate seat is rejected in the editor before any network mutation.
  await page.getByLabel('Số ghế 2',{exact:true}).fill('1');
  await page.getByRole('button',{name:'Lưu sơ đồ',exact:true}).click();
  await expect(page.getByText('Kiểm tra hàng ghế và số ghế hợp lệ, không trùng nhau.',{exact:true})).toBeVisible();
  await page.getByLabel('Số ghế 2',{exact:true}).fill('2');
  const seats=await mutation(page,'PUT','/api/v1/rooms/'+room.id+'/seats','Lưu sơ đồ',200);
  expect(seats).toHaveLength(5);
  const actual=await read(request,'/api/v1/rooms/'+room.id+'/seats');
  expect(actual.map(s=>s.seatType).sort()).toEqual(['couple','couple','standard','standard','vip']);
  const pair=actual.filter(s=>s.seatType==='couple');
  expect(pair[0].couplePairId).toBe(pair[1].id);expect(pair[1].couplePairId).toBe(pair[0].id);
  await expect(page.getByText('Đã lưu sơ đồ ghế.',{exact:true})).toBeVisible();
  return {room,seats:actual};
}
export async function createMovie(page,request){
  const title=uniqueName('film');
  await page.goto('/admin/movies');
  await page.getByRole('button',{name:'+ Thêm Phim Mới',exact:true}).click();
  await page.locator('#admin-movie-title').fill(title);
  await page.locator('#admin-movie-duration').fill('90');
  await page.locator('#admin-movie-genre').fill('Phiêu lưu');
  await page.locator('#admin-movie-release-date').fill(vietnamDate());
  await page.locator('#admin-movie-description').fill('Synthetic film for disposable QA only.');
  const movie=await mutation(page,'POST','/api/v1/movies','Lưu Phim',201);
  expect(movie).toMatchObject({title,durationMinutes:90,genre:'Phiêu lưu',status:'now_showing',format:'2D'});
  const persisted=await read(request,'/api/v1/movies/'+movie.id);
  expect(persisted).toMatchObject({id:movie.id,title,durationMinutes:90});
  return movie;
}
export async function createCombo(page,request){
  const name=uniqueName('combo');
  await page.goto('/admin/combos');
  await page.getByRole('button',{name:'+ Thêm Combo Mới',exact:true}).click();
  await page.locator('#combo-name').fill(name);
  await page.locator('#combo-price').fill('65000');
  await page.locator('#combo-description').fill('Synthetic QA combo');
  const product=await mutation(page,'POST','/api/v1/admin/products','Lưu Combo',201);
  expect(product).toMatchObject({name,priceVnd:65000,isActive:true});
  expect((await read(request,'/api/v1/products')).find(p=>p.productId===product.productId)).toMatchObject({name,priceVnd:65000});
  return product;
}
export async function createShowtime(page,request,{cinemaId,roomId,movieId,manager=false}){
  await page.goto('/admin/showtimes');
  if(manager)await page.getByLabel('Rạp đang quản lý').selectOption(cinemaId);
  await page.getByRole('button',{name:'+ Tạo Suất Chiếu Mới',exact:true}).click();
  await page.locator('#showtime-form-movie').selectOption(movieId);
  if(!manager)await page.locator('#showtime-form-cinema').selectOption(cinemaId);
  await page.locator('#showtime-form-room').selectOption(roomId);
  await page.locator('#showtime-form-starts-at').fill(vietnamDate(1)+'T19:00');
  for(const [type,price] of [['standard','90000'],['vip','120000'],['couple','150000']])await page.locator('#showtime-price-'+type).fill(price);
  const show=await mutation(page,'POST','/api/v1/showtimes','Lưu Suất Chiếu',201);
  expect(show).toMatchObject({movieId,roomId,status:'draft'});
  expect(show.prices.map(x=>x.amountVnd).sort((a,b)=>a-b)).toEqual([90000,120000,150000]);
  await page.locator('#showtime-filter-movie').selectOption(movieId);
  await changeStatus(page,show.id,/Mở Bán Vé/,'on_sale');
  const saved=await read(request,'/api/v1/showtimes/'+show.id);
  expect(saved).toMatchObject({id:show.id,movieId,roomId,cinemaId,status:'on_sale'});
  return saved;
}
export async function changeStatus(page,id,button,status){
  const prior={on_sale:'draft',started:'on_sale',completed:'started'}[status];
  if(!prior)throw Error('Unsupported QA showtime transition');
  // Creating a showtime selects draft automatically. A successful mutation
  // leaves that filter unchanged, so the transitioned row is no longer visible.
  const filter=page.locator('#showtime-filter-status');
  await filter.selectOption(prior);
  await expect(filter).toHaveValue(prior);
  const row=page.getByRole('row').filter({hasText:'ID: '+id});
  const control=row.getByRole('button',{name:button});
  await expect(control).toBeVisible();
  const [response]=await Promise.all([
    page.waitForResponse(r=>new URL(r.url()).origin===ORIGIN&&new URL(r.url()).pathname==='/api/v1/showtimes/'+id+'/status'&&r.request().method()==='PATCH',{timeout:20_000}),
    control.click(),
  ]);
  expect(response.status()).toBe(200);
  const changed=(await response.json()).data;
  expect(changed.status).toBe(status);
  // Observe the actual post-mutation list, not just the PATCH acknowledgement.
  await filter.selectOption(status);
  await expect(filter).toHaveValue(status);
  await expect(row.getByText(new RegExp('\\('+status+'\\)
export async function checkIn(page,code,expectedStatus){
  await page.getByLabel('Mã vé hoặc nội dung QR').fill(code);
  const response=await action(page,'POST','/api/v1/tickets/check-in','Xác nhận soát vé');
  expect(response.status()).toBe(expectedStatus);
  return response.json();
}
))).toBeVisible();
}
export async function checkIn(page,code,expectedStatus){
  await page.getByLabel('Mã vé hoặc nội dung QR').fill(code);
  const response=await action(page,'POST','/api/v1/tickets/check-in','Xác nhận soát vé');
  expect(response.status()).toBe(expectedStatus);
  return response.json();
}
