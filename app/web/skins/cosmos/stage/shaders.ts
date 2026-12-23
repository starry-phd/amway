/** 銀河舞台的著色器（WebGL2）。顏色都由目前的主題色推出來，24 種主題、深淺色都能用。 */

const NOISE = `
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float v=0.,a=.5; mat2 m=mat2(1.6,1.2,-1.2,1.6); for(int i=0;i<5;i++){ v+=a*noise(p); p=m*p+17.; a*=.5; } return v; }
`;
const HEAD = '#version 300 es\nprecision highp float;\n';

export const QUAD = `${HEAD}in vec2 q; out vec2 uv; void main(){ uv=q*.5+.5; gl_Position=vec4(q,0,1); }`;

/** 星雲。畫在很小的畫布上再放大：本來就是模糊的東西，省下九成的計算。 */
export const SKY = `${HEAD}${NOISE}
in vec2 uv; out vec4 o;
uniform float time, day, seed, aspect; uniform vec2 look; uniform vec3 a, b, c;
void main(){
  vec2 p=(uv-.5)*vec2(aspect,1.)*2.; vec2 w=p*.85+look*.25+seed*5.7;
  float q=fbm(w+time*.012), r=fbm(w*1.6+q*2.1-time*.009), s=fbm(w*.8+r*1.8);
  float river=exp(-pow(p.y*.75+p.x*.62+(q-.5)*1.5,2.)*1.7);
  float cloud=smoothstep(.3,.85,s), vein=pow(smoothstep(.42,.8,r),2.);
  vec3 deep=mix(a,vec3(.26,.16,1.),.55), cool=mix(b,vec3(.05,.35,1.),.45);
  vec3 night=mix(vec3(.008,.012,.045),deep*.05+vec3(.012,.016,.055),uv.y);
  night+=deep*cloud*(.06+.36*river)*.52; night+=cool*vein*(.03+.3*river); night+=mix(a,c,.35)*pow(cloud*river,2.5)*.5; night+=c*pow(cloud*r*river,3.)*2.2;
  night*=1.-.3*dot(p*vec2(.6,.5),p*vec2(.6,.5));
  vec3 dawn=mix(mix(vec3(1.,.965,.955),b,.13),mix(vec3(.93,.955,1.),a,.26),smoothstep(-.1,1.1,uv.y+(q-.5)*.5));
  dawn=mix(dawn,vec3(1.),cloud*.62); dawn=mix(dawn,mix(vec3(1.),c,.35),river*vein*.55);
  o=vec4(mix(night,dawn,day),1.);
}`;

export const PASTE = `${HEAD}
in vec2 uv; out vec4 o; uniform sampler2D sky; uniform float rush, day;
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
void main(){
  vec2 d=uv-.5; vec3 col=vec3(0.); float n=hash(gl_FragCoord.xy);
  for(int i=0;i<4;i++){ float k=1.-rush*.55*(float(i)+n)/4.; col+=texture(sky,.5+d*k).rgb; } col*=.25;
  col+=rush*mix(.55,.12,day)*exp(-dot(d,d)*9.)*col*3.;
  o=vec4(col+(n-.5)/200.,1.);
}`;

/** 星星：每顆是一張小紙片，曲速時沿著飛行方向拉成光束。 */
export const STAR_V = `${HEAD}
in vec2 q; in vec4 star; in vec2 trait; out vec2 v; out float glow; out float hue;
uniform float travel, rush, aspect, time, dot0, day; uniform vec2 cam;
void main(){
  float z=fract(star.z-travel), d=mix(.2,5.,z);
  vec2 P=star.xy*vec2(max(aspect,.8),1.)*3.4-cam*.7;
  vec2 A=P/d, B=P/(d+rush*(.5+d*.45));
  float near=1./d, size=max(dot0*1.3,star.w*(.0016+.0028*near))*(1.+rush*.4);
  vec2 way=A-B; float len=length(way); way=len>1e-5?way/len:vec2(1,0);
  vec2 pos=mix(B,A,q.x*.5+.5)+way*q.x*size+vec2(-way.y,way.x)*q.y*size;
  v=q; hue=trait.y; glow=smoothstep(1.,.8,z)*smoothstep(0.,.05,z)*(.55+.45*sin(time*(1.+trait.x*2.5)+trait.x*40.))*mix(1.,.75,day);
  gl_Position=vec4(pos/vec2(aspect,1.),0,1);
}`;
export const STAR_F = `${HEAD}
in vec2 v; in float glow; in float hue; out vec4 o; uniform vec3 a, c; uniform float day, rush;
void main(){
  float r=dot(v*vec2(mix(1.,.8,rush),1.),v), k=exp(-r*3.2)*smoothstep(1.,.6,max(abs(v.x),abs(v.y)));
  vec3 tint=hue<.6?vec3(1.):hue<.8?mix(vec3(1.),c,.55):mix(vec3(1.),a,.6);
  vec3 col=mix(tint,mix(vec3(1.),a,.35+hue*.5),day);
  o=vec4(col,1.)*k*glow*mix(1.25,.8,day);
}`;

/** 星球、銀河、冰月。每個區域有自己的天體。 */
export const BODY_V = `${HEAD}in vec2 q; out vec2 v; uniform vec3 place; uniform float aspect; void main(){ v=q*2.4; gl_Position=vec4((place.xy+v*place.z)/vec2(aspect,1.),0,1); }`;
export const BODY_F = `${HEAD}${NOISE}
in vec2 v; out vec4 o; uniform float time, kind, day, show; uniform vec3 a, b, c;
vec3 turn(vec3 p,float s){ float cs=cos(s),sn=sin(s); return vec3(p.x*cs+p.z*sn,p.y,p.z*cs-p.x*sn); }
vec3 lean(vec3 p){ float cs=cos(.42),sn=sin(.42); return vec3(p.x*cs-p.y*sn,p.x*sn+p.y*cs,p.z); }
void main(){
  float r=length(v); vec3 L=normalize(vec3(-.62,.55,.55)); vec3 col=vec3(0.); float al=0.;
  if(kind>1.5&&kind<2.5){ // 螺旋銀河
    vec2 p=lean(vec3(v,0.)).xy; p.y*=2.3; float d=length(p), ang=atan(p.y,p.x);
    float arm=pow(.5+.5*cos(2.*ang-log(d+.05)*4.6+time*.12),2.2);
    float dust=fbm(p*3.+vec2(cos(time*.02),sin(time*.02)));
    float disc=exp(-d*1.5)*smoothstep(2.3,1.2,d);
    col=mix(b,a,smoothstep(.1,1.3,d))*arm*dust*disc*3.4+mix(vec3(1.,.93,.8),c,.3)*exp(-d*5.5)*1.5+c*pow(noise(p*26.),16.)*arm*disc*22.;
    al=clamp(max(col.r,max(col.g,col.b)),0.,1.); o=vec4(col*mix(1.,.55,day),al*mix(.35,.6,day))*show; return;
  }
  float edge=fwidth(r)*1.5;
  if(r<1.+edge){
    vec3 n=vec3(v/max(1.,r),sqrt(max(0.,1.-r*r))), p=turn(lean(n),time*.05); vec3 skin;
    if(kind<.5){ float w=fbm(p.xy*2.2+p.z*1.7); float s=.5+.5*sin(p.y*11.+w*5.5); skin=mix(mix(a,vec3(.03,.03,.08),.25),mix(b,vec3(1.),.35),s*.8); skin=mix(skin,c,smoothstep(.62,.8,w)*.55); }
    else if(kind<1.5){ float w=fbm(vec2(p.y*5.+fbm(p.xz*2.)*1.3,p.x*.8+p.z*.6)); skin=mix(vec3(.42,.2,.05),vec3(1.,.82,.42),w); skin=mix(skin,a,.18); }
    else { float w=fbm(p.xy*3.+p.z*2.3), k=fbm(p.yz*6.+p.x*3.); skin=mix(mix(a,vec3(.75,.88,1.),.62),vec3(1.),smoothstep(.4,.7,w)); skin*=.72+.4*k; }
    float light=smoothstep(-.18,.95,dot(n,L)), rim=pow(1.-n.z,2.6), gloss=pow(max(0.,dot(reflect(-L,n),vec3(0,0,1))),24.);
    col=skin*(light*1.15+mix(.03,.45,day))+mix(b,vec3(1.),.35)*rim*(.35+light)*.9+gloss*.22; al=1.-smoothstep(1.-edge,1.+edge,r);
  }
  float halo=exp(-max(0.,r-1.)*6.5)*smoothstep(2.2,1.,r)*(1.-al); vec3 air=mix(b,vec3(1.),.25)*halo*(.35+.5*max(0.,dot(normalize(vec3(v,.2)),L)));
  vec4 res=vec4(col*al+air*mix(1.,.35,day),al+halo*mix(.12,.25,day));
  if(kind<.5){ // 光環
    vec3 N=normalize(vec3(.36,.88,.32)); float z=-(N.x*v.x+N.y*v.y)/N.z; float d=length(vec3(v,z));
    float band=smoothstep(1.32,1.4,d)*smoothstep(2.24,2.12,d)*(.35+.65*noise(vec2(d*34.,3.)))*(.5+.5*smoothstep(.2,.5,noise(vec2(d*9.,8.))));
    float front=z>0.?1.:step(1.,r); float shade=mix(.35,1.,smoothstep(-.4,.6,dot(normalize(vec3(v,z)),L)));
    vec3 rc=mix(c,mix(a,vec3(1.),.5),smoothstep(1.4,2.2,d))*shade*1.15; float ra=band*front*.8; res=vec4(rc*ra+res.rgb*(1.-ra),ra+res.a*(1.-ra));
  }
  o=res*show;
}`;

/** 漂浮的水晶：玻璃會折射後面的星雲。 */
export const GEM_V = `${HEAD}
in vec3 at; in vec3 face; in vec4 spot; in vec4 spin; out vec3 n; out vec2 screen; out float near;
uniform float time, aspect, rush; uniform vec2 cam;
mat3 rot(vec3 u,float t){ float c=cos(t),s=sin(t),k=1.-c; return mat3(c+u.x*u.x*k,u.x*u.y*k+u.z*s,u.x*u.z*k-u.y*s,u.x*u.y*k-u.z*s,c+u.y*u.y*k,u.y*u.z*k+u.x*s,u.x*u.z*k+u.y*s,u.y*u.z*k-u.x*s,c+u.z*u.z*k); }
void main(){
  mat3 m=rot(normalize(spin.xyz),time*spin.w+spin.w*9.); vec3 p=m*(at*vec3(.62,1.15,.62))*spot.w; n=m*face;
  float d=spot.z; vec2 c=spot.xy*vec2(max(.62,aspect),1.); c.y+=sin(time*.35+spot.x*8.)*.04; c-=cam*(1.6/d); c*=1.+rush*(3.2/d);
  float w=1./(d-p.z)*d; vec2 pos=(c+p.xy)*w; screen=pos; near=1./d; gl_Position=vec4(pos/vec2(aspect,1.),0,1);
}`;
export const GEM_F = `${HEAD}
in vec3 n; in vec2 screen; in float near; out vec4 o; uniform sampler2D sky; uniform vec3 a, b, c; uniform float aspect, day, show;
void main(){
  vec3 m=normalize(n); float rim=pow(1.-abs(m.z),1.6), lit=max(0.,dot(m,normalize(vec3(-.5,.7,.5)))), spark=pow(max(0.,dot(reflect(vec3(.45,-.62,-.64),m),vec3(0,0,1))),18.);
  vec2 uv=screen/vec2(aspect,1.)*.5+.5; vec3 back=vec3(texture(sky,uv+m.xy*.10).r,texture(sky,uv+m.xy*.13).g,texture(sky,uv+m.xy*.16).b);
  vec3 col=back*mix(1.8,1.,day)+mix(a,b,m.x*.5+.5)*(.05+lit*.28)*mix(1.,.4,day)+mix(b,vec3(1.),.5)*rim*.22+spark*1.1+c*pow(rim,3.)*.18;
  o=vec4(col,1.)*mix(.82,.7,day)*show;
}`;
