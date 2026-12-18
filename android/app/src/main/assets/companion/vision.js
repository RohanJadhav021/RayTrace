/* On-device crowd, face, and obstacle motion detector for Surroundings. */
const SceneAnalyzer = (() => {
  const faceDetector = typeof window.FaceDetector === 'function'
    ? new window.FaceDetector({ fastMode: true, maxDetectedFaces: 8 })
    : null;

  function detectSkinClusters(rgba, width, height) {
    const cols = 16, rows = 9;
    const cellW = Math.floor(width / cols), cellH = Math.floor(height / rows);
    const active = new Uint8Array(cols * rows);
    for (let gy = 0; gy < rows - 1; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        let skin = 0, total = 0;
        const y0 = gy * cellH, x0 = gx * cellW;
        for (let y = y0; y < y0 + cellH; y += 2) {
          for (let x = x0; x < x0 + cellW; x += 2) {
            const idx = (y * width + x) * 4;
            const r = rgba[idx], g = rgba[idx + 1], b = rgba[idx + 2];
            total++;
            if (r > 75 && g > 40 && b > 20 && r > g && r > b && Math.abs(r - g) > 12 && (r - Math.min(g, b)) > 15) {
              skin++;
            }
          }
        }
        if (total && skin / total > 0.24) active[gy * cols + gx] = 1;
      }
    }
    const seen = new Uint8Array(active.length);
    let clusters = 0;
    for (let i = 0; i < active.length; i++) {
      if (!active[i] || seen[i]) continue;
      let size = 0;
      const q = [i];
      seen[i] = 1;
      while (q.length) {
        const cur = q.pop();
        size++;
        const cx = cur % cols, cy = Math.floor(cur / cols);
        for (const n of [cx > 0 ? cur - 1 : -1, cx < cols - 1 ? cur + 1 : -1, cy > 0 ? cur - cols : -1, cy < rows - 1 ? cur + cols : -1]) {
          if (n >= 0 && active[n] && !seen[n]) {
            seen[n] = 1;
            q.push(n);
          }
        }
      }
      if (size >= 2 && size <= 18) clusters++;
    }
    return clusters;
  }

  async function inspect(canvas, rgba, width, height) {
    let faces = 0;
    if (faceDetector) {
      try {
        const detected = await faceDetector.detect(canvas);
        faces = Array.isArray(detected) ? detected.length : 0;
      } catch { /* Fall back to cluster analysis */ }
    }
    const clusters = detectSkinClusters(rgba, width, height);
    const peopleEstimate = Math.max(faces, clusters);
    return {
      faces,
      clusters,
      crowd: peopleEstimate >= 2,
      denseCrowd: peopleEstimate >= 4,
      peopleEstimate,
    };
  }

  return { inspect };
})();
