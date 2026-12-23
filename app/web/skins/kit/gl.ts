/** 只包我們用得到的那一點 WebGL。 */
export function program(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
  const id = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(id, shader);
  }
  gl.linkProgram(id);
  if (!gl.getProgramParameter(id, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getAttachedShaders(id)!.map(shader => gl.getShaderInfoLog(shader)).join('\n') || 'link failed');
  const places = new Map<string, WebGLUniformLocation | null>();
  const place = (name: string) => { if (!places.has(name)) places.set(name, gl.getUniformLocation(id, name)); return places.get(name)!; };
  return {
    id, slot: (name: string) => gl.getAttribLocation(id, name),
    use(values: Record<string, number | readonly number[]>) {
      gl.useProgram(id);
      for (const [name, value] of Object.entries(values)) {
        if (typeof value === 'number') gl.uniform1f(place(name), value);
        else if (value.length === 2) gl.uniform2f(place(name), value[0], value[1]);
        else if (value.length === 4) gl.uniform4f(place(name), value[0], value[1], value[2], value[3]);
        else gl.uniform3f(place(name), value[0], value[1], value[2]);
      }
    },
    texture(name: string, unit: number) { gl.uniform1i(place(name), unit); }
  };
}

/** 頂點資料。each：每個物件共用一筆（instancing）。 */
export function feed(gl: WebGL2RenderingContext, data: Float32Array, stride: number, parts: [slot: number, size: number, offset: number][], each = false) {
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  for (const [slot, size, offset] of parts) {
    if (slot < 0) continue;
    gl.enableVertexAttribArray(slot);
    gl.vertexAttribPointer(slot, size, gl.FLOAT, false, stride * 4, offset * 4);
    if (each) gl.vertexAttribDivisor(slot, 1);
  }
}
