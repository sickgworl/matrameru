/**
 * APP.JS — Main controller for Matra Meru
 *
 * Orchestrates: camera → page detection → algorithm → renderer → poem panel
 */

// ============================================================
// STATE
// ============================================================

const State = {
  mode:        'splash',   // splash | scanning | generating | poem
  currentPage: null,       // page object from PAGES
  lastResult:  null,       // last runNaturalSelection() result
  scanLoop:    null,       // interval for scanning state
};

// ============================================================
// INIT
// ============================================================

async function enterAR() {
  const splash  = document.getElementById('splash');
  const arView  = document.getElementById('ar-view');
  const video   = document.getElementById('camera-feed');
  const canvas  = document.getElementById('ar-canvas');

  // Fade splash
  splash.classList.add('fade-out');
  setTimeout(() => splash.style.display = 'none', 800);

  // Show AR view
  arView.classList.remove('hidden');
  State.mode = 'scanning';

  // Init renderer
  Renderer.init(canvas, video);

  // Start camera
  const cameraOk = await AR.startCamera(video);
  if (!cameraOk) {
    setStatus('camera access required — please allow camera use');
    return;
  }

  setStatus('scanning for marked page...');
  document.getElementById('ar-view').classList.add('scanning');

  // Draw scan UI continuously while waiting
  startScanLoop();

  // Attempt Mind AR initialisation
  // In production: replace 'targets/targets.mind' with your compiled target file
  // and update the pageIdMap to match your target order
  const pageIdMap = {
    0: 'darwin-origin-ch1',
    1: 'alice-ch1'
    // Add more as you compile more targets
  };

  AR.initImageTracking('targets/targets.mind', pageIdMap, {
    onFound: (pageId) => {
      const page = getPageById(pageId);
      if (page) {
        stopScanLoop();
        triggerGeneration(page);
      }
    },
    onLost: () => {
      if (State.mode === 'scanning') {
        startScanLoop();
      }
    }
  });
}

// ============================================================
// SCAN LOOP
// ============================================================

function startScanLoop() {
  if (State.scanLoop) return;
  State.scanLoop = setInterval(() => {
    Renderer.drawScanUI();
  }, 50);
}

function stopScanLoop() {
  if (State.scanLoop) {
    clearInterval(State.scanLoop);
    State.scanLoop = null;
  }
  Renderer.clear();
}

// ============================================================
// GENERATION
// ============================================================

/**
 * Triggered when a page is identified (via AR tracking or manual selection)
 */
function triggerGeneration(page) {
  if (State.mode === 'generating') return;
  State.mode = 'scanning'; // will be updated below

  State.currentPage = page;
  setStatus(`${page.book} · running selection...`);

  // Show generation progress indicator
  showGenIndicator(true);

  // Run the algorithm
  // onGeneration callback updates the progress bar
  const result = runNaturalSelection(page.words, {
    targetSurvivalRate: 0.18,
    maxGenerations: 8,
    selectionPressure: 0.42,
    onGeneration: (genIndex, population) => {
      const progress = (genIndex / 8) * 100;
      updateGenProgress(progress, `generation ${genIndex}`);
    }
  });

  State.lastResult = result;
  State.mode = 'generating';

  // Animate the blackout across generations
  const pageRect = Renderer.getFullScreenPageRect();

  Renderer.animateGeneration(page.words, result, pageRect, () => {
    // Animation complete — draw final state
    Renderer.drawFinalPoem(page.words, result.population, pageRect);
    showGenIndicator(false);
    State.mode = 'poem';
    showPoemPanel(page, result);
  });

  // Update progress bar in sync with animation
  result.generations.forEach((_, i) => {
    setTimeout(() => {
      updateGenProgress((i / result.generationCount) * 100, `generation ${i}`);
    }, i * 420);
  });
}

// ============================================================
// MANUAL SCAN
// ============================================================

/**
 * Manual scan — user taps the scan button.
 * Asks user to select which page they're looking at,
 * then runs the generation.
 */
function manualScan() {
  if (State.mode === 'generating') return;
  // If only one page is loaded, go straight to it
  const pages = getAllPages();
  if (pages.length === 1) {
    triggerGeneration(pages[0]);
  } else {
    openPageSelector();
  }
}

// ============================================================
// PAGE SELECTOR
// ============================================================

function openPageSelector() {
  const selector = document.getElementById('page-selector');
  const list     = document.getElementById('page-list');

  list.innerHTML = '';
  getAllPages().forEach(page => {
    const item = document.createElement('div');
    item.className = 'page-item';
    item.innerHTML = `
      <div class="page-item-book">${page.author}</div>
      <div class="page-item-title">${page.book}</div>
      <div class="page-item-meta">${page.pageRef}</div>
    `;
    item.onclick = () => {
      closePageSelector();
      triggerGeneration(page);
    };
    list.appendChild(item);
  });

  selector.classList.remove('hidden');
}

function closePageSelector() {
  document.getElementById('page-selector').classList.add('hidden');
}

// ============================================================
// POEM PANEL
// ============================================================

function showPoemPanel(page, result) {
  const panel    = document.getElementById('poem-panel');
  const title    = document.getElementById('poem-book-title');
  const textEl   = document.getElementById('poem-text-display');
  const metaEl   = document.getElementById('poem-meta');

  title.textContent = `${page.book} · ${page.pageRef}`;

  // Render the poem with redacted context
  // Show the full page text with survivors revealed
  const allWords = page.words;
  const survivors = new Set(
    result.population
      .filter(p => p.alive)
      .map(p => p.index)
  );

  // Build poem display — full page text with blackouts
  const tokens = allWords.map((word, i) => {
    if (survivors.has(i)) {
      return `<span class="survived">${escapeHtml(word.t)}</span>`;
    } else {
      // Black bar the same approximate width as the word
      const len = word.t.length;
      const bar = '█'.repeat(Math.max(1, Math.round(len * 0.8)));
      return `<span class="redacted">${bar}</span>`;
    }
  });
  textEl.innerHTML = tokens.join(' ');

  // Meta information
  metaEl.innerHTML = [
    `${result.generationCount} generations`,
    `${(result.survivalRate * 100).toFixed(0)}% survived`,
    page.bannedNote ? `banned: ${page.bannedNote}` : ''
  ].filter(Boolean).join(' · ');

  panel.classList.remove('hidden');
}

function closePoemPanel() {
  document.getElementById('poem-panel').classList.add('hidden');
  Renderer.clear();
  State.mode = 'scanning';
  setStatus('scanning for marked page...');
  startScanLoop();
}

function regeneratePoem() {
  if (!State.currentPage) return;
  document.getElementById('poem-panel').classList.add('hidden');
  triggerGeneration(State.currentPage);
}

function sharePoem() {
  if (!State.lastResult) return;
  const poem = State.lastResult.poem.join(' ');
  const page = State.currentPage;
  const shareText = `"${poem}"\n\n— generated from ${page.book} by the Matra Meru algorithm\nOrigin of Silence AR installation`;

  if (navigator.share) {
    navigator.share({ text: shareText }).catch(() => {
      copyToClipboard(shareText);
    });
  } else {
    copyToClipboard(shareText);
  }
}

function copyToClipboard(text) {
  navigator.clipboard.writeText(text).then(() => {
    setStatus('poem copied to clipboard');
    setTimeout(() => setStatus(''), 2000);
  });
}

// ============================================================
// GEN INDICATOR
// ============================================================

function showGenIndicator(show) {
  const el = document.getElementById('gen-indicator');
  if (show) el.classList.remove('hidden');
  else      el.classList.add('hidden');
}

function updateGenProgress(percent, label) {
  document.getElementById('gen-fill').style.width = percent + '%';
  document.getElementById('gen-label').textContent = label;
}

// ============================================================
// UTILS
// ============================================================

function setStatus(text) {
  document.getElementById('hud-status').textContent = text;
}

function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
