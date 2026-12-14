import compression from 'compression';
// Only anonymous, public catalogue GETs. Never compress Auth, Booking, Ticket,
// Payment, Notification, internal signed traffic, share HTML or a secret-bearing response.
const paths=new Set(['/api/v1/movies','/api/v1/showtimes','/api/v1/cinemas','/api/v1/products']);
export function publicCatalogCompression(){
  return compression({threshold:1024,filter(req,res){
    // The response can be written inside a mounted router where req.path is relative.
    if(req.method!=='GET'||!paths.has(req.originalUrl.split('?')[0])||req.get('Authorization')||req.get('Cookie')||
      req.get('Range')||res.statusCode!==200||res.getHeader('Set-Cookie')||
      /(?:no-store|private|no-transform)/i.test(String(res.getHeader('Cache-Control')||''))||
      !/^application\/json(?:;|$)/i.test(String(res.getHeader('Content-Type')||'')))return false;
    return compression.filter(req,res);
  }});
}
