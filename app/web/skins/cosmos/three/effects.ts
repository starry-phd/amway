import { BufferAttribute, BufferGeometry, Color, CustomBlending, Mesh, OneFactor, PlaneGeometry, Points, ShaderMaterial, Vector2, ZeroFactor, type Texture } from 'three';

/** 只把光加上去，不讓畫布變得不透明，才不會看到畫布的方形邊界。 */
const GLOW = { transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor } as const;

const FULL = 'varying vec2 u; void main(){ u=uv; gl_Position=vec4(position.xy,0.,1.); }';

/** 背景的蟲洞：愈充能轉得愈快、中心愈亮，翻牌時染成寶石的顏色。 */
export function wormhole(noise: Texture, brand: Color) {
  const material = new ShaderMaterial({
    depthTest: false, depthWrite: false, vertexShader: FULL,
    uniforms: { noise: { value: noise }, time: { value: 0 }, turn: { value: 0 }, power: { value: 0 }, aspect: { value: 1 }, core: { value: new Vector2(0, .1) }, a: { value: brand.clone() }, b: { value: new Color().setStyle('#4a3dff', '') }, dim: { value: 0 } },
    fragmentShader: `
varying vec2 u; uniform sampler2D noise; uniform float time, turn, power, aspect, dim; uniform vec2 core; uniform vec3 a, b;
float n(vec2 p){ return texture2D(noise,p).r; }
void main(){
  vec2 p=(u*2.-1.)*vec2(min(aspect,1.6),1.); p-=core; p*=mix(1.,1.35,step(1.,aspect)); p.y*=1.12; float r=length(p)+1e-4, g=atan(p.y,p.x)/6.28318;
  float twist=g+.24/(r+.22)+turn*.12, depth=log(r)*.42;
  float c1=n(vec2(twist*2.,depth-turn*.30)), c2=n(vec2(twist*4.+.3,depth*1.7-turn*.55)), c3=n(vec2(twist*8.,depth*3.-turn*.9));
  float cloud=c1*.55+c2*.3+c3*.15, arm=smoothstep(.46,.78,cloud), thread=pow(smoothstep(.5,.8,c2*.6+c3*.4),2.);
  float well=smoothstep(.02,.55,r), fade=smoothstep(2.5,.35,r);
  vec3 col=mix(vec3(.012,.014,.05),vec3(.03,.03,.11),fade);
  col+=mix(b,a,smoothstep(.2,1.1,r+c1*.4-.2))*arm*fade*well*(.34+power*.75);
  col+=mix(a,vec3(1.),.45)*thread*fade*well*(.22+power*1.1);
  float ring=exp(-pow((r-mix(.36,.2,power))*mix(11.,8.,power),2.)); col+=mix(a,vec3(1.,.86,.6),.55)*ring*(.25+power*.8)*(.6+c2*.8);
  col+=mix(vec3(1.,.9,.72),a,.25)*exp(-r*mix(9.,2.6,power))*(.35+power*.75);
  vec2 cell=vec2(g*60.+turn*.4,log(r)*9.-turn*3.2), id=floor(cell); float h=fract(sin(dot(id,vec2(41.3,289.1)))*45758.5); vec2 f=fract(cell)-.5;
  col+=step(.93,h)*smoothstep(mix(.16,.42,power),0.,length(f*vec2(mix(1.4,2.6,power),mix(1.,.45,power))))*smoothstep(.12,.7,r)*(.5+.5*sin(time*3.+h*90.))*1.1;
  gl_FragColor=vec4(col*(1.-dim),1.);
}` });
  const mesh = new Mesh(new PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false; mesh.renderOrder = -10;
  return { mesh, set: material.uniforms };
}

/** 卡片背後射出來的光束。 */
export function rays(noise: Texture) {
  const material = new ShaderMaterial({
    ...GLOW,
    uniforms: { noise: { value: noise }, time: { value: 0 }, power: { value: 0 }, tint: { value: new Color('#fff') } },
    vertexShader: 'varying vec2 u; void main(){ u=uv*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `
varying vec2 u; uniform sampler2D noise; uniform float time, power; uniform vec3 tint;
void main(){ float r=length(u), g=atan(u.y,u.x)/6.28318;
  float s=texture2D(noise,vec2(g*3.+time*.02,.3+time*.01)).r*texture2D(noise,vec2(g*7.-time*.03,.7)).r;
  float beam=smoothstep(.14,.5,s), soft=smoothstep(1.,.1,r);
  gl_FragColor=vec4(mix(tint,vec3(1.),.3)*(beam*1.7*soft*soft+exp(-r*4.2)*1.2)*power,1.); }` });
  return { mesh: new Mesh(new PlaneGeometry(1, 1), material), set: material.uniforms };
}

/** 粒子：平常繞著蟲洞飄，充能時被吸進去，翻牌時炸開。 */
export function particles(most: number) {
  const at = new Float32Array(most * 3), speed = new Float32Array(most * 3), tint = new Float32Array(most * 3), size = new Float32Array(most), sizes = new Float32Array(most), life = new Float32Array(most), whole = new Float32Array(most), heavy = new Float32Array(most);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(at, 3)); geometry.setAttribute('tint', new BufferAttribute(tint, 3)); geometry.setAttribute('size', new BufferAttribute(sizes, 1));
  const material = new ShaderMaterial({
    ...GLOW, uniforms: { scale: { value: 1 } },
    vertexShader: 'attribute vec3 tint; attribute float size; varying vec3 c; uniform float scale; void main(){ c=tint; vec4 p=modelViewMatrix*vec4(position,1.); gl_PointSize=size*scale/-p.z; gl_Position=projectionMatrix*p; }',
    fragmentShader: 'varying vec3 c; void main(){ vec2 p=gl_PointCoord*2.-1.; float d=length(p), k=exp(-d*d*5.)+.5*max(0.,1.-abs(p.x)*9.)*max(0.,1.-abs(p.y))+.5*max(0.,1.-abs(p.y)*9.)*max(0.,1.-abs(p.x)); gl_FragColor=vec4(c*k*smoothstep(1.,.7,d),1.); }'
  });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  let cursor = 0;
  const color = new Color();
  const spawn = (x: number, y: number, z: number, vx: number, vy: number, vz: number, css: Color, big: number, seconds: number, weight: number) => {
    const i = cursor = (cursor + 1) % most;
    at.set([x, y, z], i * 3); speed.set([vx, vy, vz], i * 3); tint.set([css.r, css.g, css.b], i * 3); whole[i] = life[i] = seconds; size[i] = big; heavy[i] = weight;
  };
  return {
    points,
    /** 從外圈被吸進中心。 */
    suck(cx: number, cy: number, reach: number, pull: number, css: Color) {
      const a = Math.random() * 6.28, r = reach * (.6 + Math.random() * .5), z = (Math.random() - .5) * 3, seconds = .5 + 1.1 / (1 + pull * 2);
      spawn(cx + Math.cos(a) * r, cy + Math.sin(a) * r, z, (-Math.cos(a) * r - Math.sin(a) * r * .9) / seconds, (-Math.sin(a) * r + Math.cos(a) * r * .9) / seconds, -z / seconds, css, .08 + Math.random() * .14 * (1 + pull), seconds, 0);
    },
    burst(x: number, y: number, z: number, count: number, colors: string[], power: number) {
      for (let i = 0; i < count; i += 1) {
        const a = Math.random() * 6.28, b = Math.acos(Math.random() * 2 - 1), v = power * (.25 + Math.random());
        color.setStyle(colors[i % colors.length], '');
        spawn(x, y, z, Math.sin(b) * Math.cos(a) * v, Math.sin(b) * Math.sin(a) * v + power * .15, Math.cos(b) * v * .7, color, .1 + Math.random() ** 2 * .42, .9 + Math.random() * 1.5, 1);
      }
    },
    /** 從上面慢慢飄下來。 */
    drift(w: number, h: number, colors: string[]) { color.setStyle(colors[Math.floor(Math.random() * colors.length)], ''); spawn((Math.random() - .5) * w * 1.1, h * .55, (Math.random() - .5) * 3, (Math.random() - .5) * .5, -h * (.12 + Math.random() * .1), 0, color, .08 + Math.random() * .16, 5, 0); },
    update(step: number, scale: number) {
      material.uniforms.scale.value = scale;
      for (let i = 0; i < most; i += 1) {
        if (life[i] <= 0) { sizes[i] = 0; continue; }
        life[i] -= step;
        const j = i * 3, drag = heavy[i] ? 1 - 1.6 * step : 1;
        speed[j] *= drag; speed[j + 1] = speed[j + 1] * drag - heavy[i] * 2.2 * step; speed[j + 2] *= drag;
        at[j] += speed[j] * step; at[j + 1] += speed[j + 1] * step; at[j + 2] += speed[j + 2] * step;
        const left = Math.max(0, life[i] / whole[i]);
        sizes[i] = size[i] * Math.min(1, left * 3) * Math.min(1, (1 - left) * 8);
      }
      geometry.attributes.size.needsUpdate = geometry.attributes.position.needsUpdate = geometry.attributes.tint.needsUpdate = true;
    }
  };
}
