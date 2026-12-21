// Shared with share-server/static/poster.mjs. Keep this renderer independent of page CSS.
export function posterSvg(sub, format = 'mobile', rank = null, code = null) {
  const wide = format === 'desktop', W = wide ? 1920 : 1080, H = wide ? 1080 : 1920;
  const T = sub.totals, fg = '#f9f3e7', muted = '#c2b6a3', orange = '#ff833d';
  const xml = v => String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
  const number = n => n == null ? '—' : Math.round(n).toLocaleString('en-US');
  const font = "'SF Pro Display','PingFang SC','Microsoft YaHei','Noto Sans CJK SC',Arial,sans-serif";
  const text = (x,y,label,size,weight=500,color=fg,align='start',space=0) =>
    `<text x="${x}" y="${y}" text-anchor="${align}" font-size="${size}" font-weight="${weight}" fill="${color}" letter-spacing="${space}">${xml(label)}</text>`;
  const approx = t => Array.from(t).reduce((n,c)=>n+(/[^\x00-\x7f]|[MW@]/.test(c)?1:.62),0);
  const clip = (v,len) => {
    const chars = Array.from(String(v||''));
    if(approx(chars.join(''))<=len) return chars.join('');
    while(chars.length && approx(chars.join(''))>len-1) chars.pop();
    return chars.join('')+'…';
  };
  const line = (x,y,x2,y2) => `<path d="M${x} ${y}L${x2} ${y2}" stroke="#f5dbb8" stroke-opacity=".24" stroke-width="2"/>`;
  const date = s => s.slice(5).replace('-','.');
  const years = sub.range[0].slice(0,4)===sub.range[1].slice(0,4)?String(sub.year):sub.range.map(s=>s.slice(0,4)).join('–');
  const scope = sub.sources?.length===1 ? sub.sources[0] : sub.sources?.length ? sub.sources.length+' 个工作台' : '全部工作台';
  const model = String(sub.mainModel||'模型未标明').replace(/^gpt-/,'GPT-').replace(/-sol$/,' Sol').replace(/^claude-(\w+)-(\d+)-(\d+).*$/i,(_,f,a,b)=>'Claude '+f[0].toUpperCase()+f.slice(1)+' '+a+'.'+b);
  const val = T.tokens/1e8, val2=T.tokens/1e4;
  const unit = val>=1?'亿':val2>=1?'万':'';
  const num = val>=1?String(+val.toFixed(val>=1000?0:val>=100?1:2)):val2>=1?String(+val2.toFixed(val2>=100?0:1)):number(T.tokens);
  const numSize=Math.min(wide?206:216,Math.round((wide?680:753)/(.58*num.length)));
  const x = wide?104:78, right=W-x;
  const logo = `<g transform="translate(${x+30} 105)">${[30,19,8].map((r,i)=>`<circle r="${r}" stroke="${orange}" stroke-width="4" opacity="${.5+.25*i}" fill="${i===2?orange:'none'}"/>`).join('')}</g>`;
  // One illuminated tick per active day. Position denotes progress, not a calendar date.
  const days = Math.round((Date.parse(sub.range[1].slice(0,4)+'-12-31')-Date.parse(sub.range[0].slice(0,4)+'-01-01'))/864e5)+1;
  const ticks=Math.min(366,days), lit=Math.round(ticks*T.activeDays/days);
  const pt=(a,r)=>[+(r*Math.sin(a)).toFixed(1),+(-r*Math.cos(a)).toFixed(1)].join(' ');
  const paths=['','','',''];
  for(let i=0;i<ticks;i++){
    const a=i/ticks*2*Math.PI;
    const r=322+26*Math.sin(5*a+.9)+19*Math.sin(9*a)+14*Math.cos(16*a+.4)+7*Math.sin(29*a);
    const k=i>=lit?3:(i%12===0?2:i%4===0?1:0);
    paths[k]+='M'+pt(a,232)+'L'+pt(a,r);
  }
  const ring=`<g transform="translate(${wide?1408:540} ${wide?552:583})">
  ${[167,192,218,302,375,400].map((r,i)=>`<circle r="${r}" fill="none" stroke="#ef974c" stroke-opacity="${i===2?.56:.22}" stroke-width="1.5"/>`).join('')}
  ${paths.map((d,i)=>d?`<path d="${d}" fill="none" stroke="${['url(#fire)','#ff9d51','#ffd897','#594133'][i]}" stroke-width="${i===2?3.7:3}" stroke-linecap="round"/>`:'').join('')}
  ${Array.from({length:60},(_,i)=>`<path d="M0 -408v${i%5?7:15}" transform="rotate(${i*6})" stroke="#ffcd8a" stroke-width="2" opacity="${i%5?.4:.9}"/>`).join('')}
  ${text(0,13,number(T.activeDays),T.activeDays>999?80:107,700,fg,'middle',-3)}
  ${text(0,76,'活跃天数',31,500,muted,'middle',4)}
  </g>`;
  const vY=wide?480:1260, w=wide?790:924, y=wide?673:1450;
  const stats=[[T.sessions||null,'主会话'],[T.projects||null,'项目数'],[T.longestStreak,'最长连击 · 天']];
  const cols=stats.map(([v,l],i)=>{
    const left=x+Math.round(w/3*i);
    return text(left,y+85,number(v),number(v).length>7?43:55,650)+text(left,y+138,l,wide?28:32,400,muted);
  }).join('');
  const qrSize=wide?172:208, qrX=wide?x+w-qrSize:right-qrSize, qrY=H-qrSize-(wide?17:36);
  const available=code?w-qrSize-24:w;
  const badge=code?`<g aria-label="个人页二维码" transform="translate(${qrX} ${qrY}) scale(${qrSize/code.side})"><rect width="${code.side}" height="${code.side}" rx="1.6" fill="#fff"/><path fill="#100e0b" shape-rendering="crispEdges" d="${code.path}"/></g>`:'';
  let tags='',offset=0;
  for(const word of (sub.keywords||[]).slice(0,5)){
    const name=clip(word,8), width=approx(name)*29+48;
    if(offset+width>available)break;
    tags+=`<rect x="${x+offset}" y="${H-(code?(wide?135:184):123)}" rx="29" width="${width}" height="58" fill="#291e14" stroke="#583720" stroke-width="1.5"/>`+text(x+offset+width/2,H-(code?(wide?96:145):84),name,28,500,'#ffbf87','middle');
    offset+=width+14;
  }
  const by = sub.nickname ? clip(sub.nickname,13)+(rank?'   ·   #'+number(rank.rank):'') : 'AI WRAPPED';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${xml(sub.nickname||scope)} · ${xml(years)} AI 年度报告" font-family="${font}">
  <defs><radialGradient id="glow" gradientUnits="userSpaceOnUse" cx="${wide?1430:540}" cy="${wide?525:550}" r="890"><stop stop-color="#21150d"/><stop offset=".41" stop-color="#331b0c"/><stop offset=".85" stop-color="#15120e"/><stop offset="1" stop-color="#100e0b"/></radialGradient>
  <linearGradient id="fire" x1="0%" y1="0%" x2="100%" y2="80%"><stop stop-color="#ffd195"/><stop offset=".43" stop-color="#ff8338"/><stop offset="1" stop-color="#f34e13"/></linearGradient></defs>
  <rect width="100%" height="100%" fill="url(#glow)"/>
  <g transform="translate(${wide?1408:540} ${wide?552:583})">${Array.from({length:34},(_,i)=>`<circle r="${448+i*42}" fill="none" stroke="#ffdaaa" stroke-width="1.6" opacity=".04"/>`).join('')}</g>
  ${logo}${text(x+84,119,'我的 '+years+' AI 年度报告',wide?44:years.length>4?32:38,700)}
  ${text(right,116,clip(by,wide?24:years.length>4?10:11),wide?32:34,500,muted,'end')}
  ${ring}
  ${text(x,wide?248:1053,scope+'    /    '+date(sub.range[0])+' — '+date(sub.range[1]),wide?32:36,500,muted)}
  <text x="${x-6}" y="${vY}" font-weight="700" fill="${fg}"><tspan font-size="${numSize}" letter-spacing="-6">${num}</tspan><tspan dx="16" font-size="70" fill="${orange}">${unit}</tspan><tspan dx="20" font-size="38" fill="${muted}">Tokens</tspan></text>
  ${text(x,vY+113,clip(sub.persona,14),wide?56:62,650)}
  ${line(x,y,x+w,y)}${cols}${line(x,y+190,x+w,y+190)}
  ${text(x,y+(code?249:273),'主力模型',wide?29:33,450,muted)}
  ${text(x+(wide?166:188),y+(code?249:273),clip(model,code?(wide?12:13):(wide?16:18)),wide?35:39,600)}
  ${code?text(x,H-(wide?38:68),clip(code.host,22),wide?30:34,500,orange,'start',1):tags||text(x,H-80,'AI WRAPPED    /    '+years,26,500,orange,'start',4)}
  ${code?tags+badge:''}
  </svg>`;
}

// The browser rasterizes the same self-contained SVG used for preview.
export async function posterPng(svg) {
  const src=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml;charset=utf-8'}));
  try {
    const img=new Image();
    img.src=src;
    await img.decode();
    const c=document.createElement('canvas');
    c.width=img.naturalWidth;
    c.height=img.naturalHeight;
    c.getContext('2d').drawImage(img,0,0);
    const blob=await new Promise(resolve=>c.toBlob(resolve,'image/png'));
    if(!blob)throw new Error('无法生成 PNG');
    return blob;
  } finally { URL.revokeObjectURL(src); }
}
export async function downloadPoster(svg,filename,ready=null){
    const blob=ready||await posterPng(svg);
    const a=Object.assign(document.createElement('a'),{href:URL.createObjectURL(blob),download:filename});
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
