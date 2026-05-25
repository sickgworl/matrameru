/**
 * AR.JS — Camera access and image tracking for Matra Meru
 *
 * Handles:
 *   - getUserMedia camera access (rear camera, mobile-optimised)
 *   - Mind AR image tracking integration point
 *   - Fallback frame capture for manual scan mode
 *
 * Mind AR integration:
 *   Mind AR (https://hiukim.github.io/mind-ar-js-doc/) is loaded
 *   via CDN in production. This file provides the integration
 *   wrapper. Your painted image targets are registered as .mind
 *   files compiled from your target images.
 *
 * To compile your target images:
 *   npx mind-ar-js-cli compile --input targets/ --output targets.mind
 *   (requires: npm install -g mind-ar-js-cli)
 */

const AR = (() => {

  let stream = null;
  let videoEl = null;
  let trackingActive = false;
  let currentTargetId = null;
  let onTargetFound = null;
  let onTargetLost  = null;

  // Mind AR instance (initialised if library is loaded)
  let mindAR = null;

  /**
   * Start rear camera stream
   */
  async function startCamera(videoElement) {
    videoEl = videoElement;

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width:  { ideal: 1920 },
          height: { ideal: 1080 }
        },
        audio: false
      });

      videoEl.srcObject = stream;
      await new Promise(resolve => {
        videoEl.onloadedmetadata = resolve;
      });
      videoEl.play();

      return true;
    } catch (err) {
      console.error('Camera access failed:', err);
      return false;
    }
  }

  /**
   * Stop camera stream
   */
  function stopCamera() {
    if (stream) {
      stream.getTracks().forEach(t => t.stop());
      stream = null;
    }
  }

  /**
   * Initialise Mind AR image tracking.
   *
   * targetSrc: path to your compiled .mind file
   *            (compiled from your painted image targets)
   * pageIdMap: maps Mind AR target index → page ID
   *            e.g. { 0: 'darwin-origin-ch1', 1: 'alice-ch1' }
   *
   * Mind AR CDN must be loaded: 
   *   <script src="https://cdn.jsdelivr.net/npm/mind-ar@1.2.5/dist/mindar-image.prod.js"></script>
   */
  function initImageTracking(targetSrc, pageIdMap, callbacks = {}) {
    onTargetFound = callbacks.onFound || null;
    onTargetLost  = callbacks.onLost  || null;

    // Check if Mind AR is available
    if (typeof window.MINDAR === 'undefined' && typeof window.MindARThree === 'undefined') {
      console.warn('Mind AR not loaded. Using manual scan mode only.');
      return false;
    }

    try {
      // Mind AR non-Three.js approach for pure canvas overlay
      // Using the MindAR image tracking core directly
      const controller = new window.MINDAR.IMAGE.Controller({
        inputWidth:  videoEl.videoWidth  || 640,
        inputHeight: videoEl.videoHeight || 480,
        onUpdate: (data) => {
          if (data.type === 'processDone') {
            // data.targetIndex — which target was found (-1 if none)
            if (data.targetIndex >= 0) {
              const pageId = pageIdMap[data.targetIndex];
              if (pageId && pageId !== currentTargetId) {
                currentTargetId = pageId;
                if (onTargetFound) onTargetFound(pageId, data.transform);
              }
            } else {
              if (currentTargetId) {
                const lost = currentTargetId;
                currentTargetId = null;
                if (onTargetLost) onTargetLost(lost);
              }
            }
          }
        }
      });

      // Load target file
      controller.addImageTargets(targetSrc).then(() => {
        controller.dummyRun(videoEl);
        trackingActive = true;
        mindAR = controller;

        // Process frames
        const processFrame = async () => {
          if (!trackingActive) return;
          await controller.processVideo(videoEl);
          requestAnimationFrame(processFrame);
        };
        requestAnimationFrame(processFrame);
      });

      return true;
    } catch (err) {
      console.error('Mind AR init failed:', err);
      return false;
    }
  }

  /**
   * Capture current video frame as ImageData for OCR fallback.
   * Used in manual scan mode.
   */
  function captureFrame() {
    if (!videoEl || !videoEl.videoWidth) return null;

    const offscreen = document.createElement('canvas');
    offscreen.width  = videoEl.videoWidth;
    offscreen.height = videoEl.videoHeight;
    const offCtx = offscreen.getContext('2d');
    offCtx.drawImage(videoEl, 0, 0);
    return offscreen.toDataURL('image/jpeg', 0.85);
  }

  /**
   * Stop all tracking
   */
  function stopTracking() {
    trackingActive = false;
    if (mindAR) {
      try { mindAR.stopProcessVideo(); } catch(e) {}
      mindAR = null;
    }
  }

  return {
    startCamera,
    stopCamera,
    initImageTracking,
    captureFrame,
    stopTracking,
    isTracking: () => trackingActive,
    getCurrentTarget: () => currentTargetId
  };

})();
