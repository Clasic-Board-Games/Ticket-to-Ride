const path=require('path');const M=p=>require(path.join('/tmp/geo/node_modules',p));
const d3=M('d3-geo'),tc=M('topojson-client'),ts=M('topojson-simplify');const fs=require('fs');
const COLS=['coal','timber','grain','steel','citrus','cattle','mail','produce'];
function rng(seed){return()=>{seed=(seed*16807)%2147483647;return seed/2147483647}}
function relax(C,MIN,it=300,pull=0.02){for(let k=0;k<it;k++){C.forEach((a,i)=>C.forEach((b,j)=>{if(j<=i)return;const dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy)||1;if(d<MIN){const p=(MIN-d)/4;a.x-=dx/d*p;a.y-=dy/d*p;b.x+=dx/d*p;b.y+=dy/d*p;}}));C.forEach(c=>{c.x+=(c.rx-c.x)*pull;c.y+=(c.ry-c.y)*pull;});}C.forEach(c=>{c.x=Math.round(c.x);c.y=Math.round(c.y);c.rx=Math.round(c.rx);c.ry=Math.round(c.ry)});}
function gabriel(C,maxL){const E=[];for(let i=0;i<C.length;i++)for(let j=i+1;j<C.length;j++){const a=C[i],b=C[j];const mx=(a.x+b.x)/2,my=(a.y+b.y)/2,r2=((a.x-b.x)**2+(a.y-b.y)**2)/4;if(Math.sqrt(r2)*2>maxL)continue;if(C.every((c,k)=>k==i||k==j||((c.x-mx)**2+(c.y-my)**2)>=r2*0.92))E.push([i,j]);}return E;}
function sp(C,E,a,b){const ix=n=>C.findIndex(c=>c.n==n);const D=C.map(()=>1e9);D[ix(a)]=0;const done=new Set();for(;;){let u=-1;D.forEach((d,i)=>{if(!done.has(i)&&(u<0||d<D[u]))u=i});if(u<0||D[u]>=1e9)break;done.add(u);E.forEach(e=>{if(e[0]==u&&D[u]+e[2]<D[e[1]])D[e[1]]=D[u]+e[2];if(e[1]==u&&D[u]+e[2]<D[e[0]])D[e[0]]=D[u]+e[2];})}return D[ix(b)];}
function colorize(E,seed,cols=COLS,anyP=0.2){const r=rng(seed);E.forEach(e=>{e[3]=r()<anyP?'any':cols[Math.floor(r()*cols.length)]});}
function geoPaths(features,proj,W,H,fills){const gp=d3.geoPath(proj);return features.map((f,i)=>{const d=gp(f);return d?[d.replace(/(\d+\.\d+)/g,m=>(+m).toFixed(0)),fills?fills[i]:0]:null}).filter(Boolean).filter(p=>p[0].length>10);}
function fillColors(features,nb){const fill=[];features.forEach((f,i)=>{const used=(nb[i]||[]).map(j=>fill[j]);let c=0;while(used.includes(c))c++;fill[i]=c%5;});return fill;}
function waterFrac(proj,land,a,b){const inv=proj.invert;let w=0;const N=9;for(let k=1;k<N;k++){const t=k/N;const p=inv([a.rx+(b.rx-a.rx)*t,a.ry+(b.ry-a.ry)*t]);if(!p||!d3.geoContains(land,p))w++;}return w/(N-1);}
const out={};
// ---------------- EUROPE
{
 const W=975,H=640;const topo=M('world-atlas/countries-50m.json');let t=ts.presimplify(topo);t=ts.simplify(t,0.004);
 const geoms=t.objects.countries.geometries;const nb=tc.neighbors(geoms);
 const proj=d3.geoConicConformal().rotate([-14,0]).parallels([38,62]);
 const box={type:'Feature',geometry:{type:'MultiPoint',coordinates:[[-10.5,35],[41,35],[-10.5,63],[41,63],[16,34.5],[16,64]]}};
 proj.fitExtent([[10,10],[W-10,H-10]],box);proj.clipExtent([[0,0],[W,H]]);
 const feats=geoms.map(g=>tc.feature(t,g));const fills=fillColors(feats,nb);
 const P=geoPaths(feats,proj,W,H,fills);
 const land=tc.merge(t,geoms);
 const RAW=`Lisbon|38.72|-9.14 Madrid|40.42|-3.70 Seville|37.39|-5.98 Barcelona|41.39|2.17 Valencia|39.47|-0.38 Bilbao|43.26|-2.93 Bordeaux|44.84|-0.58 Paris|48.86|2.35 Marseille|43.30|5.37 Lyon|45.76|4.84 Brest|48.39|-4.49 London|51.51|-0.13 Edinburgh|55.95|-3.19 Dublin|53.35|-6.26 Amsterdam|52.37|4.90 Brussels|50.85|4.35 Frankfurt|50.11|8.68 Hamburg|53.55|9.99 Berlin|52.52|13.40 Munich|48.14|11.58 Zurich|47.38|8.54 Milan|45.46|9.19 Venice|45.44|12.32 Rome|41.90|12.50 Naples|40.85|14.27 Palermo|38.12|13.36 Vienna|48.21|16.37 Prague|50.08|14.44 Copenhagen|55.68|12.57 Oslo|59.91|10.75 Stockholm|59.33|18.07 Helsinki|60.17|24.94 Riga|56.95|24.11 Warsaw|52.23|21.01 Gdansk|54.35|18.65 Budapest|47.50|19.04 Zagreb|45.81|15.98 Belgrade|44.79|20.45 Bucharest|44.43|26.10 Sofia|42.70|23.32 Athens|37.98|23.73 Istanbul|41.01|28.98 Kyiv|50.45|30.52 Minsk|53.90|27.56 Moscow|55.76|37.62 St Petersburg|59.93|30.34 Odesa|46.48|30.72 Ankara|39.93|32.86`;
 const C=RAW.split(' ').reduce((acc,tok)=>{acc.buf=(acc.buf?acc.buf+' ':'')+tok;if(/\|-?[\d.]+\|-?[\d.]+$/.test(acc.buf)){const [n,la,lo]=acc.buf.split('|');const [x,y]=proj([+lo,+la]);acc.list.push({n,x,y,rx:x,ry:y});acc.buf='';}return acc;},{list:[],buf:''}).list;
 relax(C,30);
 let E=gabriel(C,190).map(([i,j])=>{const L=Math.hypot(C[i].x-C[j].x,C[i].y-C[j].y);return [i,j,Math.max(1,Math.min(8,Math.round(L/26))),null,0,'train',0]});
 colorize(E,23);
 const TUN=['Zurich-Milan','Munich-Venice','Zurich-Munich','Lyon-Milan','Marseille-Milan','Vienna-Zagreb','Venice-Zagreb','Madrid-Bordeaux','Bilbao-Bordeaux','Barcelona-Marseille','Budapest-Bucharest','Sofia-Belgrade','Zurich-Lyon','Vienna-Munich','Kyiv-Budapest','Bucharest-Sofia','Madrid-Bilbao','Rome-Venice'];const FER=['Paris-London','London-Brussels','London-Dublin','London-Amsterdam','Brest-London','Edinburgh-Dublin','Copenhagen-Oslo','Stockholm-Helsinki','Naples-Palermo','Rome-Palermo','Athens-Istanbul'];
 E.forEach(e=>{const k=C[e[0]].n+'-'+C[e[1]].n,k2=C[e[1]].n+'-'+C[e[0]].n;if(TUN.includes(k)||TUN.includes(k2))e[5]='tunnel';
   const wf=waterFrac(proj,land,C[e[0]],C[e[1]]);const LANDOK=['Barcelona-Valencia','Bilbao-Bordeaux','Bordeaux-Brest','Venice-Zagreb','Bucharest-Istanbul','Sofia-Athens','Helsinki-St Petersburg','Riga-Gdansk','Berlin-Copenhagen'];if(e[5]!='tunnel'&&(FER.includes(k)||FER.includes(k2)||(wf>=0.45&&!LANDOK.includes(k)&&!LANDOK.includes(k2)))){e[5]='ferry';e[6]=e[2]>=4?2:1;}});
 const DBL=['Paris-Brussels','Paris-London','Berlin-Hamburg','Paris-Frankfurt','Vienna-Budapest','Milan-Rome','Madrid-Barcelona'];
 const r=rng(5);[...E].forEach(e=>{const k=C[e[0]].n+'-'+C[e[1]].n,k2=C[e[1]].n+'-'+C[e[0]].n;if(DBL.includes(k)||DBL.includes(k2)){E.push([e[0],e[1],e[2],COLS[Math.floor(r()*8)],1,e[5],e[6]]);}});
 const T=[['Lisbon','Moscow'],['Edinburgh','Athens'],['Brest','Istanbul'],['Paris','Vienna'],['London','Rome'],['Oslo','Naples'],['Madrid','Berlin'],['Dublin','Warsaw']].map(([a,b])=>[a,b,sp(C,E,a,b)]);
 out.europe={W,H,P,S:C.map(c=>['',c.n,c.x,c.y,c.rx,c.ry,0]),E,T,sea:'#b9d3e3'};
 console.error('europe',C.length,E.length,'tunnels',E.filter(e=>e[5]=='tunnel').length,'ferries',E.filter(e=>e[5]=='ferry').map(e=>C[e[0]].n+'-'+C[e[1]].n).join(','));
}
// ---------------- WORLD
{
 const W=975,H=520;const topo=M('world-atlas/countries-110m.json');
 const geoms=topo.objects.countries.geometries.filter(g=>g.properties.name!=='Antarctica');
 const proj=d3.geoEqualEarth().rotate([-10,0]);
 const land=tc.merge(topo,geoms);
 proj.fitExtent([[8,8],[W-8,H-8]],{type:'Sphere'});
 // crop: equal earth sphere aspect ~2.05; fits fine
 const feats=geoms.map(g=>tc.feature(topo,g));const nb=tc.neighbors(geoms);const fills=fillColors(feats,nb);
 const P=geoPaths(feats,proj,W,H,fills);
 const RAW=[['Vancouver',49.28,-123.12,1],['San Francisco',37.77,-122.42,1],['Los Angeles',34.05,-118.24,1],['Mexico City',19.43,-99.13,0],['Chicago',41.88,-87.63,0],['New York',40.71,-74.01,1],['Miami',25.76,-80.19,1],['Panama',8.98,-79.52,1],['Bogota',4.71,-74.07,0],['Lima',-12.05,-77.04,1],['Rio de Janeiro',-22.91,-43.17,1],['Buenos Aires',-34.60,-58.38,1],['Halifax',44.65,-63.57,1],['Anchorage',61.22,-149.90,1],['Honolulu',21.31,-157.86,1],['Reykjavik',64.15,-21.94,1],['London',51.51,-0.13,1],['Lisbon',38.72,-9.14,1],['Rome',41.90,12.50,0],['Moscow',55.76,37.62,0],['Istanbul',41.01,28.98,1],['Cairo',30.04,31.24,1],['Dakar',14.72,-17.47,1],['Lagos',6.52,3.38,1],['Kinshasa',-4.44,15.27,0],['Nairobi',-1.29,36.82,0],['Cape Town',-33.92,18.42,1],['Dubai',25.20,55.27,1],['Tehran',35.69,51.39,0],['Mumbai',19.08,72.88,1],['Delhi',28.61,77.21,0],['Novosibirsk',55.01,82.93,0],['Bangkok',13.76,100.50,1],['Singapore',1.35,103.82,1],['Jakarta',-6.21,106.85,1],['Hong Kong',22.32,114.17,1],['Beijing',39.90,116.41,0],['Shanghai',31.23,121.47,1],['Tokyo',35.68,139.69,1],['Vladivostok',43.12,131.89,1],['Manila',14.60,120.98,1],['Darwin',-12.46,130.84,1],['Perth',-31.95,115.86,1],['Sydney',-33.87,151.21,1],['Auckland',-36.85,174.76,1]];
 const C=RAW.map(([n,la,lo,port])=>{const [x,y]=proj([lo,la]);return {n,x,y,rx:x,ry:y,port}});
 relax(C,28);
 let E=gabriel(C,170).map(([i,j])=>[i,j,0,null,0,'train',0]);
 const ix=n=>C.findIndex(c=>c.n==n);
 [['Honolulu','San Francisco'],['Honolulu','Tokyo'],['Honolulu','Auckland'],['Anchorage','Vladivostok'],['Reykjavik','Halifax'],['Lisbon','New York'],['Sydney','Auckland'],['Cape Town','Buenos Aires'],['Dakar','Rio de Janeiro']].forEach(([a,b])=>{const i=ix(a),j=ix(b);if(!E.some(e=>(e[0]==i&&e[1]==j)||(e[0]==j&&e[1]==i)))E.push([Math.min(i,j),Math.max(i,j),0,null,0,'train',0]);});
 // drop edges crossing ocean if the wraparound pacific (dx > W/2)
 E=E.filter(e=>Math.abs(C[e[0]].x-C[e[1]].x)<W*0.6);
 E.forEach(e=>{const a=C[e[0]],b=C[e[1]];const L=Math.hypot(a.x-b.x,a.y-b.y);const wf=waterFrac(proj,land,a,b);
   if(wf>=0.35){e[5]='ship';e[2]=Math.max(1,Math.min(8,Math.round(L/22)));}else{e[2]=Math.max(1,Math.min(7,Math.round(L/26)));}
   if(e[5]=='ship'&&!(a.port&&b.port)){e[5]=wf>=0.6?'drop':'train';if(e[5]=='train')e[2]=Math.max(1,Math.min(7,Math.round(L/26)));}});E=E.filter(e=>e[5]!=='drop');
 const Cw=['coal','timber','grain','steel','citrus','cattle','mail','produce'];colorize(E,41,Cw,0.25);
 E.forEach(e=>{if(e[5]=='train'&&e[2]<=2&&e[3]!=='any'&&rng(e[0]*97+e[1])()<0.25)e[5]='pair';});
 const T=[['Vancouver','Sydney'],['London','Tokyo'],['New York','Cape Town'],['Lima','Mumbai'],['Cairo','Shanghai'],['Rio de Janeiro','Singapore'],['Moscow','Los Angeles'],['Dakar','Bangkok']].map(([a,b])=>[a,b,sp(C,E,a,b)]);
 out.world={W,H,P,S:C.map(c=>['',c.n,c.x,c.y,c.rx,c.ry,c.port]),E,T,sea:'#9fc4dc'};
 console.error('world',C.length,E.length,'ships',E.filter(e=>e[5]=='ship').length,'pairs',E.filter(e=>e[5]=='pair').length);
}
// ---------------- LITTLE USA
{
 const us=JSON.parse(fs.readFileSync('/tmp/geo/citydata.json'));const W=975,H=610;
 const proj=d3.geoAlbersUsa().scale(1300).translate([487.5,305]);
 const RAW=[['Seattle',47.61,-122.33],['Portland',45.52,-122.68],['San Francisco',37.77,-122.42],['Los Angeles',34.05,-118.24],['Las Vegas',36.17,-115.14],['Phoenix',33.45,-112.07],['Salt Lake City',40.76,-111.89],['Billings',45.78,-108.50],['Denver',39.74,-104.99],['El Paso',31.76,-106.49],['Dallas',32.78,-96.80],['Houston',29.76,-95.37],['Omaha',41.26,-95.93],['Minneapolis',44.98,-93.27],['Chicago',41.88,-87.63],['St. Louis',38.63,-90.20],['New Orleans',29.95,-90.07],['Nashville',36.16,-86.78],['Atlanta',33.75,-84.39],['Miami',25.76,-80.19],['Washington',38.91,-77.04],['New York',40.71,-74.01],['Boston',42.36,-71.06],['Detroit',42.33,-83.05]];
 const C=RAW.map(([n,la,lo])=>{const [x,y]=proj([lo,la]);return {n,x,y,rx:x,ry:y}});relax(C,48,200,0.05);
 const E=gabriel(C,230).map(([i,j])=>{const L=Math.hypot(C[i].x-C[j].x,C[i].y-C[j].y);return [i,j,Math.max(1,Math.min(4,Math.round(L/55))),null,0,'train',0]});
 colorize(E,77,['coal','grain','citrus','cattle','mail','produce'],0);
 const T=[['Seattle','Denver'],['Chicago','Atlanta'],['Dallas','Miami'],['Boston','Detroit'],['Los Angeles','Salt Lake City'],['New York','Nashville']].map(([a,b])=>[a,b,sp(C,E,a,b)]);
 const west=['Seattle','Portland','San Francisco','Los Angeles'],east=['Boston','New York','Washington','Miami'];
 out.little={W,H,P:us.P,S:C.map(c=>['',c.n,c.x,c.y,c.rx,c.ry,west.includes(c.n)?2:east.includes(c.n)?3:0]),E,T,sea:'#bcd6e4'};
 console.error('little',C.length,E.length);
}
// ---------------- HAUNTED HOLLOW (fictional)
{
 const W=975,H=610;
 const C=[['Bat Belfry',120,70,'f'],['Wailing Woods',70,190,'f'],['Owl Hollow',180,180,'f'],['Witch’s Cottage',95,320,'f'],['Spider Caves',230,290,0],['Pumpkin Patch',330,120,0],['Crooked Mill',420,230,0],['Gloom Manor',500,80,'m'],['Old Graveyard',330,370,'g'],['Town Square',480,330,'c'],['Black Cat Alley',590,250,0],['Creaky Inn',620,400,0],['Moonlit Lake',260,470,0],['Goblin Market',450,480,0],['Cobweb Bridge',650,140,0],['Raven Tower',760,70,0],['Skull Rock',780,230,0],['Mossy Bog',140,500,0],['Bone Bridge',570,540,0],['Lantern Lighthouse',880,160,'s'],['Phantom Pier',860,360,'s'],['Mist Harbor',780,520,'s']].map(([n,x,y,t])=>({n,x,y,rx:x,ry:y,t}));
 const E=gabriel(C,260).map(([i,j])=>{const L=Math.hypot(C[i].x-C[j].x,C[i].y-C[j].y);return [i,j,Math.max(1,Math.min(4,Math.round(L/60))),null,0,'train',0]});
 colorize(E,13,['coal','grain','citrus','cattle','mail','produce'],0);
 const T=[['Bat Belfry','Goblin Market'],['Owl Hollow','Creaky Inn'],['Pumpkin Patch','Skull Rock'],['Mossy Bog','Raven Tower'],['Spider Caves','Phantom Pier'],['Old Graveyard','Cobweb Bridge']].map(([a,b])=>[a,b,sp(C,E,a,b)]);
 out.haunted={W,H,P:[],S:C.map(c=>['',c.n,c.x,c.y,c.rx,c.ry,c.t||0]),E,T,sea:'#2a2342'};
 console.error('haunted',C.length,E.length);
}
for(const k in out)fs.writeFileSync(`/tmp/maps/${k}.json`,JSON.stringify(out[k]));
console.error(Object.keys(out).map(k=>k+':'+JSON.stringify(out[k]).length).join(' '));
