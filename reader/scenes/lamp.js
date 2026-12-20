// Frosted panes are modelled in the source photograph's coordinate space.
// One cached exposure for reflected light; snow and lamp glow move independently.
const W=1672,H=941;
const panes = [
  [911,381,983,429],[1002,381,1073,429],
  [911,436,983,482],[1003,436,1074,482],
  [911,490,983,536],[1003,490,1075,536]
];
const smooth = (a,b,t) => {const u=Math.max(0,Math.min(1,(t-a)/(b-a)));return u*u*(3-2*u);};
function haze(c,x,y,w,h,rgb,alpha) {
  c.save();
  c.translate(x,y);
  c.scale(w,h);
  const g=c.createRadialGradient(0,0,0,0,0,1);
  g.addColorStop(0,'rgba('+rgb+','+alpha+')');
  g.addColorStop(.44,'rgba('+rgb+','+alpha*.43+')');
  g.addColorStop(1,'rgba('+rgb+',0)');
  c.fillStyle=g;
  c.fillRect(-1,-1,2,2);
  c.restore();
}
function relight(photo) {
  const layer = document.createElement('canvas');
  layer.width=1050;layer.height=670;
  const c=layer.getContext('2d',{willReadFrequently:true});
  c.drawImage(photo,-455,-271);
  const frame=c.getImageData(0,0,layer.width,layer.height),data=frame.data;
  // Each pane also casts a soft, oblique projection onto the snow under the porch.
  const falloff = document.createElement('canvas');
  falloff.width=layer.width>>1;falloff.height=layer.height>>1;
  const g=falloff.getContext('2d');
  g.save();
  g.scale(.5,.5);g.translate(-455,-271);
  g.fillStyle='white';
  g.filter='blur(9px)';
  for (let i=0;i<panes.length;i++){
    const col=i%2, row=i>>1;
    const y=738+row*52, l=847+col*149-row*40;
    g.beginPath();
    g.moveTo(l,y);g.lineTo(l+125+row*12,y+1);
    g.lineTo(l+104+row*12,y+43);g.lineTo(l-33,y+43);g.fill();
  }
  g.restore();
  const mask=g.getImageData(0,0,falloff.width,falloff.height).data;
  for (let j=0; j<layer.height; j++){
    const y=j+271,dy=(y-465)/180;
    for (let i=0; i<layer.width; i++){
      const k=4*(j*layer.width+i),x=i+455;
      const lum=(data[k]*.3+data[k+1]*.6+data[k+2]*.1)/52;
      const wall=1/(1+((x-985)/152)**2+dy*dy)**1.5;
      const hit=mask[4*((i>>1)+(j>>1)*falloff.width)+3]/255;
      const floor=Math.exp(-(((x-928)/268)**2+((y-802)/88)**2));
      const dark=smooth(2,30,lum*52);
      const inside=x>891&&x<1096&&y>356&&y<555;
      let energy=(wall*(inside?.28:1.05)+floor*.10+hit*.32*floor**.48)*dark*(.34+.66*lum);
      energy*=smooth(271,300,y)*(1-smooth(900,941,y))*smooth(455,535,x)*(1-smooth(1410,1504,x));
      data[k]   += 205 * energy;
      data[k+1] += 92 * energy;
      data[k+2] += 16 * energy;
      if (inside){
        for (const [l,t,r,b] of panes){
          const edge=Math.min(x-l,y-t,r-x,b-y);
          if(edge < -1) continue;
          const hot=Math.exp(-(((x-1035)/62)**2+((y-443)/55)**2));
          const a=smooth(-1,2,edge), s=.59+.23*lum+.08*smooth(0,11,edge);
          data[k]=data[k]*(1-a)+(258+40*hot)*s*a;
          data[k+1]=data[k+1]*(1-a)+(125+112*hot)*s*a;
          data[k+2]=data[k+2]*(1-a)+(31+123*hot)*s*a;
        }
      }
    }
  }
  c.putImageData(frame,0,0);
  c.translate(-455,-271);
  c.globalCompositeOperation='screen';
  c.fillStyle='#ffc3626b';
  for(const [l,t,r,b] of panes){
    c.fillRect(l-1,b,r-l+1,1.7);
    c.fillRect(l-1,t,1,b-t);
  }
  haze(c,1036,440,61,59,'255,197,91',.41);
  haze(c,1008,443,195,157,'255,133,36',.21);
  return layer;
}
// An indirect shadow on the window paper, softer than the sash.
function indoorShadow(c, layer, t, strength) {
  const b=layer.getContext('2d');
  b.clearRect(0,0,layer.width,layer.height);
  b.fillStyle='#4a180a';
  const bend = Math.sin(t*.97) * 2.2 + Math.cos(t*.47)*2;
  const reach = 3.8 * Math.sin(t*1.34) + Math.sin(t*3.3);
  b.save();
  b.translate(119,113+bend);
  b.beginPath();
  b.moveTo(73,54); b.lineTo(65,21);
  b.bezierCurveTo(45,21,32,19,24,11);
  b.bezierCurveTo(15,3,12,1,4,2);
  b.bezierCurveTo(0,1,-8,-3,-14,-1);
  b.bezierCurveTo(-17,3,-9,4,-7,6);
  b.bezierCurveTo(-12,6,-17,3,-21,6);
  b.bezierCurveTo(-16,11,-7,17,0,19);
  b.bezierCurveTo(11,22,19,22,24,25);
  b.lineTo(64,66); b.closePath(); b.fill();
  b.beginPath(); b.ellipse(1,-5,12,11,.43,0,Math.PI*2); b.fill();
  b.translate(0,reach);
  b.rotate(.02*reach);
  b.beginPath();
  b.moveTo(79,-15);
  b.bezierCurveTo(49,-17,43,-18,28,-24);
  b.bezierCurveTo(14,-30,5,-29,-7,-24);
  b.lineTo(-15,-16);
  b.bezierCurveTo(-17,-12,-11,-11,-9,-14);
  b.lineTo(-3,-18); b.lineTo(6,-18);
  b.bezierCurveTo(1,-13,0,-12,1,-10);
  b.bezierCurveTo(4,-7,10,-14,14,-14);
  b.bezierCurveTo(20,-12,22,-10,32,-10);
  b.lineTo(72,11); b.closePath(); b.fill();
  b.restore();
  c.save();
  c.beginPath();
  for (const [l,u,r,d] of panes) c.rect(l,u,r-l,d-u);
  c.clip();
  c.globalAlpha = strength * .34;
  c.filter='blur(' + Math.max(1.2,3*c.getTransform().a) + 'px)';
  c.drawImage(layer,903,373);
  c.restore();
}

export function create(){
  let warm, shadow;
  const snow=[];
  let seed=94;
  function rand(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}
  for(let i=0;i<224;i++){
    const z=rand()**2;
    snow.push({x:rand(),y:rand(),z,drift:rand()*6.28,speed:.019+z*.083+rand()*.015});
  }
  function draw({ctx:c,images,rect:r,t,w,h,progress:p,quality}){
    const day=smooth(.52,1,p);
    const light=smooth(.03,.45,p)*(1-smooth(.64,.98,p));
    if(!warm && light>0){
      warm=relight(images.lamp);
      shadow=document.createElement('canvas');
      shadow.width=182;shadow.height=176;
    }
    c.save();
    c.translate(r.x,r.y);
    c.scale(r.w/W,r.h/H);
    if(light>0){
      c.globalAlpha=light;
      c.drawImage(warm,455,271);
      indoorShadow(c,shadow,t,light);
      c.globalCompositeOperation='screen';
      haze(c,1023,446,180,160,'255,167,59',.16+.022*Math.sin(t*2.7)+.018*Math.sin(4.3*t+.9));
      c.globalCompositeOperation='source-over';
    }
    if(day>0 && images.dawn){
      c.globalAlpha=day;
      c.drawImage(images.dawn,0,0,W,H);
      c.globalAlpha=1;
      haze(c,1650,145,760,540,'255,197,112',Math.sin(day*Math.PI)*.16);
    }
    if(day<.9){
      c.globalAlpha=1-day;
      for (const [x,y] of [[198,506],[279,481],[394,509]]) haze(c,x,y,9,8,'255,188,102',.36+.12*Math.sin(t+x));
    }
    c.restore();
    if (day>.96) return;
    const n=quality==='high'?snow.length:95;
    for (let i=0;i<n;i++){
      const s=snow[i], z=s.z;
      const y=(s.y+t*s.speed)%1;
      const drift=(.017+z*.036)*t + .024*Math.sin(t*.74+s.drift+y*5) + .02*Math.sin(t*.42+s.drift);
      const x=((s.x+drift)%1*1.12-.06)*w;
      const fade=(1-day)*smooth(0,.13,y)*(1-smooth(.94,1,y));
      const glow=smooth(235,30,Math.hypot((x-r.x)*W/r.w-1000,(y*h-r.y)*H/r.h-466))*light;
      c.fillStyle=glow>.1?'#ffda93':'#d4e4ee';
      c.globalAlpha=fade*(.21+.3*z+.14*glow)*(.77+.23*Math.sin(s.drift+t*2));
      const size=(.42+z*1.28)*Math.min(1.45,h/800);
      c.beginPath();c.ellipse(x,y*h,size,size*1.42,-.39+.26*Math.cos(t+s.drift),0,Math.PI*2);c.fill();
    }
    c.globalAlpha=1;
  }
  return{draw,dispose(){if(warm) warm.width=warm.height=0;if(shadow) shadow.width=shadow.height=0;warm=shadow=null;snow.length=0;}};
}
