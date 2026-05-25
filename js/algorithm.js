/**
 * ALGORITHM.JS — Natural Selection Engine for Matra Meru
 *
 * Implements Darwin's mechanism literally, not as metaphor:
 *   Population → Variation → Fitness Scoring → Selection → Survival
 *
 * The fitness function encodes the logic of colonial extraction:
 *   1. Frequency    — words repeated more survive (dominance through repetition)
 *   2. Etymology    — Latinate/Anglo-Saxon roots score higher than borrowed vocabulary
 *   3. Semantic load — words associated with power, control, movement, negation preferred
 *
 * The fitness function is not neutral. It was never neutral.
 */

// ============================================================
// ETYMOLOGY SCORING
// Words whose roots entered English through Latin, French (post-
// Norman), or Anglo-Saxon domination score higher. This encodes
// the linguistic hierarchy Empire enforced.
// ============================================================

const LATINATE_MARKERS = [
  'tion','sion','ment','ance','ence','ity','ous','ious','al','ial',
  'ic','ical','ive','ative','itive','able','ible','ate','ute','ude'
];

const BORROWED_MARKERS = [
  // Sanskrit-origin words in English
  'jungle','loot','thug','pundit','shampoo','bungalow','khaki',
  // Arabic-origin
  'algebra','algorithm','cipher','zero','sugar','cotton','coffee',
  // Indigenous/other
  'tobac','canoe','potato','tomato','chocolate','avocado'
];

// Words associated with power, control, movement, negation —
// Darwin's own lexicon of dominance
const HIGH_SEMANTIC_LOAD = new Set([
  'select','selected','selection','natural','survival','fittest','struggle',
  'exterminate','destroy','preservation','preserved','extinction','extinct',
  'dominant','dominate','inferior','superior','savage','civilised','civilized',
  'race','races','variation','variations','character','characters','species',
  'advance','progress','compete','competition','conquest','suppress','control',
  'power','force','nature','law','laws','rule','rules','govern','generation',
  'inherit','inherited','accumulate','modified','modification','perfect',
  'imperfect','remove','removed','blot','erase','silence','silenced',
  'fallen','fall','descend','descent','origin','original','primitive',
  'evolved','evolve','evolution','order','ordered','chaos','wild'
]);

const LOW_SEMANTIC_LOAD = new Set([
  'the','a','an','of','and','or','but','in','on','at','to','for',
  'with','by','from','up','about','into','through','during','before',
  'after','is','are','was','were','be','been','being','have','has',
  'had','do','does','did','will','would','could','should','may','might',
  'it','its','this','that','these','those','he','she','they','we',
  'his','her','their','our','my','your','as','if','so','than'
]);

/**
 * Compute etymology score (0–1)
 * Higher = more Latinate/Anglo-Saxon (colonial linguistic dominance)
 */
function etymologyScore(word) {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (w.length < 3) return 0.3;

  // Check if it's a known borrowed word (scores low — these are the suppressed)
  for (const marker of BORROWED_MARKERS) {
    if (w.includes(marker)) return 0.1;
  }

  // Count Latinate suffixes
  let latinCount = 0;
  for (const marker of LATINATE_MARKERS) {
    if (w.endsWith(marker)) latinCount++;
  }
  if (latinCount > 0) return Math.min(0.9, 0.5 + latinCount * 0.2);

  // Anglo-Saxon base words (short, Germanic)
  if (w.length <= 4) return 0.7;

  return 0.4; // default mid-range
}

/**
 * Compute frequency score (0–1)
 * Words appearing more often in the page score higher
 */
function frequencyScore(word, allWords) {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  const count = allWords.filter(wrd =>
    wrd.t.toLowerCase().replace(/[^a-z]/g, '') === w
  ).length;
  // Normalize: 1 occurrence = 0.2, 3+ = 0.8, cap at 1.0
  return Math.min(1.0, count * 0.25);
}

/**
 * Compute semantic load score (0–1)
 */
function semanticScore(word) {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (HIGH_SEMANTIC_LOAD.has(w)) return 0.9;
  if (LOW_SEMANTIC_LOAD.has(w)) return 0.1;
  // Mid-range for everything else, slightly boosted by length
  return Math.min(0.7, 0.3 + w.length * 0.025);
}

/**
 * Compute composite fitness score for a single word
 * Weights encode the colonial logic explicitly
 */
function fitnessScore(wordObj, allWords) {
  const freq = frequencyScore(wordObj.t, allWords);
  const etym = etymologyScore(wordObj.t);
  const sem  = semanticScore(wordObj.t);

  // Weighted composite — frequency and etymology dominate
  // This is the extractive logic: repetition and origin determine survival
  return (freq * 0.35) + (etym * 0.35) + (sem * 0.30);
}

// ============================================================
// NATURAL SELECTION ENGINE
// ============================================================

/**
 * Run one generation of selection.
 * Each word's survival is probabilistic — fitness biases toward
 * survival but does not guarantee it. This produces variation
 * across runs even with identical input.
 *
 * selectionPressure (0–1): higher = stricter culling each generation
 */
function runGeneration(population, selectionPressure = 0.4) {
  return population.map(individual => {
    if (!individual.alive) return individual;

    const survivalProbability = individual.fitness * (1 - selectionPressure)
      + (1 - individual.fitness) * selectionPressure * 0.1;

    // Stochastic survival — this is what produces different poems each run
    return {
      ...individual,
      alive: Math.random() < survivalProbability
    };
  });
}

/**
 * Main entry point.
 * Runs the full natural selection process on a page's words.
 *
 * Returns:
 *   survivors   — array of surviving word objects (with original index)
 *   generations — array of generation snapshots for animation
 *   poem        — the surviving words in original sequential order
 */
function runNaturalSelection(pageWords, options = {}) {
  const {
    targetSurvivalRate = 0.18,  // aim for ~18% of words surviving
    maxGenerations     = 8,     // Darwin's "endless forms" — allow drift
    selectionPressure  = 0.42,  // how ruthless each cull is
    onGeneration       = null   // callback(generationIndex, population)
  } = options;

  // Initialise population — every word begins alive
  let population = pageWords.map((word, index) => ({
    ...word,
    index,
    alive: true,
    fitness: fitnessScore(word, pageWords)
  }));

  const generations = [population.map(p => ({ ...p }))]; // snapshot gen 0
  let generation = 0;

  // Run until we reach target survival rate or max generations
  while (generation < maxGenerations) {
    const aliveCount = population.filter(p => p.alive).length;
    const currentRate = aliveCount / population.length;

    if (currentRate <= targetSurvivalRate && aliveCount >= 4) break;

    population = runGeneration(population, selectionPressure);
    generation++;

    // Snapshot for animation
    generations.push(population.map(p => ({ ...p })));

    if (onGeneration) onGeneration(generation, population);
  }

  // Ensure minimum 4 survivors — if selection was too aggressive,
  // revive highest-fitness casualties
  let survivors = population.filter(p => p.alive);
  if (survivors.length < 4) {
    const dead = population
      .filter(p => !p.alive)
      .sort((a, b) => b.fitness - a.fitness);
    while (survivors.length < 4 && dead.length > 0) {
      const revived = dead.shift();
      revived.alive = true;
      survivors.push(revived);
    }
    // Re-sort by original index
    survivors.sort((a, b) => a.index - b.index);
    population = population.map(p => ({
      ...p,
      alive: survivors.some(s => s.index === p.index)
    }));
  }

  // Survivors in original sequential order = the poem
  const poem = population
    .filter(p => p.alive)
    .sort((a, b) => a.index - b.index)
    .map(p => p.t);

  return {
    population,   // final state with alive/dead
    generations,  // all snapshots for animation
    poem,         // string array of surviving words in order
    generationCount: generation,
    survivalRate: (population.filter(p => p.alive).length / population.length).toFixed(2)
  };
}
