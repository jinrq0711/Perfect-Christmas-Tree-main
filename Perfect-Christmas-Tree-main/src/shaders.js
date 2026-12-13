/* =========================================================================
   shaders.js — 原版 GLSL 330 core → GLSL ES 3.00（WebGL2）逐段移植
   ========================================================================= */
'use strict';

const VS_QUAD = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
    v_uv = a_pos * 0.5 + 0.5;
    gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

/* ---------------- 天空背景 ---------------- */
const FS_SKY = `#version 300 es
precision highp float;
uniform float u_time;
uniform float u_aspect;
uniform float u_mobile;
uniform float u_intro;
uniform float u_fade;
uniform float u_pitch;
in vec2 v_uv;
out vec4 fragColor;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453123); }
float noise(vec2 p){
  vec2 i=floor(p), f=fract(p);
  vec2 u=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x),u.y);
}
float starfield(vec2 p,float grids,float cutoff) {
  vec2 g=p*grids, cell=floor(g), f=fract(g)-.5;
  float h=hash(cell+grids);
  vec2 s=vec2(hash(cell+56.),hash(cell-22.))-.5;
  float d=length(f-s*.70);
  return smoothstep(cutoff,1.,h) * (exp(-d*d*820.)+.19*exp(-d*d*115.))
    * (.82+.18*sin(u_time*.64+h*110.));
}
void main(){
  vec2 uv=v_uv;
  float aspect = u_aspect;
  vec2 suv = vec2(uv.x, uv.y + u_pitch * 0.35);
  vec3 c=mix(vec3(.045,.135,.191),vec3(.012,.028,.068),smoothstep(.13,.96,uv.y));
  c+=vec3(.037,.026,.092)*exp(-length((uv-vec2(.76,.72))*vec2(2.,3.))*2.);
  vec2 st=vec2(suv.x*aspect,uv.y);
  float stars=starfield(st,mix(163.,102.,u_mobile),.73)*.63
             +starfield(st,mix(73.,48.,u_mobile),.94)*.92;
  c+=vec3(.58,.76,1.)*stars*smoothstep(.16,.48,uv.y);

  float grain=hash(gl_FragCoord.xy+fract(u_time)*.001)-.5;
  c = max(c+grain*.013, 0.0);
  vec3 sky = c*c*u_fade;
  if (u_intro < .47) {
    vec2 q = (uv-.5)*vec2(aspect,1.) / min(1.,aspect);
    float r = length(q);
    float flash = exp(-pow(abs(u_intro-.211)*53.,2.));
    float haze = exp(-r*r*6.) * (1.-smoothstep(.22,.47,u_intro));
    sky += haze * (vec3(.016,.065,.135) + vec3(.025,.04,.06)*sin(q.x*6.+u_intro*13.));
    sky += vec3(1.,.78,.53) * flash * (1.6*exp(-18.*r) + .4*exp(-abs(q.y)*125.-r*3.));
  }
  fragColor=vec4(sky, 1.0);
}`;

/* ---------------- 极光全景贴图 ---------------- */
const FS_PANO = `#version 300 es
precision highp float;
uniform float u_time;
in vec2 v_uv;
out vec4 fragColor;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x),
               mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float clouds(vec2 p) {
    return .54 * noise(p) + .25 * noise(p * 2.1) + .12 * noise(p * 4.2) + .06 * noise(p * 8.4);
}
vec2 circ(float a, float r, vec2 off) { return vec2(cos(a), sin(a)) * r + off; }

vec3 strand(float ang, float y, float off, float speed) {
    float arc = 0.50 + off
              + 0.17 * sin(2.0 * ang + off * 9.0)
              + 0.10 * sin(5.0 * ang + 2.1 + off * 3.0)
              + 0.05 * sin(9.0 * ang + 0.3)
              + 0.10 * (noise(circ(ang, 1.6, vec2(3.1 + off * 5.0, 1.7))) - 0.5);
    float hv = y - arc;

    float thick = 11.0 + 15.0 * noise(circ(ang, 2.4, vec2(0.7 + off * 3.0, 5.3)));
    float band = exp(-abs(hv) * thick);

    float folds = ang * 3.0 + 0.30 * sin(6.0 * ang + u_time * 0.12 * speed + off * 5.0);
    float ribs = pow(0.10 + 0.90 * noise(circ(folds, 4.2, vec2(2.2, 1.1 + off))), 1.7);
    float fine = noise(circ(folds, 14.0, vec2(0.3, 7.1)) + vec2(0.0, y * 9.0 + u_time * 0.08));
    float rayLen = 2.6 + 6.5 * noise(circ(ang, 9.0, vec2(4.4, 2.7)));
    float rays = smoothstep(-0.03, 0.03, hv) * exp(-max(hv, 0.0) * rayLen);

    float arc2 = arc + 0.10 + 0.05 * sin(4.0 * ang + 5.1 + off);
    float band2 = exp(-abs(y - arc2) * 34.0) * 0.45;

    vec3 teal = vec3(0.05, 1.10, 0.50);
    vec3 mid = vec3(0.30, 0.36, 1.25);
    vec3 violet = vec3(0.80, 0.28, 1.15);
    vec3 col = mix(teal, mid, smoothstep(0.0, 0.26, hv + 0.14));
    col = mix(col, violet, smoothstep(0.22, 0.56, hv + 0.10));
    col *= (band * 0.95 + band2 + rays * (0.15 + 1.9 * ribs * (0.35 + 0.65 * fine)));

    float warp = 2.2 * noise(circ(ang, 3.4, vec2(0.6, 8.2))) - 1.1;
    float sIdx = floor(ang * 11.5 + 3.0 * warp);
    float hSeed = fract(sin(sIdx * 12.9898) * 43758.5453);
    float lSeed = fract(sin(sIdx * 78.233) * 43758.5453);

    float hEnd = 0.08 + 0.52 * hSeed;
    float rib = 1.0 - smoothstep(hEnd * 0.55, hEnd, hv);
    float sparse = smoothstep(0.46, 0.62, noise(circ(ang, 9.0, vec2(7.3, 2.9))));
    float amt = rib * smoothstep(0.0, 0.10, hv) * sparse;

    float lean = (lSeed - 0.5) * 3.4;
    float curl = 0.55 * sin(hv * 6.5 + lSeed * 9.0);
    float phase = ang * 150.0 + warp * 6.0 + u_time * 0.05 + lean * hv + curl * hv;
    float s1 = 0.5 + 0.5 * sin(phase);
    float s2 = 0.5 + 0.5 * sin(phase * 2.1 + 1.7 + lean);
    float stripes = mix(0.45, 1.55, s1 * 0.65 + s2 * 0.35);

    col *= mix(1.0, stripes, amt);
    return col;
}

void main() {
    float ang = v_uv.x * 6.2831853;
    float y = v_uv.y;
    float patchMask = 0.15 + 0.85 * clouds(circ(ang, 1.9, vec2(1.1, 3.3)) + vec2(0.0, u_time * 0.03));
    float env = smoothstep(0.0, 0.28, y) * (1.0 - smoothstep(0.58, 1.0, y));

    vec3 c = strand(ang, y, -0.07, 1.0) * 0.85
           + strand(ang, y + 0.03, 0.015, 0.78) * 0.70
           + strand(ang, y - 0.01, 0.085, 1.25) * 0.52;

    c *= patchMask * env * 0.55;
    fragColor = vec4(c, 1.0);
}`;

/* ---------------- 极光圆柱 ---------------- */
const VS_CYL = `#version 300 es
precision highp float;
uniform mat4 u_mvp;
in vec3 a_pos;
in vec2 a_uv;
out vec2 v_uv;
void main() {
    v_uv = a_uv;
    gl_Position = u_mvp * vec4(a_pos, 1.0);
}`;

const FS_CYL = `#version 300 es
precision highp float;
uniform sampler2D u_tex;
uniform vec2 u_res;
uniform float u_time;
uniform float u_fade;
uniform float u_occ;
uniform vec4 u_zone;
uniform vec4 u_zone2;
in vec2 v_uv;
out vec4 fragColor;

float tree_shade() {
    vec2 p = (gl_FragCoord.xy / u_res) * 2.0 - 1.0;
    float top_y = u_zone.y;
    float bot_y = u_zone.z;
    float k = clamp((p.y - bot_y) / max(top_y - bot_y, 1e-4), 0.0, 1.0);
    float half_w = mix(u_zone2.x, u_zone.w, k);
    float across = half_w - abs(p.x - u_zone.x);
    float fx = smoothstep(0.0, 0.11, across);
    float fy = smoothstep(0.0, 0.16, p.y - bot_y) * smoothstep(0.0, 0.13, top_y - p.y);
    return u_occ * fx * fy;
}

void main() {
    // 只烘焙一次，靠缓慢横向漂移 + 呼吸让极光"活"起来（重绘会抽搐）
    vec2 puv = vec2(v_uv.x + u_time * 0.0032, v_uv.y);
    vec3 c = texture(u_tex, puv).rgb;
    float breathe = 0.93 + 0.07 * sin(u_time * 0.085
                    + v_uv.x * 6.2831853 + v_uv.y * 1.7);
    c *= breathe;
    float m = tree_shade();
    fragColor = vec4(c * (1.0 - m) * u_fade, 1.0);
}`;

/* 归一化时间轴：冰晶展开、解冻、沿七圈灯带上升、树顶回光。
   星尖、尾迹与灯带共用同一条曲线，重播时也跟随树的实时转角。 */
const INTRO_PATH = `
float leadAt(float t) { return clamp((t-.32)/.52, 0., 1.); }
vec3 starAt(float t) {
    float g = leadAt(t);
    float run = clamp((t-.21)/.11, 0., 1.);
    float a = g*43.982297 + .90 - u_time*.065 - 4.65*(1.-run*run);
    float lev = .015 + .965*g;
    float r = (4.90*pow(1.-lev,.86)+.06) * smoothstep(0.,1.,run);
    vec3 tip = vec3(r*cos(a), r*sin(a), .55+8.95*lev);
    return mix(tip, vec3(0.,0.,9.93), smoothstep(.838,.868,t));
}
`;

/* ---------------- 六瓣冰晶 / 星尘尾迹 / 树顶余晖 ---------------- */
const VS_FROST = `#version 300 es
precision highp float;
uniform mat4 u_mvp;
uniform float u_intro, u_time, u_pixel_scale;
uniform vec3 u_right;
out vec3 v_light;
out float v_rays;
${INTRO_PATH}

float rand(float x) {
    vec3 p = fract(vec3(x)*vec3(.1031,.1030,.0973));
    p += dot(p,p.yzx+33.33);
    return fract((p.x+p.y)*p.z);
}
vec2 axis(float a) { return vec2(cos(a),sin(a)); }

// 只描述一根冰枝的半边。主脊、空心菱面、枝杈和细针沿六个方向镜像生长。
vec2 facet(int i, float f) {
    if (i==0) return vec2(.075+.925*f, .006);
    if (i==1) return mix(vec2(.07,0.),vec2(.25,.109),f);
    if (i==2) return mix(vec2(.25,.109),vec2(.42,0.),f);
    if (i==3) return mix(vec2(.18,0.),vec2(.34,.1963),f);
    if (i==4) return mix(vec2(.42,0.),vec2(.52,.3002),f);
    if (i==5) return mix(vec2(.49,.211),vec2(.604,.235),f);
    if (i==6) return mix(vec2(.54,0.),vec2(.752,.213),f);
    if (i==7) return mix(vec2(.618,0.),vec2(.78,.162),f);
    if (i==8) return mix(vec2(.737,0.),vec2(.92,.105),f);
    if (i==9) return mix(vec2(.805,0.),vec2(.907,.065),f);
    if (i==10) return mix(vec2(.67,.13),vec2(.684,.215),f);
    if (i==11) return mix(vec2(.39,0.),vec2(.51,.069),f);
    if (i==12) return mix(vec2(.46,.12),vec2(.58,.14),f);
    if (i==13) return mix(vec2(.32,0.),vec2(.427,.068),f);
    if (i==14) return mix(vec2(.85,0.),vec2(.932,.039),f);
    return mix(vec2(.932,.039),vec2(1.,0.),f);
}

void main() {
    float t = u_intro;
    int id = gl_VertexID;
    if (t >= .48 && t < .86) id *= 5;
    float x = rand(float(id)+5.), y = rand(float(id)+37.), z = rand(float(id)+113.);
    vec3 ice = vec3(.32,.72,1.25), gold = vec3(1.4,.83,.34);
    vec3 light = mix(ice, gold, smoothstep(.83,.94,y));
    float size = .045+.095*x*x;
    float power = .22+.78*z;
    v_rays = 0.;
    vec3 p;
    if (id >= 15360) {
        // 前后景雪尘，近处缓慢失焦，冰晶破开时受气流推远。
        float a = x*6.283185 + t*(.5+z);
        float r = .38+9.*y + smoothstep(.20,.38,t)*(2.+4.*z);
        p = vec3(axis(a)*r, (z-.5)*12. - t*2.);
        size = .036+.105*z*z;
        power *= (.4+.6*pow(abs(sin(t*21.+x*87.)),4.))*(1.-smoothstep(.28,.48,t));
        if (z>.947) { size *= 5.; power *= .15; }
    } else if (t < .42 || t >= .86) {
        int seg = (id/80)%16;
        float f = float(id%80)/80.;
        vec2 q = facet(seg, f);
        q.y *= (id/1280)%2==0 ? 1. : -1.;
        float r = length(q);
        float a = float(id/2560)*1.04719755 + atan(q.y,q.x);
        float spread = .006+.047*pow(z,5.);
        vec2 jitter = axis(6.283185*x)*spread*y;
        if (t < .42) {
            float age = t-.093*r-.018*z;
            float free = 1.-smoothstep(-.029,.04,age);
            float crack = smoothstep(.19,.211,t);
            float melt = smoothstep(.202+.025*r,.325+.081*y,t);
            float wave = exp(-abs(age-.025)*100.);
            float scale = 3.65 + .35*smoothstep(0.,.15,t) - .46*crack;
            a += 2.3*t + .14 + free*(.4+1.1*x) + melt*(4.3-2.4*r);
            float radius = r*scale + free*(.3+3.*x) + melt*(1.5+3.*z);
            p.xy = axis(a)*radius + (scale+12.*melt)*jitter;
            p.z = .685 + (z-.5)*(.11+3.*free) + melt*(y*3.-1.);
            light = mix(light,vec3(1.2,.89,.52),crack*(1.-melt)*.68);
            power *= (.90+wave*1.8+crack*.32) * (1.-.85*free) * (1.-smoothstep(.20,1.,melt));
            size *= 1.24;
            if (seg==0) { size *= 1.45; power *= 1.7; }
            if (id%1280==79 && (id/1280)%2==0) {
                size = .81; v_rays = 1.; power = 3.*(1.-free)*(1.-melt);
            }
        } else {
            // 树顶放出与开场同形的六束冰花，碎光随后在重力下飘落。
            float age = (t-.86)/.14;
            float lift = 1.-exp(-4.*age);
            float radius = lift*r*3.6;
            a += .02 + age*.22;
            vec2 plume = axis(a)*radius + (1.+age*age*21.)*jitter;
            p = u_right*plume.x + vec3(0.,0.,9.93+plume.y-age*age*3.);
            light = mix(gold,ice,smoothstep(.24,.74,r));
            power *= smoothstep(0.,.18,age)*(1.-smoothstep(.19,.99,age+.22*x))*.96;
            size *= 1.34;
        }
    } else {
        p = vec3(0.);
        power = 0.;
    }
    if (id%5==0 && id<15360 && t > .23 && t < .93) {
        // 脱落的晶屑追随星尖，越靠近尾端越松散。
        float delay = .074*x*x;
        float trail = smoothstep(.23,.31,t)*(1.-smoothstep(.86,.93,t));
        vec3 wake = starAt(max(.21,t-delay));
        float width = .025 + x*x*(.18+.58*z);
        wake += width*vec3(axis(y*6.283185)*z, sin(y*19.+x*6.));
        wake.z -= .36*x*x;
        p = mix(p,wake,trail);
        power = mix(power, (.15+1.2*y*y)*(.34+x)*(1.-smoothstep(.83,.89,t)),trail);
        size = mix(size,.085+.15*z*z,trail);
        v_rays = 0.;
    }
    vec4 clip = u_mvp*vec4(p,1.);
    gl_Position = clip;
    float px = size*u_pixel_scale/max(.1,clip.w);
    gl_PointSize = clamp(px,1.55,72.);
    v_light = light * power * min(1.,.22+.78*px/1.55);
}`;

const FS_FROST = `#version 300 es
precision highp float;
in vec3 v_light;
in float v_rays;
out vec4 fragColor;
void main() {
    vec2 q = gl_PointCoord*2.-1.;
    float r2 = dot(q,q);
    float glow = exp(-r2*14.)+.062*exp(-r2*3.);
    if (v_rays>.5) {
        glow = exp(-r2*70.)+.11*exp(-r2*4.)
             + .6*exp(-min(abs(q.x),abs(q.y))*58.-r2*3.5);
    }
    fragColor = vec4(v_light*glow,1.);
}`;

/* ---------------- 主粒子 ---------------- */
const VS_PARTICLE = `#version 300 es
precision highp float;
uniform mat4 u_mvp;
uniform float u_time;
uniform float u_intro;
uniform float u_pixel_scale;
uniform float u_keep;
uniform float u_hud_scale;
uniform vec2 u_text_scale;
uniform vec2 u_text_offset;
in vec3 a_pos;
in vec3 a_color;
in float a_size;
in float a_phase;
in float a_kind;
in float a_speed;
out vec3 v_color;
out float v_phase;
out float v_speed;
flat out int v_kind;
${INTRO_PATH}

void main() {
    int kind = int(a_kind + 0.5);
    float hk = fract(sin(a_phase * 91.73 + a_kind * 13.17) * 43758.5453);
    vec3 p = a_pos;
    float intro_gain = 1.0;
    float intro_size = 1.0;
    v_phase = a_phase;
    v_speed = a_speed;
    v_kind = kind;
    if (hk > u_keep && kind != 2 && kind != 9 && kind != 16) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        gl_PointSize = 0.0;
        v_color = vec3(0.0);
        return;
    }
    if (kind == 5 || kind == 12) {
        p.z = mod(a_pos.z - u_time * a_speed + 38.0, 29.0) - 4.0;
        p.x += sin(u_time * 0.39 + a_phase) * 0.85;
        p.y += cos(u_time * 0.28 + a_phase * 0.81) * 0.48;
    } else if (kind == 1 || kind == 2 || kind == 3 || kind == 7 || kind == 8 || kind == 10 || kind == 11) {
        float a = u_time * ((p.z < .40) ? .014 : .065);
        p.xy = mat2(cos(a), -sin(a), sin(a), cos(a)) * p.xy;
        float taper = clamp((9.50 - p.z) / 2.5, 0.0, 1.0);
        p.xy += 0.012 * taper * vec2(sin(u_time * 1.2 + a_phase), cos(u_time * 1.1 + a_phase));
    } else if (kind == 15) {
        p.x += sin(u_time * 0.21 + a_phase) * 0.85;
        p.z += sin(u_time * 0.17 + a_phase * 0.70) * 0.55;
        p.y += cos(u_time * 0.13 + a_phase) * 0.40;
    } else if (kind == 16) {
        p.x += sin(u_time * 0.55 + a_phase) * 0.0015;
        p.z += cos(u_time * 0.62 + a_phase) * 0.0015;
    } else if (kind == 0 || kind == 13 || kind == 14) {
        float a = u_time * 0.014;
        p.xy = mat2(cos(a), -sin(a), sin(a), cos(a)) * p.xy;
        if (kind == 14) {
            p.z += .13 * sin(u_time * a_speed + a_phase);
            p.xy += .18 * vec2(sin(u_time * .19 + a_phase), cos(u_time * .17 + a_phase));
        }
    }
    if (u_intro < 1.0) {
        float h = fract(sin(a_phase * 127.1 + a_kind * 311.7) * 43758.5453);
        float h2 = fract(sin(a_phase * 269.5 + a_kind * 183.3) * 28001.8384);
        float hn = clamp(p.z / 9.30, 0.0, 1.0);
        if (kind == 15) {
            float ga = clamp((u_intro - 0.24) / 0.43, 0.0, 1.0);
            intro_gain = ga * ga * (3.0 - 2.0 * ga);
            intro_size = mix(0.55, 1.0, ga);
        } else if (kind == 16) {
            float pen = clamp((a_pos.x+.885)/.53,0.,1.);
            float gt = smoothstep(.825,.887,u_intro-.112*pen);
            intro_gain = gt * gt * (3.0 - 2.0 * gt);
            intro_size = mix(0.45, 1.0, gt);
        } else if (kind == 17) {
            float gt = clamp((u_intro - 0.70) / 0.28, 0.0, 1.0);
            intro_gain = gt * gt * (3.0 - 2.0 * gt);
            intro_size = mix(0.45, 1.0, gt);
        } else if (kind == 18) {
            float gb = smoothstep(.70,.98,u_intro);
            intro_gain = gb * gb * (3.0 - 2.0 * gb);
            intro_size = mix(0.55, 1.0, gb);
        } else if (kind == 4 || kind == 5 || kind == 12 || kind == 14) {
            float ts = clamp((u_intro - (0.23 + 0.36 * h)) / 0.40, 0.0, 1.0);
            intro_gain = ts * ts * (3.0 - 2.0 * ts);
            intro_size = mix(0.45, 1.0, ts);
        } else if (kind == 0 || kind == 13) {
            float g = clamp((u_intro - 0.22) / 0.78, 0.0, 1.0);
            float ripple = (u_intro-.21)*90.-length(p.xy);
            intro_gain = g*g + .95*exp(-abs(ripple)*.95)*smoothstep(.21,.26,u_intro);
            intro_size = mix(0.40, 1.0, g);
        } else if (kind == 2) {
            // 灯带紧随星尖，亮度沿尾迹衰减。
            float lead = leadAt(u_intro);
            float age = lead - a_phase;
            float on = smoothstep(-.002, .018, age);
            float head = (1.0 - smoothstep(.0, .105, age)) * (1.0 - smoothstep(.82,.89,u_intro));
            on = mix(on, 1.0, smoothstep(.86,.89,u_intro));
            intro_gain = on * (1.0 + 1.4 * head);
            intro_size = mix(.45, 1.0, on) + .38 * head;
        } else {
            // 冰枝散成六股光流，再沿弧线回到各层树枝。
            float t = u_intro;
            float r = sqrt(h2);
            float arm = floor(6.0 * h);
            float spread = fract(6.0 * h) - .5;
            float open = smoothstep(.205, .34, t - .024*r);
            float lift = smoothstep(.26, .51, t);
            float start = .266 + .409*hn + .048*h2 + .035*spread;
            float land = smoothstep(start, start + .151, t);
            float arc = sin(3.141593 * land);
            float radius = (.19 + 4.64*r) * (.72 + .28*open);
            float theta = 1.047198*arm + .14 + 2.3*t + open*(4.3-2.4*r)
                        + max(0.,t-.34)*12. + spread*(.26 + .8*hk*hk) + 2.2*land;
            float z = .70 + .55*spread + .24*sin(theta*2.0 + r*4.0)*r;
            z += lift*(.38 + 1.8*(1.0-r));
            vec3 cloud = vec3(radius*cos(theta), radius*sin(theta), z);
            float swing = 2.8*(1.0-land);
            vec2 branch = mat2(cos(swing),sin(swing),-sin(swing),cos(swing))*p.xy;
            p = mix(cloud, vec3(branch,p.z), land);
            p.z += arc*(.52 + .92*h);
            float spark = smoothstep(.91, 1.0, hk);
            float dust = (.20 + .68*spark) * smoothstep(.206,.29,t)
                       * (1.+2.2*(1.-smoothstep(.33,.46,t)));
            intro_gain = mix(dust, 1.0, land) + arc*(.16 + .48*spark);
            intro_size = mix(.53 + .26*spark, 1.0, land);
            if (kind == 6) intro_gain *= smoothstep(.45,1.0,land);
        }
        // 星尖点亮后，一道光沿树冠向下传递。
        if (kind == 1 || kind == 2 || kind == 3 || kind == 7 || kind == 8 || kind == 10 || kind == 11) {
            float wave = 1.0 - smoothstep(.015,.145,abs(hn - (1.16 - 9.5*(u_intro-.86))));
            intro_gain *= 1.0 + 1.15*wave;
            intro_size *= 1.0 + .18*wave;
        }
    }
    if (intro_gain <= .0001) {
        gl_Position = vec4(2.,2.,2.,1.);
        gl_PointSize = 1.;
        v_color = vec3(0.);
        return;
    }
    if (kind == 16) {
        gl_Position = vec4(p.x * u_text_scale.x + u_text_offset.x,
                           p.z * u_text_scale.y + u_text_offset.y, 0.0, 1.0);
        // 点的大小要跟着“字的实际高低”走，不能只跟屏幕高度走：
        // 竖屏字被压小，点若还是按屏高放大，笔画就粗而稀，看起来发虚发暗
        float tsz = u_hud_scale * clamp(u_text_scale.y, 0.55, 1.15);
        gl_PointSize = clamp(a_size * 80.0 * tsz, 1.2 * tsz, 6.0 * tsz);
        v_color = a_color * intro_gain;
        return;
    }
    vec4 clip = u_mvp * vec4(p, 1.0);
    gl_Position = clip;
    float sz = a_size * u_pixel_scale / max(clip.w, 0.1) * intro_size;
    if (kind == 6) sz *= 1.0 + 0.11 * sin(u_time * 3.4 + a_phase);
    if (kind == 0) sz *= 1.36;
    if (kind == 13) sz *= 1.15;
    if (kind == 1) sz *= 1.12;
    if (kind == 5) sz *= 1.25;
    if (kind == 15) sz *= 1.20;
    if (kind == 9) sz *= 1.6;
    float max_size = 12.0;
    if (kind == 9) max_size = 153.6;
    else if (kind == 6) max_size = 96.0;
    else if (kind == 12) max_size = 52.0;
    else if (kind == 5) max_size = 16.0;
    else if (kind == 13) max_size = 10.0;
    else if (kind == 11 || kind == 10) max_size = 24.0;
    else if (kind == 4 || kind == 7) max_size = 9.0;
    else if (kind == 15) max_size = 30.0;
    else if (kind == 16) max_size = 10.0;
    else if (kind == 17) max_size = 9.0;
    else if (kind == 18) max_size = 9.0;
    gl_PointSize = clamp(sz, 1.5, max_size);
    v_color = a_color * intro_gain;
    float axis_w = (u_mvp * vec4(0.0, 0.0, p.z, 1.0)).w;
    float facing = clamp((axis_w - clip.w) / max(length(p.xy), .05), -1.0, 1.0);
    if (kind == 1 || kind == 2 || kind == 8) {
        v_color *= .48 + .52 * smoothstep(-.65, .65, facing);
    } else if (kind == 3 || kind == 11) {
        v_color *= .78 + .22 * smoothstep(-.65, .65, facing);
    }
}`;

const FS_PARTICLE = `#version 300 es
precision highp float;
uniform float u_time;
uniform float u_intro;
uniform float u_flash;
uniform float u_density_normalizer;
uniform float u_gifts;
uniform float u_bells;
in vec3 v_color;
in float v_phase;
in float v_speed;
flat in int v_kind;
out vec4 fragColor;

float star5_sdf(vec2 p) {
    const vec2 v[10] = vec2[10](
        vec2(0.0, 1.0), vec2(0.27038122, 0.37214782), vec2(0.95105652, 0.30901699),
        vec2(0.43748599, -0.14214782), vec2(0.58778525, -0.80901699), vec2(0.0, -0.46),
        vec2(-0.58778525, -0.80901699), vec2(-0.43748599, -0.14214782),
        vec2(-0.95105652, 0.30901699), vec2(-0.27038122, 0.37214782)
    );
    p /= 0.83;
    float d2 = 100.0;
    bool inside = false;
    for (int i = 0; i < 10; ++i) {
        vec2 a = v[i];
        vec2 b = v[(i+1)%10];
        vec2 e = b - a;
        vec2 w = p - a;
        vec2 nearest = w - e * clamp(dot(w,e)/dot(e,e), 0.0, 1.0);
        d2 = min(d2, dot(nearest, nearest));
        if ((a.y > p.y) != (b.y > p.y)) {
            float crossing_x = a.x + (p.y - a.y) * (b.x - a.x) / (b.y - a.y);
            if (p.x < crossing_x) inside = !inside;
        }
    }
    return 0.83 * sqrt(d2) * (inside ? -1.0 : 1.0);
}

void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float rr = dot(p, p);
    if (v_kind == 9) {
        vec2 q = vec2(p.x, -p.y) * 1.6;
        float sd = star5_sdf(q) - 0.006;
        float aa = max(fwidth(sd), 0.006);
        float coverage = 1.0 - smoothstep(-aa, aa, sd);
        float center = exp(-dot(q,q) * 6.0);
        vec3 champagne = vec3(1.35, 2.45, 2.65);
        vec3 warm_white = vec3(9.0, 10.4, 11.0);
        vec3 body = mix(champagne, warm_white, center) * coverage;
        float halo = exp(-max(sd,0.0) * 7.0) * (1.0 - coverage) * 0.32;
        vec3 glow = vec3(0.72, 1.30, 1.45) * halo;
        glow += vec3(0.85, 1.25, 1.35) * .12 * exp(-dot(q,q) * 3.0) * (1.0 - coverage);
        glow *= 1.0 - smoothstep(1.30, 1.60, length(q));
        float pulse = 0.96 + 0.04 * sin(u_time * 1.7);
        float gain = smoothstep(0.0, 0.095, u_intro) * (1.0 + 1.6 * u_flash);
        fragColor = vec4((body + glow) * pulse * gain, 1.0);
        return;
    }
    if (rr > 1.0) discard;
    float glow = 0.0;
    if (v_kind == 0) {
        glow = .68*exp(-rr*15.0)+.012*exp(-rr*3.0);
    } else if (v_kind == 1) {
        glow = .90*exp(-rr*14.0)+.115*exp(-rr*2.6);
    } else if (v_kind == 2) {
        glow = 1.10*exp(-rr*18.0)+.020*exp(-rr*3.0);
    } else if (v_kind == 3) {
        glow = .85*exp(-rr*13.0)+.105*exp(-rr*2.3);
    } else if (v_kind == 4) {
        glow = .90*exp(-rr*12.0)+.018*exp(-rr*3.0);
    } else if (v_kind == 5) {
        float a = v_phase*1.9;
        vec2 q = mat2(cos(a),-sin(a),sin(a),cos(a))*p;
        float diamond = 1.0-smoothstep(.32,.63,abs(q.x)+.80*abs(q.y));
        float shape = fract(v_phase*3.34)>.82 ? diamond : exp(-rr*9.0);
        glow = .60*exp(-rr*10.0)+.18*shape;
    } else if (v_kind == 6) {
        glow = .95*exp(-rr*7.0)+.025*exp(-rr*2.0);
    } else if (v_kind == 7) {
        float cross = exp(-abs(p.x)*24.0)*exp(-abs(p.y)*2.8)
                    + exp(-abs(p.y)*24.0)*exp(-abs(p.x)*2.8);
        glow = 1.15*exp(-rr*25.0)+.075*cross;
    } else if (v_kind == 8) {
        glow = .70*exp(-rr*12.0)+.110*exp(-rr*2.5);
    } else if (v_kind == 10) {
        float rays = exp(-abs(p.x)*30.0)*exp(-abs(p.y)*2.4)
                   + exp(-abs(p.y)*30.0)*exp(-abs(p.x)*2.4);
        glow = .90*exp(-rr*35.0)+.20*rays;
    } else if (v_kind == 11) {
        glow = .95*exp(-rr*9.0)+.07*exp(-rr*2.7);
    } else if (v_kind == 12) {
        glow = .25*(1.0-smoothstep(.55,1.0,sqrt(rr)))+.18*exp(-rr*3.0);
    } else if (v_kind == 13) {
        glow = .95*exp(-rr*12.0)+.012*exp(-rr*2.5);
    } else if (v_kind == 14) {
        glow = .90*exp(-rr*12.0)+.015*exp(-rr*3.0);
    } else if (v_kind == 15) {
        glow = .30*exp(-rr*2.6)+.035*exp(-rr*0.9);
    } else if (v_kind == 16) {
        glow = 1.00*exp(-rr*11.0)+.09*exp(-rr*2.6);
    } else if (v_kind == 17) {
        glow = .99*exp(-rr*30.0)+.04*exp(-rr*4.0);
    } else if (v_kind == 18) {
        glow = .97*exp(-rr*15.0)+.10*exp(-rr*3.2);
    }
    float pulse = .84+.16*sin(u_time*(1.5+v_speed)+v_phase*7.2);
    if (v_kind == 4) {
        pulse = .70+.30*pow(.5+.5*sin(u_time*2.3+v_phase*6.8),3.0);
    } else if (v_kind == 10) {
        pulse = .35+.65*pow(.5+.5*sin(u_time*(1.4+v_speed)+v_phase),5.0);
    } else if (v_kind == 11) {
        pulse = .80+.20*sin(u_time*(1.1+v_speed)+v_phase);
    } else if (v_kind == 6 || v_kind == 12) {
        pulse = .95+.05*sin(u_time*1.3+v_phase);
    }
    float gain = .43;
    if      (v_kind == 1) gain = .44;
    else if (v_kind == 2) gain = .36;
    else if (v_kind == 3) gain = .40;
    else if (v_kind == 4) gain = 1.05;
    else if (v_kind == 5) gain = .58;
    else if (v_kind == 6) gain = .75;
    else if (v_kind == 7) gain = .85;
    else if (v_kind == 8) gain = .30;
    else if (v_kind == 10) gain = 1.10;
    else if (v_kind == 11) gain = .78;
    else if (v_kind == 12) gain = .45;
    else if (v_kind == 13) gain = .70;
    else if (v_kind == 14) gain = .75;
    else if (v_kind == 15) gain = 1.25;
    else if (v_kind == 16) gain = 1.05;
    else if (v_kind == 17) gain = .30 * u_gifts;
    else if (v_kind == 18) gain = .06 * u_bells;
    vec3 emission = v_color * glow;
    if (v_kind == 11) {
        emission += vec3(1.0,.94,.95)*.50*exp(-rr*40.0)*smoothstep(.30,.68,u_intro);
    }
    float normalization = v_kind == 6 ? 1.0 : u_density_normalizer;
    fragColor = vec4(emission*pulse*gain*normalization, 1.0);
}`;

/* ---------------- 树冠五角星（独立 quad，避开手机点尺寸上限） ---------------- */
const VS_STAR = `#version 300 es
precision highp float;
uniform mat4 u_mvp;
uniform vec2 u_viewport;
uniform float u_intro;
uniform float u_time;
uniform float u_pixel_scale;
uniform float u_size;
in vec2 a_corner;
out vec2 v_uv;
${INTRO_PATH}
void main() {
    vec3 p = starAt(u_intro);
    float intro_size = .37 + .63*smoothstep(.80,.88,u_intro)
                     + .33*exp(-abs(u_intro-.21)*55.);
    vec4 clip = u_mvp * vec4(p, 1.0);
    float sz = min(u_size * 1.6 * u_pixel_scale / max(clip.w, 0.1) * intro_size, 153.6);
    clip.xy += a_corner * sz / u_viewport * clip.w;
    gl_Position = clip;
    v_uv = a_corner;
}`;

const FS_STAR = `#version 300 es
precision highp float;
uniform float u_time;
uniform float u_intro;
uniform float u_flash;
in vec2 v_uv;
out vec4 fragColor;

float star5_sdf(vec2 p) {
    const vec2 v[10] = vec2[10](
        vec2(0.0, 1.0), vec2(0.27038122, 0.37214782), vec2(0.95105652, 0.30901699),
        vec2(0.43748599, -0.14214782), vec2(0.58778525, -0.80901699), vec2(0.0, -0.46),
        vec2(-0.58778525, -0.80901699), vec2(-0.43748599, -0.14214782),
        vec2(-0.95105652, 0.30901699), vec2(-0.27038122, 0.37214782)
    );
    p /= 0.83;
    float d2 = 100.0;
    bool inside = false;
    for (int i = 0; i < 10; ++i) {
        vec2 a = v[i];
        vec2 b = v[(i+1)%10];
        vec2 e = b - a;
        vec2 w = p - a;
        vec2 nearest = w - e * clamp(dot(w,e)/dot(e,e), 0.0, 1.0);
        d2 = min(d2, dot(nearest, nearest));
        if ((a.y > p.y) != (b.y > p.y)) {
            float crossing_x = a.x + (p.y - a.y) * (b.x - a.x) / (b.y - a.y);
            if (p.x < crossing_x) inside = !inside;
        }
    }
    return 0.83 * sqrt(d2) * (inside ? -1.0 : 1.0);
}

vec3 emission(vec2 q) {
    float sd = star5_sdf(q) - 0.006;
    float aa = max(fwidth(sd), 0.006);
    float coverage = 1.0 - smoothstep(-aa, aa, sd);
    float center = exp(-dot(q,q) * 6.0);
    vec3 champagne = vec3(1.35, 2.45, 2.65);
    vec3 warm_white = vec3(9.0, 10.4, 11.0);
    vec3 body = mix(champagne, warm_white, center) * coverage;
    float halo = exp(-max(sd,0.0) * 7.0) * (1.0 - coverage) * 0.32;
    vec3 glow = vec3(0.72, 1.30, 1.45) * halo;
    glow += vec3(0.85, 1.25, 1.35) * .12 * exp(-dot(q,q) * 3.0) * (1.0 - coverage);
    glow *= 1.0 - smoothstep(1.30, 1.60, length(q));
    return body + glow;
}

void main() {
    vec2 q = v_uv * 1.6;
    float pulse = 0.96 + 0.04 * sin(u_time * 1.7);
    float gain = smoothstep(0.,.044,u_intro) * (1.0 + 1.6 * u_flash);
    vec3 core = vec3(4.,2.7,1.35)*(exp(-dot(q,q)*9.)+.22*exp(-dot(q,q)*1.8));
    vec3 light = mix(core,emission(q),smoothstep(.19,.26,u_intro));
    fragColor = vec4(light * pulse * gain, 1.0);
}`;

/* ---------------- 丝带 ---------------- */
const VS_RIBBON = `#version 300 es
precision highp float;
uniform mat4 u_mvp;
uniform float u_time;
uniform float u_spin;
uniform float u_intro;
uniform vec3 u_core;
in vec3 a_pos;
in vec3 a_color;
in float a_edge;
in float a_progress;
out vec3 v_color;
out float v_edge;
out float v_progress;
void main() {
    vec3 p = a_pos;
    float a = u_time * u_spin;
    p.xy = mat2(cos(a), -sin(a), sin(a), cos(a)) * p.xy;
    if (u_intro < 1.0) {
        p = u_core + (p - u_core) * smoothstep(0.10, 0.95, u_intro);
    }
    vec4 clip = u_mvp * vec4(p, 1.0);
    gl_Position = clip;
    v_edge = a_edge;
    float axis_w = (u_mvp * vec4(0.0,0.0,p.z,1.0)).w;
    float facing = clamp((axis_w-clip.w)/max(length(p.xy),.05),-1.0,1.0);
    v_color = a_color * (.48+.52*smoothstep(-.65,.65,facing));
    v_progress = a_progress;
}`;

const FS_RIBBON = `#version 300 es
precision highp float;
uniform float u_time;
uniform float u_intro;
in vec3 v_color;
in float v_edge;
in float v_progress;
out vec4 fragColor;
void main() {
    float center = pow(max(0.0, 1.0 - abs(v_edge)), .80);
    float shimmer = .84 + .16 * sin(v_progress * 200.0 - u_time * 1.6);
    float envelope = smoothstep(0.0, .018, v_progress) *
                     (1.0 - smoothstep(.97, 1.0, v_progress));
    float intensity = .045 * center * shimmer * envelope
                    * smoothstep(0.15, 0.80, u_intro);
    fragColor = vec4(v_color * intensity, intensity);
}`;

/* ---------------- 泛光 ---------------- */
const FS_EXTRACT = `#version 300 es
precision highp float;
uniform sampler2D u_scene;
uniform float u_threshold;
in vec2 v_uv;
out vec4 fragColor;
void main() {
    vec3 c = texture(u_scene, v_uv).rgb;
    fragColor = vec4(max(c - vec3(u_threshold), vec3(0.0)), 1.0);
}`;

const FS_BLUR = `#version 300 es
precision highp float;
uniform sampler2D u_tex;
uniform vec2 u_step;
in vec2 v_uv;
out vec4 fragColor;
void main() {
    vec3 c = texture(u_tex, v_uv).rgb * 0.2270270;
    c += texture(u_tex, v_uv + u_step * 1.3846154).rgb * 0.3162162;
    c += texture(u_tex, v_uv - u_step * 1.3846154).rgb * 0.3162162;
    c += texture(u_tex, v_uv + u_step * 3.2307692).rgb * 0.0702703;
    c += texture(u_tex, v_uv - u_step * 3.2307692).rgb * 0.0702703;
    fragColor = vec4(c, 1.0);
}`;

const FS_COMPOSITE = `#version 300 es
precision highp float;
uniform sampler2D u_scene;
uniform sampler2D u_bloom;
uniform float u_bloom_strength;
uniform float u_exposure;
uniform float u_aspect;
uniform float u_fade;
in vec2 v_uv;
out vec4 fragColor;
void main() {
    vec3 hdr = texture(u_scene, v_uv).rgb
             + texture(u_bloom, v_uv).rgb * u_bloom_strength;
    vec3 color = vec3(1.0) - exp(-max(hdr, vec3(0.0)) * u_exposure);
    color = pow(color, vec3(1.05));
    vec2 uv = (v_uv - 0.5) * vec2(u_aspect, 1.0);
    vec3 sky = vec3(0.006, 0.004, 0.006)
             + vec3(0.013, 0.007, 0.004) * exp(-dot(uv, uv) * 1.3);
    vec2 floor_cloud = uv - vec2(0.0, -0.34);
    float haze = exp(-((floor_cloud.x*floor_cloud.x)/.21 +
                       (floor_cloud.y*floor_cloud.y)/.045));
    sky += vec3(.028,.015,.007) * haze;
    float vig = 1.0 - 0.25 * smoothstep(0.28, 1.32, length(uv));
    fragColor = vec4((color + sky) * vig * u_fade, 1.0);
}`;

/* ---------------- 烟花 ---------------- */
const VS_FIREWORK = `#version 300 es
precision highp float;
uniform mat4 u_mvp;
uniform float u_pixel;
in vec3 a_pos;
in vec3 a_color;
in float a_size;
out vec3 v_color;
void main() {
    vec4 clip = u_mvp * vec4(a_pos, 1.0);
    gl_Position = clip;
    gl_PointSize = clamp(a_size * u_pixel / max(clip.w, 0.1), 1.0, 26.0);
    v_color = a_color;
}`;

const FS_FIREWORK = `#version 300 es
precision highp float;
in vec3 v_color;
out vec4 fragColor;
void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float rr = dot(p, p);
    if (rr > 1.0) discard;
    float glow = exp(-rr * 3.0) * 0.9 + 0.1;
    fragColor = vec4(v_color * glow, 1.0);
}`;

/* ---------------- 极光（全屏四边形，横向飘移） ---------------- */
const FS_AURORA = `#version 300 es
precision highp float;
uniform sampler2D u_tex;
uniform float u_time;
uniform float u_aspect;
uniform float u_fade;
in vec2 v_uv;
out vec4 fragColor;

void main() {
    // 横向平移：整个画面的极光朝同一个方向走，不会从中心往外扩散
    float u = v_uv.x * 0.55 + u_time * 0.0055;
    float v = 0.38 + (v_uv.y - 0.60) * 0.40;
    vec3 c = texture(u_tex, vec2(u, v)).rgb;

    // 只在天空区域出现：贴着地平线，向上散开、渐隐
    float env = smoothstep(0.40, 0.57, v_uv.y) * (1.0 - smoothstep(0.82, 0.97, v_uv.y));
    c *= env * 1.05;

    // 缓慢呼吸
    c *= 0.92 + 0.08 * sin(u_time * 0.075 + v_uv.x * 2.6);

    // 树身剪影：极光挡在树后面
    vec2 np = v_uv * 2.0 - 1.0;
    float mTop = 0.66, mBot = 0.02;
    float mK = clamp((np.y - mBot) / (mTop - mBot), 0.0, 1.0);
    float mHalf = mix(0.30, 0.09, mK);
    float mOcc = smoothstep(0.0, 0.10, mHalf - abs(np.x))
               * smoothstep(0.0, 0.14, np.y - mBot)
               * smoothstep(0.0, 0.12, mTop - np.y);
    c *= (1.0 - mOcc * 0.92);

    fragColor = vec4(c * u_fade, 1.0);
}`;
