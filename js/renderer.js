/**
 * RENDERER.JS — AR Canvas Overlay for Matra Meru
 *
 * Draws the blackout poem over the live camera feed.
 * Takes the natural selection result and maps surviving/dead
 * word positions onto the canvas at the correct screen coordinates.
 *
 * Two rendering modes:
 *   1. FULL OVERLAY — covers entire camera feed with blackout,
 *      surviving words punched out as illuminated text
 *   2. WORD-LEVEL — individual word bounding boxes blacked out,
 *      surviving words left visible (requires calibrated positions)
 */

const Renderer = (() => {

  let canvas, ctx, videoEl;
  let currentPage = null;
  let currentResult = null;
  let animating = false;
  let animFrame = null;

  // Overlay appearance
  const OVERLAY_ALPHA   = 0.88;  // how opaque the blackout is
  const REDACTION_COLOR = '#0a0805';
  const PAPER_COLOR     = '#f2ede3';
  const ACCENT_COLOR    = '#8b1a1a';

  function init(canvasEl, videoElement) {
    canvas = canvasEl;
    ctx    = canvasEl.getContext('2d');
    videoEl = videoElement;
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);
  }

  function resizeCanvas() {
    if (!canvas) return;
    canvas.width  = canvas.offsetWidth  * window.devicePixelRatio;
    canvas.height = canvas.offsetHeight * window.devicePixelRatio;
    ctx.scale(window.devicePixelRatio, window.devicePixelRatio);
  }

  /**
   * Clear the canvas entirely
   */
  function clear() {
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }

  /**
   * Draw scanning UI — corner brackets and sweep line
   * Called continuously while scanning for a page
   */
  function drawScanUI() {
    if (!ctx) return;
    const W = canvas.offsetWidth;
    const H = canvas.offsetHeight;

    ctx.clearRect(0, 0, W, H);

    const margin = W * 0.10;
    const top    = H * 0.25;
    const bottom = H * 0.75;
    const cornerSize = 24;
    const lineW = 1.2;

    ctx.strokeStyle = ACCENT_COLOR;
    ctx.lineWidth   = lineW;
    ctx.globalAlpha = 0.65;

    // Top-left
    ctx.beginPath(); ctx.moveTo(margin, top + cornerSize); ctx.lineTo(margin, top); ctx.lineTo(margin + cornerSize, top); ctx.stroke();
    // Top-right
    ctx.beginPath(); ctx.moveTo(W - margin - cornerSize, top); ctx.lineTo(W - margin, top); ctx.lineTo(W - margin, top + cornerSize); ctx.stroke();
    // Bottom-left
    ctx.beginPath(); ctx.moveTo(margin, bottom - cornerSize); ctx.lineTo(margin, bottom); ctx.lineTo(margin + cornerSize, bottom); ctx.stroke();
    // Bottom-right
    ctx.beginPath(); ctx.moveTo(W - margin - cornerSize, bottom); ctx.lineTo(W - margin, bottom); ctx.lineTo(W - margin, bottom - cornerSize); ctx.stroke();

    ctx.globalAlpha = 1;
  }

  /**
   * Animate the blackout generation process.
   * Shows generations being culled visually — words disappearing
   * across multiple frames to make selection pressure visible.
   *
   * pageWords: array of word objects with normalized positions
   * result: output from runNaturalSelection()
   * pageRect: {x, y, w, h} in screen pixels where the page appears
   */
  function animateGeneration(pageWords, result, pageRect, onComplete) {
    if (animFrame) cancelAnimationFrame(animFrame);
    animating = true;

    const { generations } = result;
    let genIndex = 0;
    const FRAME_DURATION = 420; // ms per generation
    let lastTime = 0;

    function renderGeneration(population) {
      const W = canvas.offsetWidth;
      const H = canvas.offsetHeight;
      ctx.clearRect(0, 0, W, H);

      // Full page dark overlay
      ctx.fillStyle = REDACTION_COLOR;
      ctx.globalAlpha = OVERLAY_ALPHA;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;

      // For each word, punch out if alive
      population.forEach((individual, i) => {
        const word = pageWords[i];
        if (!word) return;

        const rect = normalizedToScreen(word, pageRect, W, H);

        if (individual.alive) {
          // Punch out surviving words — clear the blackout to reveal text
          ctx.clearRect(rect.x - 2, rect.y - 2, rect.w + 4, rect.h + 4);

          // Draw subtle highlight around surviving words
          ctx.strokeStyle = PAPER_COLOR;
          ctx.lineWidth   = 0.3;
          ctx.globalAlpha = 0.3;
          ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
          ctx.globalAlpha = 1;
        }
      });

      // Generation indicator text
      ctx.font = `10px 'Courier Prime', monospace`;
      ctx.fillStyle = PAPER_COLOR;
      ctx.globalAlpha = 0.35;
      ctx.fillText(`generation ${genIndex}`, 16, H - 80);
      ctx.globalAlpha = 1;
    }

    function tick(timestamp) {
      if (!animating) return;
      if (timestamp - lastTime > FRAME_DURATION) {
        if (genIndex < generations.length) {
          renderGeneration(generations[genIndex]);
          genIndex++;
          lastTime = timestamp;
        } else {
          animating = false;
          if (onComplete) onComplete();
          return;
        }
      }
      animFrame = requestAnimationFrame(tick);
    }

    animFrame = requestAnimationFrame(tick);
  }

  /**
   * Draw the final stable blackout state —
   * all non-survivors blacked out, survivors illuminated.
   * Called after animation completes or for instant render.
   */
  function drawFinalPoem(pageWords, population, pageRect) {
    const W = canvas.offsetWidth;
    const H = canvas.offsetHeight;
    ctx.clearRect(0, 0, W, H);

    // Full page blackout
    ctx.fillStyle = REDACTION_COLOR;
    ctx.globalAlpha = OVERLAY_ALPHA;
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;

    // Punch out survivors
    population.forEach((individual, i) => {
      const word = pageWords[i];
      if (!word) return;

      const rect = normalizedToScreen(word, pageRect, W, H);

      if (individual.alive) {
        ctx.clearRect(rect.x - 3, rect.y - 3, rect.w + 6, rect.h + 6);

        // Very faint warm glow around surviving words
        ctx.shadowColor  = PAPER_COLOR;
        ctx.shadowBlur   = 4;
        ctx.strokeStyle  = PAPER_COLOR;
        ctx.lineWidth    = 0.2;
        ctx.globalAlpha  = 0.2;
        ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
        ctx.shadowBlur   = 0;
        ctx.globalAlpha  = 1;
      }
    });
  }

  /**
   * Convert normalized word position (0–1 fractions of page size)
   * to actual screen pixel coordinates.
   *
   * pageRect describes where the page lives in the camera view.
   * For the full-screen mode, pageRect = {x:0, y:0, w:W, h:H}
   */
  function normalizedToScreen(word, pageRect, screenW, screenH) {
    return {
      x: pageRect.x + word.x * pageRect.w,
      y: pageRect.y + word.y * pageRect.h,
      w: word.w * pageRect.w,
      h: word.h * pageRect.h
    };
  }

  /**
   * Full-screen page rect — used when no AR tracking,
   * assuming the book fills most of the camera view
   */
  function getFullScreenPageRect() {
    const W = canvas.offsetWidth;
    const H = canvas.offsetHeight;
    const margin = W * 0.06;
    return {
      x: margin,
      y: H * 0.08,
      w: W - margin * 2,
      h: H * 0.84
    };
  }

  return {
    init,
    clear,
    drawScanUI,
    animateGeneration,
    drawFinalPoem,
    getFullScreenPageRect,
    normalizedToScreen,
    stopAnimation: () => {
      animating = false;
      if (animFrame) cancelAnimationFrame(animFrame);
    }
  };

})();
