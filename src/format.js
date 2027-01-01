// The joints kept from the motion capture, and how they are packed into JSON.
// Axes: x to the signer's left, y up, z towards the viewer. Millimetres in the files.
// Seen from the front, the signer's left is on the right of the picture, exactly as in a camera
// picture that has not been mirrored, so motion capture and camera share one set of axes.

export const BODY = [
  'pelvis', 'left_hip', 'right_hip', 'spine1', 'spine2', 'spine3', 'neck', 'head',
  'left_eye_smplhf', 'right_eye_smplhf', 'left_shoulder', 'right_shoulder', 'left_elbow', 'right_elbow',
];

// Same order as MediaPipe's 21 hand points.
export const HAND = [
  'wrist', 'thumb1', 'thumb2', 'thumb3', 'thumb_tip', 'index1', 'index2', 'index3', 'index_tip',
  'middle1', 'middle2', 'middle3', 'middle_tip', 'ring1', 'ring2', 'ring3', 'ring_tip',
  'pinky1', 'pinky2', 'pinky3', 'pinky_tip',
];

/** Each frame is stored as its change from the frame before: shorter numbers, smaller files. */
export function packFrames(frames) {
  return frames.flatMap((f, i) => (i ? f.map((v, k) => v - frames[i - 1][k]) : f));
}

/** One recording from a data file to frames: { t, body: {name: [x,y,z]}, hands: {left, right} }. */
export function unpackTake({ data, frames }, fps) {
  const size = data.length / frames;
  const now = new Array(size).fill(0);
  const point = (i) => [now[3 * i], now[3 * i + 1], now[3 * i + 2]];
  return Array.from({ length: frames }, (_, f) => {
    for (let k = 0; k < size; k++) now[k] += data[f * size + k];
    const hand = (from) => HAND.map((_, i) => point(from + i));
    return {
      t: (f * 1000) / fps,
      body: Object.fromEntries(BODY.map((name, i) => [name, point(i)])),
      hands: { left: hand(BODY.length), right: hand(BODY.length + HAND.length) },
    };
  });
}
