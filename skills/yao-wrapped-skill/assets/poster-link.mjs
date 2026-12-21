import qrcode from './qrcode.mjs';
export function posterCode(base,id){
  let url;
  try { url=new URL(base+'/u/'+id); } catch { return null; }
  if(!/^https?:$/.test(url.protocol) || url.href.length>500)return null;
  const qr=qrcode(0,'M');
  qr.addData(url.href,'Byte');
  qr.make();
  const n=qr.getModuleCount();
  let path='';
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    if(!qr.isDark(y,x))continue;
    const start=x;
    while(x+1<n&&qr.isDark(y,x+1))x++;
    path+=`M${start+4} ${y+4}h${1+x-start}v1H${start+4}z`;
  }
  return {side:n+8,path,host:url.host};
}
