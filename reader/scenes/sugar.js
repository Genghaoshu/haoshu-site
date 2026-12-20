// A folded piece of red cellophane. Both scales refer to the same crease pattern.
const clamp = x => Math.max(0, Math.min(1, x));
function polygon(c, corners, fill, edge) {
  c.beginPath();
  for (let i = 0; i < corners.length; i += 2) c.lineTo(corners[i],corners[i+1]);
  c.closePath();
  if (fill) { c.fillStyle = fill; c.fill(); }
  if (edge) { c.strokeStyle = edge; c.stroke(); }
}
const rim = [-51,-30,-42,-33,-30,-31,-24,-34,-13,-28,8,-34,24,-31,45,-33,51,-29,48,-8,51,4,48,28,26,31,17,29,-2,32,-16,28,-24,31,-44,28,-50,24,-48,7,-51,-8];

// At eye level each fold changes transmission. The creases catch a warm reflection.
function unfold(c, t, w, h, gx, gy, tilt, lift) {
  const r = lift * lift * (3 - 2 * lift);
  const scale = Math.max(w*.0117,h*.018) * r + .47 * (1-r);
  const x = gx + (w * (.53 + tilt*.09) - gx) * r;
  const y = gy + (h * (.50 + Math.cos(t*.83)*.018) - gy) * r;
  c.save();
  c.translate(x, y);
  c.rotate(-.26+r*(.14+.05*tilt+.018*Math.sin(t*1.24)));
  c.scale(scale,scale*(.47+.53*r));
  c.globalAlpha = clamp(lift*5);
  c.globalCompositeOperation = 'multiply';
  c.lineWidth = 1;
  const gloss = c.createLinearGradient(-43,-25,39,21);
  ['#d24634','#ff7550','#db3621','#f43a1d','#f45126','#c12219','#ed472b'].forEach((color,i)=>gloss.addColorStop(i/6,color));
  polygon(c,rim,gloss,'#be3918');
  c.clip();
  c.globalCompositeOperation='screen';
  c.globalAlpha=clamp(lift*3)*.18;
  const amber = c.createRadialGradient(18,-14,1,18,-14,57);
  amber.addColorStop(0,'#ff9433');
  amber.addColorStop(1,'#861508');
  c.fillStyle=amber; c.fillRect(-52,-35,104,71);

  const folds = [[-50,-27,-22,-16,-12,34],[-24,-35,-21,-15,9,-8],[7,-34,9,-8,-1,12],[-52,18,-22,-16,-29,32],[31,-33,9,-8,37,15],[50,-12,36,15,18,31],[-1,12,36,15,-30,31],[-9,34,-2,12,-22,-16]];
  for (let i=0;i<folds.length;i++) {
    const [x1,y1,x2,y2,x3,y3]=folds[i];
    const g=c.createLinearGradient(x1,y1,x2,y2);
    g.addColorStop(0,'#ff976a');
    g.addColorStop(.9,'#b2400c00');
    g.addColorStop(1,'#e1742d77');
    c.globalAlpha = r*(.09+.04*Math.sin(.78*t+i*4.6));
    c.lineWidth = .15;
    polygon(c,[x1,y1,x2,y2,x3,y3],g,'#ffae5f99');
    c.globalAlpha *= .55;
    c.lineWidth=.58;
    c.stroke();
  }
  c.restore();
}

function scrap(c, x, y, s, t) {
  const a = Math.sin(t*2.3+.3) * .025 + Math.sin(t*4.4)*.012;
  c.save();
  c.translate(x,y);
  c.rotate(-.29);
  c.scale(s,s);
  const shadow=c.createRadialGradient(-4,4,0,-3,3,36);
  shadow.addColorStop(0,'#1e0d03c9');
  shadow.addColorStop(1,'#170b0200');
  c.save(); c.scale(1,.42);
  c.fillStyle=shadow; c.fillRect(-42,-38,83,85); c.restore();
  c.rotate(a);
  c.lineWidth=.48;
  for(const sign of [-1,1]){
    c.save();
    c.scale(sign,sign);
    c.rotate(a*sign*3);
    polygon(c,[10,2,20,-8,23,-6,25,-8,26,-3,29,0,27,4,30,6,22,8,14,4],'#aa3214','#f8a550');
    polygon(c,[11,2,24,-6,21,-1],'#ffc165');
    polygon(c,[12,1,20,0,26,4],'#ff6220');
    polygon(c,[10,1,27,6,17,5],'#5b1108');
    polygon(c,[11,3,27,6,28,7],'#f5d784');
    c.restore();
  }
  const g = c.createLinearGradient(0,-9,1,9);
  ['#f5b05a','#ca3d15','#ff6725','#d4250a','#701708','#8b1f0d'].forEach((v,i)=>g.addColorStop(i/5,v));
  polygon(c,[-15,-3,-12,-7,0,-8,9,-7,14,-1,13,5,6,8,-7,7,-14,3],g,'#ff8540');
  polygon(c,[-13,-4,-8,-6,-9,5,-12,4],'#702111');
  polygon(c,[7,-6,9,-5,11,5,8,6],'#64200e');
  polygon(c,[-8,-6,-6,-7,-7,6,-9,5],'#ffd782');
  polygon(c,[5,-7,7,-6,9,6,7,7],'#ffd782');
  polygon(c,[-5,-5,4,-5,-2,-4],'#fff6cc');
  polygon(c,[0,-3,1,-1,4,-1,2,1,3,4,0,2,-3,3,-2,1,-4,-1,-1,-1],'#ffde91');
  c.restore();
}
export function create() {
  let held = false, lift = 0, tilt = 0;
  return {
    event(type,data) {
      if (type !== 'foil') return;
      held = !!data?.held;
      if (Number.isFinite(data?.tilt)) tilt = Math.max(-1,Math.min(1,data.tilt));
    },
    draw({ctx,rect,w,h,progress,dt,t,still}) {
      const alpha=1-clamp(progress*6);
      if (!alpha) { lift = 0; return; }
      const gx=rect.x+rect.w*.60, gy=rect.y+rect.h*.758;
      lift=still ? +held : clamp(lift+dt*(held?2.8:-4.3));
      ctx.save();
      ctx.globalAlpha=alpha;
      if (lift < .13) scrap(ctx,gx,gy,Math.max(.73,rect.w/1470),t);
      if (lift > 0) unfold(ctx,t,w,h,gx,gy,tilt,lift);
      ctx.restore();
    }
  };
}
