// Stand-in ONNX Runtime for the end-to-end test: "separates" by weighting the mix so the stems sum back to it.
export const env = { wasm: { wasmPaths: "", numThreads: 1 }, webgpu: null };
export class Tensor { constructor(type, data, dims) { this.type = type; this.data = data; this.dims = dims; } }
window.__fakeOrt = { runs: 0, modelBytes: 0, base: "" };
export const InferenceSession = {
  async create(bytes) {
    window.__fakeOrt.modelBytes = bytes.length; window.__fakeOrt.base = env.wasm.wasmPaths;
    return { inputNames: ["mix"], outputNames: ["stems"], async run(feeds) {
      const input = Object.values(feeds)[0]; const S = input.dims[2]; const weights = [0.1, 0.2, 0.3, 0.4];
      const out = new Float32Array(4 * 2 * S);
      for (let stem = 0; stem < 4; stem++) for (let ch = 0; ch < 2; ch++) for (let i = 0; i < S; i++) out[(stem * 2 + ch) * S + i] = input.data[ch * S + i] * weights[stem];
      window.__fakeOrt.runs++;
      await new Promise((r) => setTimeout(r, 5));
      return { stems: new Tensor("float32", out, [1, 4, 2, S]) };
    } };
  },
};
