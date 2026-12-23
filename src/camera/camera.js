export function createCamera({ onStatus = () => {} } = {}) {
  let stream = null;
  function attach(video) {
    if (!video || !stream) return;
    if (video.srcObject !== stream) video.srcObject = stream;
    video.play?.().catch(() => {});
  }

  async function requestStream(videoConstraints) {
    return navigator.mediaDevices.getUserMedia({ audio: false, video: videoConstraints });
  }

  async function start(settings = {}) {
    if (!navigator.mediaDevices?.getUserMedia) {
      onStatus("unsupported");
      throw new Error("getUserMedia is unavailable in this browser.");
    }
    if (!window.isSecureContext) {
      onStatus("denied");
      throw new Error("Camera access requires HTTPS or localhost.");
    }
    if (stream?.active) {
      document.querySelectorAll("video[data-camera]").forEach(attach);
      onStatus("ready");
      return stream;
    }

    onStatus("starting");
    const video = settings.camera ?? {};
    const preferred = {
      facingMode: { ideal: video.facingMode || "environment" },
      width: video.width || { ideal: 1280 },
      height: video.height || { ideal: 720 },
      frameRate: video.frameRate || { ideal: 24, max: 30 }
    };
    try {
      try {
        stream = await requestStream(preferred);
      } catch (firstError) {
        if (firstError?.name === "NotAllowedError" || firstError?.name === "SecurityError") throw firstError;
        stream = await requestStream({ facingMode: { ideal: video.facingMode || "environment" } });
      }
      stream.getVideoTracks().forEach(track => {
        track.addEventListener("ended", () => {
          if (stream?.getTracks().every(item => item.readyState === "ended")) {
            stream = null;
            onStatus("unavailable", new Error("Camera track ended."));
          }
        });
      });
      document.querySelectorAll("video[data-camera]").forEach(attach);
      onStatus("ready");
      return stream;
    } catch (error) {
      stream = null;
      onStatus(error?.name === "NotAllowedError" ? "denied" : "unavailable", error);
      throw error;
    }
  }

  function stop() {
    if (stream) stream.getTracks().forEach(track => track.stop());
    stream = null;
    document.querySelectorAll("video[data-camera]").forEach(video => {
      video.pause?.();
      video.srcObject = null;
    });
    onStatus("stopped");
  }

  function getStream() { return stream; }
  return {
    start, stop,
    attach: () => document.querySelectorAll("video[data-camera]").forEach(attach),
    getStream
  };
}
