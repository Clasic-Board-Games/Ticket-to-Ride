const path=require('path');const M=p=>require(path.join('/tmp/geo/node_modules',p));const d3=M('d3-geo');
const us=JSON.parse(require('fs').readFileSync('/tmp/geo/us.json'));
const proj=d3.geoAlbersUsa().scale(1300).translate([487.5,305]);
const RAW=`Birmingham|AL|33.52|-86.81
Phoenix|AZ|33.45|-112.07
Tucson|AZ|32.22|-110.97
Little Rock|AR|34.75|-92.29
Los Angeles|CA|34.05|-118.24
San Francisco|CA|37.77|-122.42
San Diego|CA|32.72|-117.16
Sacramento|CA|38.58|-121.49
Denver|CO|39.74|-104.99
Hartford|CT|41.76|-72.69
Dover|DE|39.16|-75.52
Miami|FL|25.76|-80.19
Jacksonville|FL|30.33|-81.66
Tampa|FL|27.95|-82.46
Atlanta|GA|33.75|-84.39
Savannah|GA|32.08|-81.09
Boise|ID|43.62|-116.20
Chicago|IL|41.88|-87.63
Indianapolis|IN|39.77|-86.16
Des Moines|IA|41.59|-93.62
Wichita|KS|37.69|-97.34
Louisville|KY|38.25|-85.76
New Orleans|LA|29.95|-90.07
Shreveport|LA|32.53|-93.75
Portland, ME|ME|43.66|-70.26
Baltimore|MD|39.29|-76.61
Boston|MA|42.36|-71.06
Detroit|MI|42.33|-83.05
Minneapolis|MN|44.98|-93.27
Duluth|MN|46.79|-92.10
Jackson|MS|32.30|-90.18
Kansas City|MO|39.10|-94.58
St. Louis|MO|38.63|-90.20
Billings|MT|45.78|-108.50
Missoula|MT|46.87|-113.99
Omaha|NE|41.26|-95.93
Las Vegas|NV|36.17|-115.14
Reno|NV|39.53|-119.81
Manchester|NH|42.99|-71.46
Atlantic City|NJ|39.36|-74.42
Albuquerque|NM|35.08|-106.65
New York|NY|40.71|-74.01
Buffalo|NY|42.89|-78.88
Albany|NY|42.65|-73.75
Charlotte|NC|35.23|-80.84
Raleigh|NC|35.78|-78.64
Fargo|ND|46.88|-96.79
Bismarck|ND|46.81|-100.78
Columbus|OH|39.96|-83.00
Cleveland|OH|41.50|-81.69
Cincinnati|OH|39.10|-84.51
Oklahoma City|OK|35.47|-97.52
Portland|OR|45.52|-122.68
Philadelphia|PA|39.95|-75.17
Pittsburgh|PA|40.44|-79.99
Providence|RI|41.82|-71.41
Charleston|SC|32.78|-79.93
Columbia|SC|34.00|-81.03
Sioux Falls|SD|43.54|-96.73
Rapid City|SD|44.08|-103.23
Nashville|TN|36.16|-86.78
Memphis|TN|35.15|-90.05
Houston|TX|29.76|-95.37
Dallas|TX|32.78|-96.80
San Antonio|TX|29.42|-98.49
El Paso|TX|31.76|-106.49
Amarillo|TX|35.22|-101.83
Salt Lake City|UT|40.76|-111.89
Burlington|VT|44.48|-73.21
Norfolk|VA|36.85|-76.29
Richmond|VA|37.54|-77.44
Seattle|WA|47.61|-122.33
Spokane|WA|47.66|-117.43
Charleston, WV|WV|38.35|-81.63
Milwaukee|WI|43.04|-87.91
Green Bay|WI|44.51|-88.01
Cheyenne|WY|41.14|-104.82
Casper|WY|42.87|-106.31`;
let C=RAW.split('\n').map(l=>{const [n,st,la,lo]=l.split('|');const [x,y]=proj([+lo,+la]);return {n,st,rx:x,ry:y,x,y};});
// relax: min spacing
const MIN=31;
for(let it=0;it<300;it++){C.forEach((a,i)=>C.forEach((b,j)=>{if(j<=i)return;const dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy)||1;if(d<MIN){const p=(MIN-d)/2*0.5;a.x-=dx/d*p;a.y-=dy/d*p;b.x+=dx/d*p;b.y+=dy/d*p;}}));
 C.forEach(c=>{c.x+= (c.rx-c.x)*0.02;c.y+=(c.ry-c.y)*0.02;});}
C.forEach(c=>{c.x=Math.round(c.x);c.y=Math.round(c.y);c.rx=Math.round(c.rx);c.ry=Math.round(c.ry)});
// gabriel graph on relaxed positions
let E=[];
for(let i=0;i<C.length;i++)for(let j=i+1;j<C.length;j++){const a=C[i],b=C[j];const mx=(a.x+b.x)/2,my=(a.y+b.y)/2,r2=((a.x-b.x)**2+(a.y-b.y)**2)/4;
 if(C.every((c,k)=>k==i||k==j||((c.x-mx)**2+(c.y-my)**2)>=r2*0.92))E.push([i,j]);}
const L=e=>Math.hypot(C[e[0]].x-C[e[1]].x,C[e[0]].y-C[e[1]].y);
E=E.filter(e=>L(e)<=190);
const ii=n=>C.findIndex(c=>c.n==n);[['Miami','Jacksonville'],['Atlanta','Charlotte']].forEach(([a,b])=>{if(!E.some(e=>(e[0]==ii(a)&&e[1]==ii(b))||(e[1]==ii(a)&&e[0]==ii(b))))E.push([Math.min(ii(a),ii(b)),Math.max(ii(a),ii(b))]);});
const deg=C.map((_,i)=>E.filter(e=>e[0]==i||e[1]==i).length);
console.error('cities',C.length,'edges',E.length,'minDeg',Math.min(...deg), C.filter((c,i)=>deg[i]<2).map(c=>c.n));
// connectivity
const par=C.map((_,i)=>i);const f=x=>par[x]==x?x:(par[x]=f(par[x]));E.forEach(e=>par[f(e[0])]=f(e[1]));console.error('components',new Set(C.map((_,i)=>f(i))).size);
const COLS=['coal','timber','grain','steel','citrus','cattle','mail','produce'];
let seed=11;const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647};
const DBL=[['Los Angeles','San Francisco'],['Chicago','Milwaukee'],['New York','Philadelphia'],['Dallas','Houston'],['Chicago','Indianapolis'],['Atlanta','Charlotte'],['Seattle','Portland'],['Los Angeles','Las Vegas'],['Chicago','Detroit'],['Kansas City','St. Louis']];
const out=[];const cnt={};
E.forEach(([i,j])=>{const len=Math.max(1,Math.min(6,Math.round(L([i,j])/24)));const col=rnd()<0.2?'any':COLS[Math.floor(rnd()*8)];out.push([i,j,len,col,0]);cnt[len]=(cnt[len]||0)+1;
 if(DBL.some(p=>(p[0]==C[i].n&&p[1]==C[j].n)||(p[1]==C[i].n&&p[0]==C[j].n))){let c2=COLS[Math.floor(rnd()*8)];if(c2===col)c2='any';out.push([i,j,len,c2,1]);}});
console.error('lens',cnt,'doubles',out.filter(e=>e[4]).length,'missing doubles',DBL.filter(p=>!E.some(([i,j])=>(C[i].n==p[0]&&C[j].n==p[1])||(C[i].n==p[1]&&C[j].n==p[0]))));
const idx=Object.fromEntries(C.map((c,i)=>[c.n,i]));
function sp(a,b){const D=C.map(()=>1e9);D[idx[a]]=0;const done=new Set();for(;;){let u=-1;D.forEach((d,i)=>{if(!done.has(i)&&(u<0||d<D[u]))u=i});if(u<0||D[u]>=1e9)break;done.add(u);out.forEach(e=>{if(e[0]==u&&D[u]+e[2]<D[e[1]])D[e[1]]=D[u]+e[2];if(e[1]==u&&D[u]+e[2]<D[e[0]])D[e[0]]=D[u]+e[2];})}return D[idx[b]];}
const T=[['Seattle','Miami'],['Los Angeles','New York'],['Dallas','Minneapolis'],['Boston','Phoenix'],['Portland','Atlanta'],['Billings','New Orleans'],['Las Vegas','Philadelphia'],['Denver','Charlotte']].map(([a,b])=>[a,b,sp(a,b)]);
console.error(T.map(t=>t.join(' ')).join(' | '));
// state fills from us.json
const adj=us.states.map(()=>[]);us.edges.forEach(([i,j])=>{adj[i].push(j);adj[j].push(i)});const fill=[];us.states.forEach((s,i)=>{const used=adj[i].map(j=>fill[j]);let c=0;while(used.includes(c))c++;fill[i]=c;});
const data={P:us.states.map((s,i)=>[s.d,fill[i]]),S:C.map(c=>[c.st,c.n,c.x,c.y,c.rx,c.ry]),E:out,T};
require('fs').writeFileSync('/tmp/geo/citydata.json',JSON.stringify(data));console.error('bytes',JSON.stringify(data).length);
