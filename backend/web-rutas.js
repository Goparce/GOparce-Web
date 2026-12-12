'use strict';
const fs=require('node:fs'),path=require('node:path');
const {envolver:wrap}=require('./web-base');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
module.exports=function(app,S){
 const html=fs.readFileSync(path.join(__dirname,'../panel/web.html'),'utf8');
 const pagina=wrap(async(req,res)=>{const c=await S.efectiva();const preview=req.query.preview==='1';res.set({'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; font-src 'self'; connect-src 'self'; frame-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'; form-action 'self'",'X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin','Cache-Control':'no-store'});if(preview)res.set('X-Robots-Tag','noindex,nofollow');if(c.mantenimiento.activo&&!preview)res.status(503).set('Retry-After','3600');let out=html.replace(/<title>[^<]*<\/title>/,()=>'<title>'+esc(c.seo.titulo)+'</title>').replace(/(<meta name="description" content=")[^"]*/,()=>'<meta name="description" content="'+esc(c.seo.descripcion)).replace(/(<meta property="og:title" content=")[^"]*/,()=>'<meta property="og:title" content="'+esc(c.seo.titulo)).replace(/(<meta property="og:description" content=")[^"]*/,()=>'<meta property="og:description" content="'+esc(c.seo.descripcion));if(c.seo.imagen)out=out.replace('</head>','<meta property="og:image" content="https://goparce.co/web/activos/'+esc(c.seo.imagen)+'"></head>');res.type('html').send(out);});
 app.get(['/', '/web.html','/panel/web.html'],pagina);
 app.get('/robots.txt',(req,res)=>res.type('text/plain').send('User-agent: *\nAllow: /\nDisallow: /panel/\nDisallow: /admin/\nDisallow: /web-cuentas/\nDisallow: /*?preview=\nSitemap: https://goparce.co/sitemap.xml\n'));
 app.get('/sitemap.xml',(req,res)=>res.type('application/xml').send('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://goparce.co/</loc></url></urlset>'));
};
