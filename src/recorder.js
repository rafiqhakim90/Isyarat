// Records the picture on the canvas (camera, skeleton and words together) to one video file. No sound.

const TYPES = ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1.42E01F', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];

export const canRecord = () => typeof MediaRecorder !== 'undefined' && !!HTMLCanvasElement.prototype.captureStream;

export function startRecording(canvas) {
  const stream = canvas.captureStream(30);
  const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 8_000_000 });
  const chunks = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  recorder.start(1000);

  /** Resolves to a File. */
  return function stop() {
    return new Promise((resolve) => {
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const type = (recorder.mimeType || mimeType || 'video/webm').split(';')[0];
        const now = new Date();
        const stamp = [now.getFullYear(), now.getMonth() + 1, now.getDate(), now.getHours(), now.getMinutes(), now.getSeconds()]
          .map((n) => String(n).padStart(2, '0')).join('');
        resolve(new File(chunks, `isyarat-${stamp}.${type.includes('mp4') ? 'mp4' : 'webm'}`, { type }));
      };
      recorder.stop();
    });
  };
}
