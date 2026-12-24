// Real GPU milliseconds per part of the frame, where the browser allows timer queries. Off unless asked for.
export class GpuTimer {
  readonly ms = new Map<string, number>();
  on = false;
  private readonly gl: WebGL2RenderingContext;
  private readonly ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private readonly waiting: [string, WebGLQuery][] = [];

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  }

  run(name: string, f: () => void): void {
    if (!this.on || !this.ext) return f();
    const q = this.gl.createQuery()!;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
    f();
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.waiting.push([name, q]);
    while (this.waiting.length) {
      const [n, w] = this.waiting[0];
      if (!this.gl.getQueryParameter(w, this.gl.QUERY_RESULT_AVAILABLE)) break;
      const t = this.gl.getQueryParameter(w, this.gl.QUERY_RESULT) as number;
      if (!this.gl.getParameter(this.ext.GPU_DISJOINT_EXT)) this.ms.set(n, (this.ms.get(n) ?? t / 1e6) * 0.9 + (t / 1e6) * 0.1);
      this.gl.deleteQuery(w);
      this.waiting.shift();
    }
  }
}
