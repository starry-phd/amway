/** 水墨舞台的著色器（WebGL2）：宣紙、一層一層的山、會暈開的墨。 */
const HEAD = '#version 300 es\nprecision highp float; precision highp sampler2D;\n';
export const QUAD = `${HEAD}in vec2 q; out vec2 uv; void main(){ uv=q*.5+.5; gl_Position=vec4(q,0,1); }`;

/** 可以無縫接起來的雜訊，開始時算一次存成貼圖。r、g 雲氣，b 紙的顆粒，a 紙的纖維。 */
export const GRAIN = `${HEAD}
in vec2 uv; out vec4 o;
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float pn(vec2 p, vec2 per){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); 
  #define H(a) hash(mod(i+a,per)+per.x*3.1)
  return mix(mix(H(vec2(0)),H(vec2(1,0)),f.x),mix(H(vec2(0,1)),H(vec2(1,1)),f.x),f.y); }
float fbm(vec2 p, float per, float z){ float v=0.,a=.5; for(int i=0;i<6;i++){ v+=a*pn(p*per+z,vec2(per)); per*=2.; a*=.52; } return v; }
void main(){
  float fiber=0.; for(int i=0;i<3;i++){ float k=float(i); vec2 p=uv+vec2(pn(uv*8.+k*7.,vec2(8.)),pn(uv*8.+k*13.,vec2(8.)))*.05; vec2 s=i==1?vec2(12.,96.):i==0?vec2(80.,10.):vec2(64.,20.); fiber=max(fiber,smoothstep(.93,1.,pn(p*s+k*5.,s))); }
  o=vec4(fbm(uv,4.,0.),fbm(uv,3.,19.),pn(uv*128.,vec2(128.))*.55+pn(uv*256.,vec2(256.))*.45,fiber);
}`;

/** 把墨或水流加進去：從上一個位置畫到這個位置，邊緣用雜訊弄得不規則。 */
export const SPLAT = `${HEAD}
in vec2 uv; out vec4 o; uniform sampler2D tex, grain; uniform vec2 from, to; uniform vec3 value; uniform float size, aspect, ragged;
void main(){ vec2 k=vec2(aspect,1.), p=uv*k, a=from*k, b=to*k, d=b-a; float t=clamp(dot(p-a,d)/max(dot(d,d),1e-7),0.,1.);
  float far=length(p-a-d*t); far*=1.+ragged*(texture(grain,uv*vec2(aspect,1.)*2.3+from).r-.5)*2.4;
  o=texture(tex,uv)+vec4(value*exp(-far*far/size),0.); }`;

/** 跟著水流走。kick：墨自己會捲出來的細絲。 */
export const ADVECT = `${HEAD}
in vec2 uv; out vec4 o; uniform sampler2D tex, flow, grain; uniform float step, keep, less, aspect, kick, time;
void main(){ vec2 v=texture(flow,uv).xy; vec2 at=uv-step*v/vec2(aspect,1.); vec4 c=texture(tex,at);
  if(kick>0.){ vec2 g=uv*vec2(aspect,1.)*1.7+time*.013, e=vec2(.012,0.); float n=texture(grain,g+e.yx).r-texture(grain,g-e.yx).r, m=texture(grain,g+e.xy).r-texture(grain,g-e.xy).r; c.xy+=vec2(n,-m)*kick*step*min(1.,length(c.xy)*6.); }
  o=sign(c)*max(abs(c)*keep-less,0.); }`;
export const DIVERGE = `${HEAD}
in vec2 uv; out vec4 o; uniform sampler2D flow; uniform vec2 dot0;
void main(){ float l=texture(flow,uv-vec2(dot0.x,0)).x, r=texture(flow,uv+vec2(dot0.x,0)).x, b=texture(flow,uv-vec2(0,dot0.y)).y, t=texture(flow,uv+vec2(0,dot0.y)).y; o=vec4(.5*(r-l+t-b)); }`;
export const PRESS = `${HEAD}
in vec2 uv; out vec4 o; uniform sampler2D tex, spread; uniform vec2 dot0;
void main(){ float l=texture(tex,uv-vec2(dot0.x,0)).x, r=texture(tex,uv+vec2(dot0.x,0)).x, b=texture(tex,uv-vec2(0,dot0.y)).x, t=texture(tex,uv+vec2(0,dot0.y)).x; o=vec4((l+r+b+t-texture(spread,uv).x)*.25); }`;
export const EVEN = `${HEAD}
in vec2 uv; out vec4 o; uniform sampler2D tex, flow; uniform vec2 dot0;
void main(){ float l=texture(tex,uv-vec2(dot0.x,0)).x, r=texture(tex,uv+vec2(dot0.x,0)).x, b=texture(tex,uv-vec2(0,dot0.y)).x, t=texture(tex,uv+vec2(0,dot0.y)).x; o=vec4(texture(flow,uv).xy-.5*vec2(r-l,t-b),0,1); }`;

export const RIDGES = 5;
/** 最後合成：紙 → 日月 → 由遠到近的山（每一層下緣都化進雲裡）→ 水紋 → 花木 → 手指暈開的墨。 */
export const SCENE = `${HEAD}
in vec2 uv; out vec4 o;
uniform sampler2D grain, peaks, plant, ink;
uniform float aspect, time, grow, night, water, wet, gust, scroll, sunny, sway; uniform vec2 look, root; uniform vec3 sun, seal, scale0;
uniform vec4 ridge[${RIDGES}]; uniform vec4 tone[${RIDGES}];
void main(){
  vec2 p=vec2(uv.x*aspect,uv.y); vec4 g=texture(grain,p*1.7), big=texture(grain,p*.31+3.), air=texture(grain,vec2(p.x*.22-time*.0045,p.y*.5+time*.0016)+scroll*vec2(.03,.02));
  float tooth=g.b-.5, cloud=air.r*.62+air.g*.5;
  // 宣紙：舊舊的暖色、纖維、一點灑金
  vec3 day=vec3(.962,.932,.868)*(1.+.016*tooth)+vec3(.02,.016,.008)*(big.g-.5)*2.; day=mix(day,vec3(.885,.835,.735),g.a*.22); day*=1.-.085*pow(length((uv-.5)*vec2(1.05,1.15)),2.4)*2.;
  vec3 dusk=mix(vec3(.052,.066,.092),vec3(.085,.105,.142),uv.y+.35*(big.g-.5))*(1.+.09*tooth); dusk+=vec3(.012,.015,.02)*g.a;
  vec3 paper=mix(day,dusk,night);
  float fleck=smoothstep(.985,1.,texture(grain,p*.93+.37).a)*smoothstep(.62,.7,big.r); 
  vec3 T=vec3(1.); float glow=0., line0=0.;
  // 日（夜裡是月）
  if(sunny>0.){ vec2 s=p-vec2(sun.x*aspect,sun.y+scroll*.05)-look*.012; float far=length(s)/sun.z+(big.r-.5)*.05+tooth*.012, on=smoothstep(0.,.35,grow)*sunny;
    float disc=smoothstep(1.,.965,far); float wash=disc*(.7+.3*smoothstep(.2,1.,far))*(.84+.5*(g.r-.42)); T*=mix(vec3(1.),mix(vec3(.85,.21,.13),seal,.35),wash*on*(1.-night)*.94);
    float sea=smoothstep(.40,.62,texture(grain,s*2.1/max(sun.z,.01)*.03+.21).r); glow=on*night*(disc*(.94-.26*sea+.12*tooth)+.30*exp(-max(0.,far-1.)*1.5)*(1.-disc)); }
  for(int i=0;i<${RIDGES};i++){ vec4 r=ridge[i], k=tone[i]; if(k.x<=0.) continue;
    float x=(p.x+look.x*.05*r.w+scroll*.42*r.w)/2.3+r.z, row=(float(i)+.5)/${RIDGES}.;
    float h=r.x+r.y*texture(peaks,vec2(x,row)).r+look.y*-.012*r.w+scroll*.05*r.w+(g.r-.45)*.006;
    float d=h-uv.y, in0=smoothstep(-.0012,.0016,d); if(in0<=0.) continue;
    vec4 crag=texture(grain,vec2(x*4.+d*1.1,d*3.2+float(i)*.37)); vec4 fine=texture(grain,vec2(x*13.-d*2.,d*7.));
    float fade=exp(-d*k.y), body=fade*(.52+.95*crag.r*crag.r*1.6)+smoothstep(.5,.72,crag.r*.6+fine.r*.5)*exp(-d*k.y*.62)*.42+exp(-d*170.)*.34;
    body*=mix(.2,1.12,smoothstep(.30,.66,cloud+(uv.y-r.x)*.9)); body*=.93+.55*tooth;
    float born=.1*float(i)+(mod(float(i),2.)<.5?uv.x:1.-uv.x)*.46+(big.r-.5)*.5+.02, on=smoothstep(born,born+.16,grow*1.5);
    T=mix(T,vec3(1.),in0*mix(.94,1.,on)*smoothstep(0.,.25,grow)); glow*=1.-in0*.97; line0*=1.-in0;
    T*=mix(vec3(1.),mix(vec3(.10,.095,.09),vec3(.33,.45,.49),k.z),clamp(body*k.x*on*in0,0.,1.)); line0+=in0*on*exp(-d*330.)*(.35+k.x*.75)*(.5+crag.r); }
  if(water>0.){ float y=water-uv.y; if(y>0.){ float s=texture(grain,vec2(p.x*.42+sin(uv.y*50.+time*.3)*.006+time*.004+scroll*.12,uv.y*5.5-time*.006)).r, line=smoothstep(.585,.66,s)*smoothstep(0.,.03,y)*exp(-y*3.2);
    T*=1.-line*.34*smoothstep(.5,1.,grow); glow+=line*.0; } }
  // 花木：離根愈遠搖得愈多，風是滑動頁面吹起來的
  float away=dot(uv-.5,-root)+.5; vec2 lean=vec2(sin(time*.9+uv.y*4.+uv.x*3.)+.6*sin(time*2.3+uv.y*9.),.5*cos(time*1.1+uv.x*5.))*.0022*sway*(1.+gust*5.)*away*away*2.+vec2(gust*.01*away*sway,0.);
  vec4 leaf=texture(plant,vec2(uv.x,1.-uv.y)+lean*vec2(1./aspect,1.)-look*vec2(-.006,.006)); float ripe=smoothstep(0.,.18,grow*1.55-(away*1.1+(big.r-.5)*.4+.12)); leaf*=ripe*(.94+.3*tooth);
  vec3 dye=leaf.rgb/max(leaf.a,.002); float vivid=smoothstep(.06,.25,max(dye.r,max(dye.g,dye.b))-min(dye.r,min(dye.g,dye.b)));
  T*=mix(vec3(1.),dye,leaf.a*(1.-night));
  // 手指的墨：邊緣積墨會深一點
  vec2 m=vec2(0.); if(wet>0.){ m=texture(ink,uv).xy; m*=1.+.5*tooth; float bite=.75+.7*big.r+.9*(g.r-.42); m=m*bite+vec2(smoothstep(.015,.05,m.x)*(1.-smoothstep(.05,.16,m.x)),smoothstep(.015,.05,m.y)*(1.-smoothstep(.05,.16,m.y)))*.045*bite; m=clamp(m,0.,1.5); }
  T*=exp(-m.x*2.3*vec3(.93,.95,.96)*(1.-night))*exp(-m.y*2.6*(1.-seal*.94)*(1.-night));
  vec3 lit=paper*T;
  // 夜：墨變成泥金與銀，畫在磁青紙上
  float dark=1.-dot(T,vec3(.3,.4,.3)); vec3 gold=mix(vec3(.63,.69,.74),vec3(.88,.75,.49),smoothstep(.25,.95,uv.y*.6+big.g*.6));
  vec3 moon=paper+gold*dark*.62+vec3(1.,.80,.42)*line0*.62; moon=mix(moon,vec3(.97,.93,.80),clamp(glow,0.,1.)*.94);
  moon=mix(moon,mix(vec3(.80,.76,.64),dye*1.45+.1,vivid),leaf.a*.62*night); moon+=(1.-exp(-m.x*1.5))*vec3(.80,.70,.47)*.8+(1.-exp(-m.y*1.7))*(seal*.85+.14);
  vec3 c=mix(lit,moon,night); c=mix(c,mix(vec3(.80,.64,.33),vec3(.9,.78,.5),night),fleck*.5);
  o=vec4(c+(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/255.,1.);
}`;
