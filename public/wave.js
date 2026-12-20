// The line strip is generated directly from vertex and instance indices.
// One draw for all curves. The only per-frame data are phase and amplitude.
const vertex = `#version 300 es
precision highp float;
uniform vec2 size;
uniform float center;
uniform float radius;
uniform float amplitude;
uniform float phase;
out float distanceY;
out vec4 tint;
flat out float lineWidth;
vec4 stopColor(float x){
  vec4 a=vec4(150,108,255,8), b=vec4(157,141,255,176), c=vec4(222,182,255,212);
  vec4 d=vec4(167,150,255,212),e=vec4(185,128,255,176);
  if(x<.18)return mix(a,b,x/.18);
  if(x<.42)return mix(b,c,(x-.18)/.24);
  if(x<.64)return mix(c,d,(x-.42)/.22);
  if(x<.84)return mix(d,e,(x-.64)/.20);
  return mix(e,a,(x-.84)/.16);
}
void main(){
  float x=float(gl_VertexID / 2)*5.;
  float f=float(gl_InstanceID)/31.;
  float d=(x-center)/max(radius,115.);
  float y=amplitude*(sin(d*2.9+phase+f*1.6)+.68*sin(5.*d-phase*.8+f*4.)+.45*cos(d*2.+phase+f))*exp(-.12*d*d);
  bool bright=gl_InstanceID%10==0;
  tint=stopColor(x/size.x)/255.;
  tint.a*=bright?.65:.14;
  lineWidth=bright?1.:.6;
  distanceY=(gl_VertexID%2==0 ? -2.5:2.5);
  gl_Position=vec4(2.*x/size.x-1., -2.*(y+distanceY)/size.y,0.,1.);
}`;
const fragment = `#version 300 es
precision highp float;
in float distanceY;
in vec4 tint;
flat in float lineWidth;
uniform float pixels;
out vec4 color;
void main(){
  float px=max(length(vec2(dFdx(distanceY),dFdy(distanceY))),.001);
  float widthPx=lineWidth*pixels;
  float coverage=clamp(.5*(widthPx+1.)-abs(distanceY)/px,0.,min(widthPx,1.));
  float a=tint.a*coverage;
  color=vec4(tint.rgb*a,a);
}`;

export function createWave(canvas, recover) {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    depth: false,
    stencil: false,
    antialias: false,
    failIfMajorPerformanceCaveat: true,
    powerPreference: 'low-power'
  });
  if (!gl) return;
  function shader(type, source) {
    const item = gl.createShader(type);
    gl.shaderSource(item, source);
    gl.compileShader(item);
    return item;
  }
  const program = gl.createProgram();
  for (const item of [shader(gl.VERTEX_SHADER, vertex), shader(gl.FRAGMENT_SHADER, fragment)]) {
    gl.attachShader(program, item);
    gl.deleteShader(item);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    recover();
    return;
  }
  gl.useProgram(program);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  const uniform = (name) => gl.getUniformLocation(program, name);
  const size = uniform('size'),
    center = uniform('center'),
    radius = uniform('radius'),
    pixels = uniform('pixels'),
    amplitude = uniform('amplitude'),
    phase = uniform('phase');
  canvas.addEventListener('webglcontextlost', recover, { once: true });
  let vertices;
  return {
    resize(w, h, cx, r) {
      vertices = (Math.ceil(w / 5) + 1) * 2;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(size, w, h);
      gl.uniform1f(center, cx);
      gl.uniform1f(radius, r);
      gl.uniform1f(pixels, canvas.height / h);
    },
    draw(t, amp) {
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(phase, t);
      gl.uniform1f(amplitude, amp);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, vertices, 32);
    }
  };
}
