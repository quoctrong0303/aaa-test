import { autoRig, weldNormals } from './autorig.js';

self.onmessage = (e) => {
  const { positions, indices, opts } = e.data;
  try {
    const r = autoRig(positions, indices, { ...opts, progress: (stage, p) => self.postMessage({ type: 'progress', stage, p }) });
    const normals = weldNormals(r.positions, indices);
    self.postMessage({ type: 'done', result: { ...r, normals } }, [r.positions.buffer, r.joints.buffer, r.weights.buffer, normals.buffer]);
  } catch (err) {
    self.postMessage({ type: 'error', message: String(err && err.message || err) });
  }
};
