// Dynamic time warping: lines up two performances of different speed.

/**
 * `cost(i, j)` compares moment i of one (length n) with moment j of the other (length m).
 * Returns { distance, path: [[i, j], ...] }; distance is the average cost along the path.
 * Up to `slack` of either recording may be left out at each end, because people raise and lower
 * their hands differently and that is not part of the sign.
 */
export function align(n, m, cost, slack = 0.2) {
  const loose = [Math.floor(n * slack), Math.floor(m * slack)];
  const sum = new Float64Array(n * m).fill(Infinity);
  const steps = new Float64Array(n * m);
  const from = new Int8Array(n * m); // 1: both moved on, 2: only i, 3: only j
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m; j++) {
      const c = cost(i, j), at = i * m + j;
      let best = Infinity, count = 0, step = 0;
      if ((i === 0 && j <= loose[1]) || (j === 0 && i <= loose[0])) best = 0;
      // Standing still against a moving partner costs a little extra.
      const look = (ok, back, kind, weight) => {
        if (!ok || sum[at - back] === Infinity) return;
        const total = sum[at - back] + c * weight, number = steps[at - back] + weight;
        if (step === 0 && best === Infinity ? true : total / number < best / count) { best = total; count = number; step = kind; }
      };
      if (best === 0) { best = c; count = 1; }
      look(i > 0 && j > 0, m + 1, 1, 1);
      look(i > 0, m, 2, 1);
      look(j > 0, 1, 3, 1);
      sum[at] = best; steps[at] = count || 1; from[at] = step;
    }
  }
  let end = n * m - 1, least = Infinity;
  const consider = (i, j) => {
    const at = i * m + j, d = sum[at] / steps[at];
    if (d < least) { least = d; end = at; }
  };
  for (let j = m - 1 - loose[1]; j < m; j++) consider(n - 1, j);
  for (let i = n - 1 - loose[0]; i < n; i++) consider(i, m - 1);
  const path = [];
  for (let at = end; ;) {
    path.push([Math.floor(at / m), at % m]);
    if (!from[at]) break;
    at -= from[at] === 1 ? m + 1 : from[at] === 2 ? m : 1;
  }
  return { distance: least, path: path.reverse() };
}
