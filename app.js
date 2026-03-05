/* ============================================================
   flashcard — Spaced Repetition App
   app.js
   ============================================================ */

/* ==================== DATA MODEL ==================== */

let db = {
  decks: [],
  cards: [],
  reviews: [] // { date, cardId, rating }
};

function loadDB() {
  try {
    const raw = localStorage.getItem('mnemonic_db');
    if (raw) db = JSON.parse(raw);
    db.decks   = db.decks   || [];
    db.cards   = db.cards   || [];
    db.reviews = db.reviews || [];
  } catch (e) {
    console.warn('DB load error', e);
  }
}

function saveDB() {
  localStorage.setItem('mnemonic_db', JSON.stringify(db));
}

function genId() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

/* ==================== SM-2 ALGORITHM ==================== */

/**
 * Simplified SM-2 scheduling.
 * @param {Object} card  - Card object with optional sched property
 * @param {number} quality - 0 = again, 3 = good, 5 = easy
 * @returns {{ interval, repetitions, easeFactor, dueDate }}
 */
function sm2(card, quality) {
  let { interval = 1, repetitions = 0, easeFactor = 2.5 } = card.sched || {};

  if (quality < 3) {
    // Failed — reset
    repetitions = 0;
    interval    = 1;
  } else {
    // Passed — advance
    if      (repetitions === 0) interval = 1;
    else if (repetitions === 1) interval = 6;
    else                        interval = Math.round(interval * easeFactor);
    repetitions++;
  }

  // Update ease factor
  easeFactor = Math.max(
    1.3,
    easeFactor + 0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02)
  );

  const dueDate = new Date();
  dueDate.setDate(dueDate.getDate() + interval);

  return { interval, repetitions, easeFactor, dueDate: dueDate.toISOString() };
}

/** Returns true if the card is due for review */
function isDue(card) {
  if (!card.sched || !card.sched.dueDate) return true;
  return new Date(card.sched.dueDate) <= new Date();
}

/** Preview the next intervals for a card without applying them */
function getNextIntervals(card) {
  return {
    again: sm2(card, 0).interval,
    good:  sm2(card, 3).interval,
    easy:  sm2(card, 5).interval
  };
}

/** Format an interval (days) into a human-readable string */
function fmtInterval(days) {
  if (days < 1)   return '<1d';
  if (days === 1) return '1d';
  if (days < 30)  return days + 'd';
  if (days < 365) return Math.round(days / 30) + 'mo';
  return Math.round(days / 365) + 'yr';
}

/* ==================== VIEWS ==================== */

let currentDeckId = null;

function showView(name) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));

  document.getElementById('view-' + name).classList.add('active');
  const navEl = document.getElementById('nav-' + name);
  if (navEl) navEl.classList.add('active');

  if (name === 'decks') renderDecks();
  if (name === 'stats') renderStats();
}

/* ==================== DECKS ==================== */

function renderDecks() {
  const grid = document.getElementById('deck-grid');

  if (db.decks.length === 0) {
    grid.innerHTML = `
      <div class="empty-state" style="grid-column:1/-1">
        <div class="empty-icon">📚</div>
        <p>No decks yet. Create your first deck to get started.</p>
      </div>`;
    return;
  }

  grid.innerHTML = db.decks.map(deck => {
    const cards = db.cards.filter(c => c.deckId === deck.id);
    const due   = cards.filter(isDue).length;

    return `
      <div class="deck-card" onclick="openDeckDetail('${deck.id}')">
        ${due > 0 ? `<span class="due-badge">${due} due</span>` : ''}
        <div class="deck-name">${esc(deck.name)}</div>
        <div class="deck-meta">
          <span>📇 ${cards.length} cards</span>
          ${deck.desc ? `<span>${esc(deck.desc)}</span>` : ''}
        </div>
        <div class="deck-actions" onclick="event.stopPropagation()">
          <button class="btn btn-primary btn-sm" onclick="startStudy('${deck.id}')">Study</button>
          <button class="btn btn-ghost btn-sm" onclick="openDeckDetail('${deck.id}')">Edit</button>
          <button class="btn btn-danger btn-sm" onclick="deleteDeck('${deck.id}')">✕</button>
        </div>
      </div>`;
  }).join('');
}

let editingDeckId = null;

function openCreateDeck() {
  editingDeckId = null;
  document.getElementById('modal-deck-title').textContent = 'New Deck';
  document.getElementById('input-deck-name').value = '';
  document.getElementById('input-deck-desc').value = '';
  openModal('modal-deck');
}

function saveDeck() {
  const name = document.getElementById('input-deck-name').value.trim();
  if (!name) return;
  const desc = document.getElementById('input-deck-desc').value.trim();

  if (editingDeckId) {
    const deck = db.decks.find(d => d.id === editingDeckId);
    if (deck) { deck.name = name; deck.desc = desc; }
  } else {
    db.decks.push({ id: genId(), name, desc, created: new Date().toISOString() });
  }

  saveDB();
  closeModal('modal-deck');
  renderDecks();
}

function deleteDeck(id) {
  if (!confirm('Delete this deck and all its cards?')) return;
  db.decks = db.decks.filter(d => d.id !== id);
  db.cards = db.cards.filter(c => c.deckId !== id);
  saveDB();
  renderDecks();
}

function openDeckDetail(deckId) {
  currentDeckId = deckId;
  const deck = db.decks.find(d => d.id === deckId);
  if (!deck) return;

  document.getElementById('detail-deck-name').textContent = deck.name;
  renderDeckDetail(deckId);
  showView('deck-detail');
}

function renderDeckDetail(deckId) {
  const cards   = db.cards.filter(c => c.deckId === deckId);
  const due     = cards.filter(isDue).length;
  const learned = cards.filter(c => c.sched && c.sched.repetitions > 0).length;

  // Mini stats row
  document.getElementById('deck-stats-row').innerHTML = [
    ['Total Cards', cards.length],
    ['Due Now',     due],
    ['Learned',     learned]
  ].map(([label, val]) => `
    <div class="stat-card" style="padding:12px 16px;min-width:120px">
      <div class="val" style="font-size:1.4rem">${val}</div>
      <div class="lbl">${label}</div>
    </div>`).join('');

  // Card list
  if (cards.length === 0) {
    document.getElementById('card-list').innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">🃏</div>
        <p>No cards in this deck. Add your first card!</p>
      </div>`;
    return;
  }

  document.getElementById('card-list').innerHTML = cards.map(card => {
    const tags   = (card.tags || []).map(t => `<span class="tag">${esc(t)}</span>`).join('');
    const dueStr = isDue(card)
      ? `<span style="color:var(--accent);font-size:0.7rem;font-family:monospace">DUE</span>`
      : `<span style="color:var(--text-muted);font-size:0.7rem;font-family:monospace">
           in ${fmtInterval(Math.round((new Date(card.sched.dueDate) - Date.now()) / 86400000))}
         </span>`;

    return `
      <div class="card-item">
        <div class="card-item-content">
          <div class="card-item-q">${esc(card.q)}</div>
          <div class="card-item-a" style="margin-top:4px">${esc(card.a)}</div>
          ${tags ? `<div style="margin-top:8px;display:flex;gap:4px;flex-wrap:wrap">${tags}</div>` : ''}
        </div>
        <div class="card-item-actions">
          ${dueStr}
          <button class="btn btn-ghost btn-sm" onclick="openEditCard('${card.id}')">✎</button>
          <button class="btn btn-danger btn-sm" onclick="deleteCard('${card.id}')">✕</button>
        </div>
      </div>`;
  }).join('');
}

/* ==================== CARDS ==================== */

let editingCardId = null;

function openAddCard() {
  editingCardId = null;
  document.getElementById('modal-card-title').textContent = 'Add Card';
  document.getElementById('input-card-q').value    = '';
  document.getElementById('input-card-a').value    = '';
  document.getElementById('input-card-tags').value = '';
  openModal('modal-card');
}

function openEditCard(cardId) {
  editingCardId = cardId;
  const card = db.cards.find(c => c.id === cardId);
  if (!card) return;

  document.getElementById('modal-card-title').textContent = 'Edit Card';
  document.getElementById('input-card-q').value    = card.q;
  document.getElementById('input-card-a').value    = card.a;
  document.getElementById('input-card-tags').value = (card.tags || []).join(', ');
  openModal('modal-card');
}

function saveCard() {
  const q = document.getElementById('input-card-q').value.trim();
  const a = document.getElementById('input-card-a').value.trim();
  if (!q || !a) return;

  const tags = document.getElementById('input-card-tags').value
    .split(',').map(t => t.trim()).filter(Boolean);

  if (editingCardId) {
    const card = db.cards.find(c => c.id === editingCardId);
    if (card) { card.q = q; card.a = a; card.tags = tags; }
  } else {
    db.cards.push({
      id: genId(),
      deckId: currentDeckId,
      q, a, tags,
      created: new Date().toISOString(),
      sched: null
    });
  }

  saveDB();
  closeModal('modal-card');
  renderDeckDetail(currentDeckId);
}

function deleteCard(id) {
  db.cards = db.cards.filter(c => c.id !== id);
  saveDB();
  renderDeckDetail(currentDeckId);
}

/* ==================== STUDY SESSION ==================== */

let studyQueue    = [];
let studyIndex    = 0;
let studyFlipped  = false;
let sessionStats  = { again: 0, good: 0, easy: 0 };

function startStudy(deckId) {
  currentDeckId = deckId;
  const cards = db.cards.filter(c => c.deckId === deckId && isDue(c));

  if (cards.length === 0) {
    showToast('No cards due in this deck! 🎉');
    return;
  }

  studyQueue   = [...cards];
  studyIndex   = 0;
  studyFlipped = false;
  sessionStats = { again: 0, good: 0, easy: 0 };

  document.getElementById('study-area').style.display    = '';
  document.getElementById('study-complete').style.display = 'none';

  showView('study');
  showStudyCard();
}

function showStudyCard() {
  if (studyIndex >= studyQueue.length) {
    finishStudy();
    return;
  }

  const card = studyQueue[studyIndex];
  studyFlipped = false;

  // Reset flip
  document.getElementById('flashcard-inner').classList.remove('flipped');
  document.getElementById('card-question').textContent = card.q;
  document.getElementById('card-answer').textContent   = card.a;

  // Tags on front face
  const tags = (card.tags || []).map(t => `<span class="tag">${esc(t)}</span>`).join('');
  document.getElementById('card-tags-front').innerHTML = tags;

  // Hide rating buttons until flipped
  document.getElementById('rating-buttons').style.display = 'none';
  document.getElementById('card-hint').style.display      = '';

  // Preview intervals
  const intervals = getNextIntervals(card);
  document.getElementById('interval-again').textContent = fmtInterval(intervals.again);
  document.getElementById('interval-good').textContent  = fmtInterval(intervals.good);
  document.getElementById('interval-easy').textContent  = fmtInterval(intervals.easy);

  // Progress bar
  const pct = (studyIndex / studyQueue.length) * 100;
  document.getElementById('study-progress').style.width  = pct + '%';
  document.getElementById('study-counter').textContent   = `${studyIndex + 1}/${studyQueue.length}`;
}

function flipCard() {
  if (studyFlipped) return;
  studyFlipped = true;
  document.getElementById('flashcard-inner').classList.add('flipped');
  document.getElementById('rating-buttons').style.display = 'flex';
  document.getElementById('card-hint').style.display      = 'none';
}

function rateCard(quality) {
  // First press flips; second press rates
  if (!studyFlipped) { flipCard(); return; }

  const card    = studyQueue[studyIndex];
  const newSched = sm2(card, quality);

  // Persist to db
  card.sched = newSched;
  const idx  = db.cards.findIndex(c => c.id === card.id);
  if (idx !== -1) db.cards[idx].sched = newSched;

  // Log review
  db.reviews.push({ date: new Date().toISOString(), cardId: card.id, rating: quality });

  // Tally session stats
  if      (quality === 0) { sessionStats.again++; }
  else if (quality === 3) { sessionStats.good++;  }
  else                    { sessionStats.easy++;  }

  // Re-insert failed cards later in the queue
  if (quality === 0) {
    const insertAt = Math.min(studyIndex + 3, studyQueue.length);
    studyQueue.splice(insertAt, 0, card);
  }

  saveDB();
  studyIndex++;
  showStudyCard();
}

function finishStudy() {
  document.getElementById('study-area').style.display    = 'none';
  document.getElementById('study-complete').style.display = '';

  document.getElementById('complete-again').textContent = sessionStats.again;
  document.getElementById('complete-good').textContent  = sessionStats.good;
  document.getElementById('complete-easy').textContent  = sessionStats.easy;
  document.getElementById('study-progress').style.width = '100%';
}

function exitStudy() {
  showView('decks');
}

/* ==================== STATISTICS ==================== */

function renderStats() {
  const totalCards   = db.cards.length;
  const totalDecks   = db.decks.length;
  const totalReviews = db.reviews.length;
  const today        = new Date().toDateString();
  const todayReviews = db.reviews.filter(r => new Date(r.date).toDateString() === today).length;
  const streak       = calcStreak();

  const recent    = db.reviews.slice(-200);
  const retention = recent.length > 0
    ? Math.round(recent.filter(r => r.rating >= 3).length / recent.length * 100)
    : 0;

  document.getElementById('global-stats').innerHTML = [
    ['🃏', totalCards,          'Total Cards'],
    ['📚', totalDecks,          'Decks'],
    ['📊', totalReviews,        'Total Reviews'],
    ['🔥', streak,              'Day Streak'],
    ['✅', retention + '%',    'Retention (last 200)'],
    ['📅', todayReviews,        "Today's Reviews"]
  ].map(([icon, val, label]) => `
    <div class="stat-card">
      <div class="val">${icon} ${val}</div>
      <div class="lbl">${label}</div>
    </div>`).join('');

  drawReviewsChart();
  drawRetentionChart();
}

function calcStreak() {
  const days = new Set(db.reviews.map(r => new Date(r.date).toDateString()));
  let streak  = 0;
  const d     = new Date();
  while (days.has(d.toDateString())) {
    streak++;
    d.setDate(d.getDate() - 1);
  }
  return streak;
}

function getCSSVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function drawReviewsChart() {
  const canvas = document.getElementById('chart-reviews');
  const ctx    = canvas.getContext('2d');
  canvas.width = canvas.offsetWidth || 800;

  const days   = [];
  const counts = [];

  for (let i = 13; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    days.push(d.toLocaleDateString('en', { month: 'short', day: 'numeric' }));
    counts.push(db.reviews.filter(r => new Date(r.date).toDateString() === d.toDateString()).length);
  }

  const max  = Math.max(...counts, 1);
  const w    = canvas.width;
  const h    = canvas.height;
  const barW = Math.floor((w - 60) / days.length) - 4;

  const accent = getCSSVar('--accent');
  const muted  = getCSSVar('--text-muted');

  ctx.clearRect(0, 0, w, h);

  days.forEach((day, i) => {
    const x    = 30 + i * ((w - 60) / days.length);
    const barH = (counts[i] / max) * (h - 30);
    const y    = h - 20 - barH;

    ctx.fillStyle = accent + '99';
    ctx.beginPath();
    ctx.roundRect(x, y, barW, barH, 3);
    ctx.fill();

    if (i % 2 === 0) {
      ctx.fillStyle  = muted;
      ctx.font       = '10px DM Mono, monospace';
      ctx.textAlign  = 'center';
      ctx.fillText(day, x + barW / 2, h - 4);
    }
  });
}

function drawRetentionChart() {
  const canvas = document.getElementById('chart-retention');
  const ctx    = canvas.getContext('2d');
  canvas.width = canvas.offsetWidth || 800;

  const accent  = getCSSVar('--accent');
  const accent2 = getCSSVar('--accent2');
  const green   = getCSSVar('--green');
  const text    = getCSSVar('--text');
  const muted   = getCSSVar('--text-muted');

  const decksWithData = db.decks.map(deck => {
    const cards   = db.cards.filter(c => c.deckId === deck.id);
    const reviews = db.reviews.filter(r => cards.some(c => c.id === r.cardId));
    const ret = reviews.length > 0
      ? Math.round(reviews.filter(r => r.rating >= 3).length / reviews.length * 100)
      : 0;
    return { name: deck.name, ret, count: cards.length };
  }).filter(d => d.count > 0);

  const w = canvas.width;
  const h = canvas.height;

  ctx.clearRect(0, 0, w, h);

  if (decksWithData.length === 0) {
    ctx.fillStyle  = muted;
    ctx.font       = '14px DM Sans';
    ctx.textAlign  = 'center';
    ctx.fillText('No data yet — complete a study session to see retention stats', w / 2, 60);
    return;
  }

  const barH   = Math.min(28, (h - 20) / decksWithData.length - 6);
  const colors = [accent, accent2, green];

  decksWithData.forEach((deck, i) => {
    const y      = 10 + i * (barH + 8);
    const maxBarW = w - 160;
    const barW   = (deck.ret / 100) * maxBarW;
    const color  = colors[i % colors.length];

    // Label
    ctx.fillStyle  = muted;
    ctx.font       = '11px DM Sans';
    ctx.textAlign  = 'right';
    ctx.fillText(deck.name.slice(0, 18), 100, y + barH / 2 + 4);

    // Background track
    ctx.fillStyle = color + '33';
    ctx.beginPath();
    ctx.roundRect(108, y, maxBarW, barH, 4);
    ctx.fill();

    // Filled bar
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(108, y, barW, barH, 4);
    ctx.fill();

    // Percentage label
    ctx.fillStyle  = text;
    ctx.font       = '11px DM Mono, monospace';
    ctx.textAlign  = 'left';
    ctx.fillText(deck.ret + '%', 115 + barW, y + barH / 2 + 4);
  });
}

/* ==================== IMPORT / EXPORT ==================== */

function exportAll() {
  const data = JSON.stringify(
    { decks: db.decks, cards: db.cards, exportDate: new Date().toISOString() },
    null, 2
  );
  const blob = new Blob([data], { type: 'application/json' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = 'mnemonic-export-' + new Date().toISOString().slice(0, 10) + '.json';
  a.click();
  URL.revokeObjectURL(url);
  showToast('Exported successfully!');
}

function importDecks(event) {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = e => {
    try {
      const data = JSON.parse(e.target.result);
      let imported = 0;

      const existingDeckIds = new Set(db.decks.map(d => d.id));
      (data.decks || []).forEach(deck => {
        if (!existingDeckIds.has(deck.id)) {
          db.decks.push(deck);
          imported++;
        }
      });

      const existingCardIds = new Set(db.cards.map(c => c.id));
      (data.cards || []).forEach(card => {
        if (!existingCardIds.has(card.id)) db.cards.push(card);
      });

      saveDB();
      renderDecks();
      showToast(`Imported ${imported} deck(s)!`);
    } catch (err) {
      showToast('Error: invalid JSON file');
    }
  };

  reader.readAsText(file);
  event.target.value = ''; // allow re-importing same file
}

/* ==================== MODALS ==================== */

function openModal(id) {
  document.getElementById(id).classList.add('open');
}

function closeModal(id) {
  document.getElementById(id).classList.remove('open');
}

// Close modal on overlay click
document.querySelectorAll('.modal-overlay').forEach(overlay => {
  overlay.addEventListener('click', e => {
    if (e.target === overlay) overlay.classList.remove('open');
  });
});

/* ==================== THEME ==================== */

function toggleTheme() {
  const html  = document.documentElement;
  const isDark = html.getAttribute('data-theme') === 'dark';
  const next  = isDark ? 'light' : 'dark';

  html.setAttribute('data-theme', next);
  document.getElementById('theme-icon').textContent  = isDark ? '☾' : '☀';
  document.getElementById('theme-label').textContent = isDark ? 'Dark mode' : 'Light mode';
  localStorage.setItem('mnemonic_theme', next);
}

/* ==================== KEYBOARD SHORTCUTS ==================== */

document.addEventListener('keydown', e => {
  const activeView = document.querySelector('.view.active')?.id;
  if (activeView !== 'view-study') return;
  if (document.querySelector('.modal-overlay.open')) return;

  switch (e.key) {
    case ' ':
    case 'Enter':
      e.preventDefault();
      flipCard();
      break;
    case '1':
      e.preventDefault();
      rateCard(0);
      break;
    case '2':
      e.preventDefault();
      rateCard(3);
      break;
    case '3':
      e.preventDefault();
      rateCard(5);
      break;
    case 'Escape':
      exitStudy();
      break;
  }
});

/* ==================== UTILITIES ==================== */

/** Escape HTML to prevent XSS */
function esc(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Show a temporary toast notification */
function showToast(msg) {
  const toast       = document.createElement('div');
  toast.className   = 'toast';
  toast.textContent = msg;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 2500);
}

/* ==================== SEED DATA ==================== */

function seedIfEmpty() {
  if (db.decks.length > 0) return;

  const deckId = genId();
  db.decks.push({
    id:      deckId,
    name:    'Demo: Japanese N5',
    desc:    'Basic vocabulary',
    created: new Date().toISOString()
  });

  const samples = [
    ['犬 (inu)',   'Dog',      ['N5', 'animals']],
    ['猫 (neko)',  'Cat',      ['N5', 'animals']],
    ['水 (mizu)',  'Water',    ['N5', 'nature']],
    ['火 (hi)',    'Fire',     ['N5', 'nature']],
    ['山 (yama)',  'Mountain', ['N5', 'nature']],
    ['川 (kawa)',  'River',    ['N5', 'nature']],
    ['空 (sora)',  'Sky',      ['N5', 'nature']],
    ['花 (hana)',  'Flower',   ['N5', 'nature']],
  ];

  samples.forEach(([q, a, tags]) => {
    db.cards.push({
      id:      genId(),
      deckId,
      q, a, tags,
      created: new Date().toISOString(),
      sched:   null
    });
  });

  saveDB();
}

/* ==================== INIT ==================== */

loadDB();

// Restore saved theme
const savedTheme = localStorage.getItem('mnemonic_theme') || 'dark';
document.documentElement.setAttribute('data-theme', savedTheme);
document.getElementById('theme-icon').textContent  = savedTheme === 'dark' ? '☀' : '☾';
document.getElementById('theme-label').textContent = savedTheme === 'dark' ? 'Light mode' : 'Dark mode';

seedIfEmpty();
renderDecks();
