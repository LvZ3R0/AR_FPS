const WASM_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite";
export function createPersonDetection({ onStatus = () => {}, onCount = () => {} } = {}) {
  let detector = null;
  let running = false;
  let frameId = 0;
  let lastRun = 0;
  let lastTimestamp = 0;
  let video = null;
  let config = {};
  async function load(options = {}) {
    config = options;
    if (detector) { onStatus("ready"); return true; }
    onStatus("loading");
    try {
      const { FilesetResolver, ObjectDetector } = await import("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/+esm");
      const vision = await FilesetResolver.forVisionTasks(WASM_URL);
      detector = await ObjectDetector.createFromOptions(vision, {
        baseOptions: { modelAssetPath: MODEL_URL },
        runningMode: "VIDEO",
        scoreThreshold: Number(options.scoreThreshold ?? 0.55),
        maxResults: Number(options.maxResults ?? 8),
        categoryAllowlist: ["person"]
      });
      onStatus("ready");
      return true;
    } catch (error) {
      detector = null;
      onStatus("failed", error);
      return false;
    }
  }
  function loop(now) {
    if (!running) return;
    if (video?.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
        now - lastRun >= Number(config.intervalMs ?? 450)) {
      lastRun = now;
      const timestamp = Math.max(now, lastTimestamp + 1);
      lastTimestamp = timestamp;
      try {
        const result = detector.detectForVideo(video, timestamp);
        const count = (result.detections || []).filter(detection =>
          (detection.categories || []).some(category => category.categoryName === "person")
        ).length;
        onCount(count);
      } catch (error) {
        onStatus("failed", error);
        stop();
      }
    }
    frameId = requestAnimationFrame(loop);
  }
  function start(videoElement, options = {}) {
    stop();
    video = videoElement;
    config = { ...config, ...options };
    if (!detector || !video) {
      onStatus("failed", new Error("Person detector or camera video is unavailable."));
      return false;
    }
    running = true;
    lastRun = 0;
    lastTimestamp = 0;
    frameId = requestAnimationFrame(loop);
    return true;
  }
  function stop() {
    running = false;
    if (frameId) cancelAnimationFrame(frameId);
    frameId = 0;
    video = null;
  }
  function dispose() {
    stop();
    detector?.close?.();
    detector = null;
  }
  return { load, start, stop, dispose, isReady: () => Boolean(detector) };
}
