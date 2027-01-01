// The front camera and the tracking models. Everything runs on this device.

const at = (file) => new URL(`../vendor/mediapipe/${file}`, import.meta.url).href;
const FILES = { wasm: 'vision_wasm_internal.wasm', hand: 'hand_landmarker.task', pose: 'pose_landmarker.task' };
const TOTAL_BYTES = 13793926 + 7819105 + 5777746;
const SLOW_MS = 45; // a GPU slower than this is probably emulated: try the CPU as well

export async function openCamera(video) {
  if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('', 'InsecureError');
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    // 4:3 shows more of the body than 16:9, and the hands need the room.
    video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 720 }, frameRate: { ideal: 30, min: 15 } },
  });
  video.srcObject = stream;
  await video.play();
  return stream;
}

async function download(file, type, onBytes) {
  const response = await fetch(at(file));
  if (!response.ok) throw new Error(`${file}: ${response.status}`);
  const reader = response.body.getReader();
  const chunks = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return new Blob(chunks, { type });
    chunks.push(value);
    onBytes(value.length);
  }
}

/**
 * Returns { detect(video, ms), delegate, ms }. detect gives { pose, hands: [{ side, points, world }] }
 * for the picture as the camera sees it (not mirrored), so "left" is the person's own left.
 */
export async function loadModels(onProgress) {
  let got = 0;
  const onBytes = (n) => onProgress(Math.min(1, (got += n) / TOTAL_BYTES));
  const [{ HandLandmarker, PoseLandmarker }, wasm, ...models] = await Promise.all([
    import(at('vision_bundle.mjs')),
    download(FILES.wasm, 'application/wasm', onBytes),
    download(FILES.hand, 'application/octet-stream', onBytes),
    download(FILES.pose, 'application/octet-stream', onBytes),
  ]);
  const [hand, pose] = await Promise.all(models.map(async (m) => new Uint8Array(await m.arrayBuffer())));
  const files = { wasmLoaderPath: at('vision_wasm_internal.js'), wasmBinaryPath: URL.createObjectURL(wasm) };

  const create = async (delegate) => {
    const base = (bytes) => ({ baseOptions: { modelAssetBuffer: bytes.slice(), delegate }, runningMode: 'VIDEO' });
    const hands = await HandLandmarker.createFromOptions(files, { ...base(hand), numHands: 2 });
    try {
      const body = await PoseLandmarker.createFromOptions(files, base(pose));
      return {
        delegate,
        detect(image, ms) {
          const h = hands.detectForVideo(image, ms);
          const p = body.detectForVideo(image, ms);
          return {
            pose: p.landmarks[0] ?? null,
            hands: h.landmarks.map((points, i) => ({
              points, world: h.worldLandmarks[i], side: h.handedness[i][0].categoryName.toLowerCase(),
            })),
          };
        },
        close() { hands.close(); body.close(); },
      };
    } catch (error) { hands.close(); throw error; }
  };

  // Time it: the first GPU runs compile shaders, so they do not count.
  const blank = Object.assign(document.createElement('canvas'), { width: 640, height: 480 });
  blank.getContext('2d').fillRect(0, 0, 640, 480);
  const time = (engine) => {
    for (let i = 0; i < 2; i++) engine.detect(blank, performance.now());
    const start = performance.now();
    for (let i = 0; i < 3; i++) engine.detect(blank, performance.now());
    return (performance.now() - start) / 3;
  };
  let best = null;
  try {
    best = await create('GPU');
    best.ms = time(best);
  } catch (error) {
    console.warn('GPU tracking is not available, using the CPU', error);
    best = null;
  }
  if (!best || best.ms > SLOW_MS) {
    try {
      const cpu = await create('CPU');
      cpu.ms = time(cpu);
      if (!best || cpu.ms < best.ms) { best?.close(); best = cpu; } else cpu.close();
    } catch (error) { if (!best) throw error; }
  }
  return best;
}
