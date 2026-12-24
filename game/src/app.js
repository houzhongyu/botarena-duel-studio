// BotArena Duel Studio main controller: 5 live screens (Arena, Replay, Leaderboard,
// Version Comparison, Developer) all driven directly by the deterministic sealed-bid engine.

import { BOT_INTERFACE_SPEC, BUILTIN_BOTS, createBotStrategy } from './bots.js';
import { drawComparisonDeltaCanvas, drawScoreTrajectoryCanvas } from './charts.js';
import { ORDER_COUNT, runSwappedSeatDuel, START_CAPACITY, TIE_BREAK_RULE, UNIT_COST } from './engine.js';
import { exportDuelLogJson, importDuelLogJson, verifyDeterministicLogHash } from './replayLog.js';
import { compareBotVersions, runRoundRobinLeaderboard } from './tournament.js';

export class BotArenaApp {
  constructor() {
    this.bots = [...BUILTIN_BOTS];
    this.activeView = 'arena'; // arena | replay | leaderboard | compare | developer
    this.seed = 4201;
    this.botAId = 'taktik-v2';
    this.botBId = 'sprint';
    this.currentStep = 17; // 1..60 (1..30 Leg 1, 31..60 Leg 2)
    this.playing = false;
    this.playTimer = null;

    this.compareXId = 'taktik-v1';
    this.compareYId = 'taktik-v2';
    this.compareSeeds = [4201, 4202, 4203];
    this.leaderboardSeeds = [4201, 4202, 4203, 4204];

    this.currentDuel = null;
    this.importedNotice = '';
    this.duelHistory = [];

    this.applyQueryParams();
    this.runCurrentDuel(false);
    this.bindGlobalNav();
    this.renderAll();

    // Expose safe QA handle on window for headless verification.
    window.__botArena = this;
  }

  applyQueryParams() {
    const p = new URLSearchParams(window.location.search);
    const v = p.get('view');
    if (['arena', 'replay', 'leaderboard', 'compare', 'developer'].includes(v)) this.activeView = v;
    if (p.get('botA') && this.findBot(p.get('botA'))) this.botAId = p.get('botA');
    if (p.get('botB') && this.findBot(p.get('botB'))) this.botBId = p.get('botB');
    if (p.get('botX') && this.findBot(p.get('botX'))) this.compareXId = p.get('botX');
    if (p.get('botY') && this.findBot(p.get('botY'))) this.compareYId = p.get('botY');
    if (p.get('seed')) {
      const s = Number(p.get('seed'));
      if (Number.isInteger(s) && s > 0) {
        this.seed = s;
        this.compareSeeds = [s, s + 1, s + 2];
        this.leaderboardSeeds = [s, s + 1, s + 2, s + 3];
      }
    }
    if (p.get('step')) {
      const st = Number(p.get('step'));
      if (Number.isInteger(st) && st >= 1 && st <= 60) this.currentStep = st;
    }
  }

  findBot(id) {
    return this.bots.find((b) => b.id === id) ?? this.bots[0];
  }

  runCurrentDuel(resetStep = false) {
    const botA = this.findBot(this.botAId);
    const botB = this.findBot(this.botBId);
    this.currentDuel = runSwappedSeatDuel(botA, botB, this.seed);
    this.importedNotice = '';
    if (resetStep) this.currentStep = 1;
    // Track recent finished duels for quick Replay reopening.
    const key = `${this.currentDuel.seed}:${botA.id}:${botB.id}`;
    if (!this.duelHistory.some((h) => h.key === key)) {
      this.duelHistory.unshift({
        key,
        seed: this.currentDuel.seed,
        botAId: botA.id,
        botBId: botB.id,
        label: `${botA.name} vs ${botB.name} · Seed ${this.currentDuel.seed}`,
        hash: this.currentDuel.logHash,
        score: `${this.currentDuel.totals.botA}–${this.currentDuel.totals.botB}`,
      });
      if (this.duelHistory.length > 8) this.duelHistory.pop();
    }
  }

  setView(view) {
    this.stopAutoPlay();
    this.activeView = view;
    this.renderAll();
  }

  stepTo(nextStep) {
    this.currentStep = Math.max(1, Math.min(60, nextStep));
    this.renderAll();
  }

  togglePlay() {
    if (this.playing) {
      this.stopAutoPlay();
    } else {
      if (this.currentStep >= 60) this.currentStep = 1;
      this.playing = true;
      this.playTimer = setInterval(() => {
        if (this.currentStep >= 60) {
          this.stopAutoPlay();
          return;
        }
        this.currentStep++;
        this.renderAll();
      }, 420);
      this.renderAll();
    }
  }

  stopAutoPlay() {
    this.playing = false;
    if (this.playTimer) {
      clearInterval(this.playTimer);
      this.playTimer = null;
    }
  }

  bindGlobalNav() {
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.addEventListener('click', () => this.setView(btn.dataset.view));
    });
  }

  getActiveStepData() {
    const legIdx = this.currentStep <= 30 ? 0 : 1;
    const orderIdx = (this.currentStep - 1) % 30;
    const leg = this.currentDuel.legs[legIdx];
    const step = leg.steps[orderIdx];
    const cumA = legIdx === 0 ? step.scoreAfter1 : this.currentDuel.legs[0].score1 + step.scoreAfter2;
    const cumB = legIdx === 0 ? step.scoreAfter2 : this.currentDuel.legs[0].score2 + step.scoreAfter1;
    return { legIdx, orderIdx, leg, step, cumA, cumB };
  }

  renderAll() {
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === this.activeView);
    });
    const host = document.getElementById('screenRoot');
    if (!host) return;
    if (this.activeView === 'arena') renderArenaScreen(host, this);
    else if (this.activeView === 'replay') renderReplayScreen(host, this);
    else if (this.activeView === 'leaderboard') renderLeaderboardScreen(host, this);
    else if (this.activeView === 'compare') renderCompareScreen(host, this);
    else renderDeveloperScreen(host, this);
  }
}

function renderCapacityBar(remaining, total = START_CAPACITY, color = '#2563eb') {
  const pct = Math.round((remaining / total) * 100);
  return `
    <div class="cap-meter">
      <div class="cap-label"><span>CAPACITY LEFT</span><strong>${remaining} / ${total} units</strong></div>
      <div class="cap-track"><div class="cap-fill" style="width:${pct}%;background:${color}"></div></div>
    </div>
  `;
}

function formatBidBadge(bid, status) {
  if (status === 'PASS') return `<span class="bid-pill bid-pass">PASS</span>`;
  if (status === 'VALID') return `<span class="bid-pill bid-valid">BID ${bid}</span>`;
  return `<span class="bid-pill bid-invalid">${bid} (${status.replace('INVALID_', '')})</span>`;
}

export function renderArenaScreen(root, app) {
  const duel = app.currentDuel;
  const { legIdx, leg, step, cumA, cumB } = app.getActiveStepData();
  const botA = app.findBot(duel.botA.id);
  const botB = app.findBot(duel.botB.id);
  const seat1IsA = legIdx === 0;
  const bidA = seat1IsA ? step.bid1 : step.bid2;
  const bidB = seat1IsA ? step.bid2 : step.bid1;
  const statusA = seat1IsA ? step.status1 : step.status2;
  const statusB = seat1IsA ? step.status2 : step.status1;
  const capA = seat1IsA ? step.capAfter1 : step.capAfter2;
  const capB = seat1IsA ? step.capAfter2 : step.capAfter1;
  const aWon = step.winnerBotId === duel.botA.id;
  const bWon = step.winnerBotId === duel.botB.id;

  const recentStart = Math.max(0, step.orderIndex - 4);
  const recentSteps = leg.steps.slice(recentStart, step.orderIndex + 1).reverse();

  const botOptions = (selId) =>
    app.bots.map((b) => `<option value="${b.id}" ${b.id === selId ? 'selected' : ''}>${b.name} (${b.version})</option>`).join('');

  root.innerHTML = `
    <section class="determinism-banner">
      <div class="det-group">
        <span class="det-kicker">DETERMINISTIC SEED</span>
        <span class="det-hero" id="arenaSeedVal">SEED ${duel.seed}</span>
      </div>
      <div class="det-divider"></div>
      <div class="det-group">
        <span class="det-kicker">VERIFIED DUEL-LOG HASH</span>
        <span class="det-hero det-hash" id="arenaHashVal">HASH ${duel.logHash}</span>
      </div>
      <div class="det-right-meta">
        <div class="step-pill">LEG ${step.leg} OF 2 · ORDER ${step.orderNumber} / ${ORDER_COUNT}</div>
        <div class="tie-pill">${TIE_BREAK_RULE}</div>
      </div>
    </section>

    <section class="toolbar-card">
      <div class="toolbar-fields">
        <label>Bot A <select id="selBotA">${botOptions(app.botAId)}</select></label>
        <label>Bot B <select id="selBotB">${botOptions(app.botBId)}</select></label>
        <label>Seed <input id="inpSeed" type="number" min="1" max="999999" value="${app.seed}" /></label>
        <button id="btnRunDuel" class="btn-primary">Run Duel</button>
      </div>
      <div class="toolbar-controls">
        <button id="btnStepBack" class="btn-outline" ${app.currentStep <= 1 ? 'disabled' : ''}>◀ Back</button>
        <button id="btnPlayPause" class="btn-accent">${app.playing ? '⏸ Pause' : '▶ Play'}</button>
        <button id="btnStepFwd" class="btn-outline" ${app.currentStep >= 60 ? 'disabled' : ''}>Step ▶</button>
        <button id="btnJumpSwap" class="btn-outline">Leg 2 Swap</button>
        <button id="btnOpenReplay" class="btn-outline">Open Replay ↗</button>
      </div>
    </section>

    <section class="arena-grid">
      <div class="arena-left">
        <div class="card order-spotlight">
          <div class="card-head">
            <span class="badge-dark">ACTIVE ORDER #${step.orderNumber} / ${ORDER_COUNT} · LEG ${step.leg}</span>
            <span class="rule-note">Valid Bid: &gt; Cost (${step.cost}) and ≤ Ceiling (${step.ceiling})</span>
          </div>
          <div class="order-metrics">
            <div class="metric-box"><span>ORDER SIZE</span><strong>${step.size} cap</strong></div>
            <div class="metric-box"><span>BOT COST (3/u)</span><strong>${step.cost} pts</strong></div>
            <div class="metric-box"><span>PRICE CEILING</span><strong>${step.ceiling} pts</strong></div>
            <div class="metric-box metric-profit"><span>WINNER PROFIT</span><strong>${step.winnerSeat === 0 ? '0 pts' : `+${step.profit} pts`}</strong></div>
          </div>

          <div class="duel-bots-row">
            <div class="bot-card ${aWon ? 'winner-card' : ''}" style="--bot-color:${botA.color}">
              <div class="bot-card-top">
                <div>
                  <span class="seat-chip">SEAT ${seat1IsA ? '1 ★' : '2'}</span>
                  <h3 class="bot-title">${duel.botA.name}</h3>
                </div>
                <div class="bot-score-big">${cumA}<small>PTS</small></div>
              </div>
              <div class="bot-bid-row">
                ${formatBidBadge(bidA, statusA)}
                ${aWon ? `<span class="win-tag">WON +${step.profit}</span>` : ''}
              </div>
              ${renderCapacityBar(capA, START_CAPACITY, botA.color)}
            </div>

            <div class="vs-badge">VS</div>

            <div class="bot-card ${bWon ? 'winner-card' : ''}" style="--bot-color:${botB.color}">
              <div class="bot-card-top">
                <div>
                  <span class="seat-chip">SEAT ${seat1IsA ? '2' : '1 ★'}</span>
                  <h3 class="bot-title">${duel.botB.name}</h3>
                </div>
                <div class="bot-score-big">${cumB}<small>PTS</small></div>
              </div>
              <div class="bot-bid-row">
                ${formatBidBadge(bidB, statusB)}
                ${bWon ? `<span class="win-tag">WON +${step.profit}</span>` : ''}
              </div>
              ${renderCapacityBar(capB, START_CAPACITY, botB.color)}
            </div>
          </div>

          <div class="verdict-strip ${step.winnerSeat === 0 ? 'verdict-none' : ''}">
            <strong>OUTCOME:</strong> ${step.reason}
          </div>
        </div>
      </div>

      <div class="arena-right">
        <div class="card chart-card">
          <div class="card-head">
            <h3>Cumulative Score Trajectory (60 Orders · Swapped Seats)</h3>
            <div class="legend-inline">
              <span><i style="background:${botA.color}"></i>${duel.botA.name} (${duel.totals.botA})</span>
              <span><i style="background:${botB.color}"></i>${duel.botB.name} (${duel.totals.botB})</span>
            </div>
          </div>
          <canvas id="arenaChart" height="118"></canvas>
        </div>

        <div class="card ledger-card">
          <div class="card-head">
            <h3>Order Resolution Ledger (Leg ${step.leg})</h3>
            <span class="muted-small">Final Match: ${duel.botA.name} ${duel.totals.botA} – ${duel.totals.botB} ${duel.botB.name}</span>
          </div>
          <table class="data-table compact-table">
            <thead>
              <tr><th>#</th><th>Size/Cost/Ceil</th><th>${leg.seat1Name} (S1)</th><th>${leg.seat2Name} (S2)</th><th>Winner</th><th>Profit</th></tr>
            </thead>
            <tbody>
              ${recentSteps.map((s) => `
                <tr class="${s.orderNumber === step.orderNumber ? 'row-active' : ''}">
                  <td><strong>#${s.orderNumber}</strong></td>
                  <td>${s.size}u / ${s.cost} / ${s.ceiling}</td>
                  <td>${s.bid1 ?? 'PASS'}</td>
                  <td>${s.bid2 ?? 'PASS'}</td>
                  <td>${s.winnerSeat === 1 ? leg.seat1Name : s.winnerSeat === 2 ? leg.seat2Name : 'Nobody'}${s.tieBreak ? ' ★' : ''}</td>
                  <td class="num-pos">${s.winnerSeat ? `+${s.profit}` : '0'}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  `;

  drawScoreTrajectoryCanvas(document.getElementById('arenaChart'), duel, app.currentStep, botA.color, botB.color);

  document.getElementById('btnRunDuel')?.addEventListener('click', () => {
    app.botAId = document.getElementById('selBotA').value;
    app.botBId = document.getElementById('selBotB').value;
    app.seed = Math.max(1, Number(document.getElementById('inpSeed').value) || 4201);
    app.stopAutoPlay();
    app.runCurrentDuel(true);
    app.renderAll();
  });
  document.getElementById('btnStepBack')?.addEventListener('click', () => app.stepTo(app.currentStep - 1));
  document.getElementById('btnStepFwd')?.addEventListener('click', () => app.stepTo(app.currentStep + 1));
  document.getElementById('btnPlayPause')?.addEventListener('click', () => app.togglePlay());
  document.getElementById('btnJumpSwap')?.addEventListener('click', () => app.stepTo(app.currentStep <= 30 ? 31 : 1));
  document.getElementById('btnOpenReplay')?.addEventListener('click', () => app.setView('replay'));
}

export function renderReplayScreen(root, app) {
  const duel = app.currentDuel;
  const { legIdx, leg, step, cumA, cumB } = app.getActiveStepData();
  const botA = app.findBot(duel.botA.id);
  const botB = app.findBot(duel.botB.id);
  const hashOk = verifyDeterministicLogHash(duel);

  const buildStrip = (legIndex) => {
    const steps = duel.legs[legIndex].steps;
    return steps.map((st, idx) => {
      const gStep = legIndex * 30 + idx + 1;
      const cls = st.winnerBotId === duel.botA.id ? 'tile-a' : st.winnerBotId === duel.botB.id ? 'tile-b' : 'tile-none';
      const active = gStep === app.currentStep ? 'tile-active' : '';
      return `<button class="order-tile ${cls} ${active}" data-gstep="${gStep}" title="Leg ${legIndex + 1} Order #${st.orderNumber}: ${st.reason}">${st.orderNumber}</button>`;
    }).join('');
  };

  root.innerHTML = `
    <section class="determinism-banner replay-banner">
      <div class="det-group">
        <span class="det-kicker">REPLAY SEED (DETERMINISTIC)</span>
        <span class="det-hero" id="replaySeedVal">SEED ${duel.seed}</span>
      </div>
      <div class="det-divider"></div>
      <div class="det-group">
        <span class="det-kicker">DUEL-LOG HASH ${hashOk ? '✓ VERIFIED' : '⚠ MISMATCH'}</span>
        <span class="det-hero det-hash" id="replayHashVal">HASH ${duel.logHash}</span>
      </div>
      <div class="det-right-meta">
        <div class="step-pill">FINAL: ${duel.botA.name} ${duel.totals.botA} – ${duel.totals.botB} ${duel.botB.name}</div>
        <div class="tie-pill">${duel.totals.winnerId === 'DRAW' ? 'RESULT: DRAW' : `WINNER: ${duel.totals.winnerName} (+${duel.totals.margin} pts)`}</div>
      </div>
    </section>

    <section class="toolbar-card">
      <div class="toolbar-fields">
        <label>Reopen Seed <input id="repSeed" type="number" min="1" max="999999" value="${duel.seed}" /></label>
        <button id="btnLoadSeed" class="btn-primary">Load Replay</button>
        <button id="btnRepPrev" class="btn-outline" ${app.currentStep <= 1 ? 'disabled' : ''}>◀ Prev Order</button>
        <button id="btnRepPlay" class="btn-accent">${app.playing ? '⏸ Pause' : '▶ Replay'}</button>
        <button id="btnRepNext" class="btn-outline" ${app.currentStep >= 60 ? 'disabled' : ''}>Next Order ▶</button>
      </div>
      <div class="toolbar-controls">
        <button id="btnExportLog" class="btn-outline">⬇ Export Log JSON</button>
        <button id="btnImportOpen" class="btn-outline">⬆ Import JSON (Dev)</button>
      </div>
    </section>

    <section class="replay-layout">
      <div class="card forensic-card">
        <div class="card-head">
          <span class="badge-dark">FORENSIC STEP: LEG ${step.leg} (${legIdx === 0 ? 'ORIGINAL SEATS' : 'SWAPPED SEATS'}) · ORDER #${step.orderNumber} / 30</span>
          <span class="rule-note">Size ${step.size} · Cost ${step.cost} · Ceiling ${step.ceiling}</span>
        </div>

        <div class="why-box">
          <div class="why-kicker">WHY ORDER #${step.orderNumber} WAS ${step.winnerSeat === 0 ? 'UNASSIGNED' : 'WON / LOST'}</div>
          <div class="why-text">${step.reason}</div>
        </div>

        <div class="forensic-grid">
          <div class="forensic-seat ${step.winnerSeat === 1 ? 'seat-won' : ''}">
            <div class="fs-head"><span>SEAT 1 ★ (Tie Priority)</span><strong>${leg.seat1Name}</strong></div>
            <div class="fs-bid">${formatBidBadge(step.bid1, step.status1)}</div>
            <div class="fs-meta">Cap: <b>${step.capBefore1} → ${step.capAfter1}</b> / 24 · Leg Score: <b>${step.scoreAfter1}</b></div>
          </div>
          <div class="forensic-seat ${step.winnerSeat === 2 ? 'seat-won' : ''}">
            <div class="fs-head"><span>SEAT 2</span><strong>${leg.seat2Name}</strong></div>
            <div class="fs-bid">${formatBidBadge(step.bid2, step.status2)}</div>
            <div class="fs-meta">Cap: <b>${step.capBefore2} → ${step.capAfter2}</b> / 24 · Leg Score: <b>${step.scoreAfter2}</b></div>
          </div>
        </div>

        <div class="leg-totals-row">
          <div><b>Leg 1:</b> ${duel.botA.name} ${duel.totals.leg1A} vs ${duel.botB.name} ${duel.totals.leg1B}</div>
          <div><b>Leg 2 (Swapped):</b> ${duel.botA.name} ${duel.totals.leg2A} vs ${duel.botB.name} ${duel.totals.leg2B}</div>
          <div><b>Running Duel:</b> ${duel.botA.name} ${cumA} – ${cumB} ${duel.botB.name}</div>
        </div>
      </div>

      <div class="card chart-card">
        <div class="card-head">
          <h3>Full Duel Replay Curve</h3>
          <span class="muted-small">Click any order tile below to jump</span>
        </div>
        <canvas id="replayChart" height="184"></canvas>
      </div>
    </section>

    <section class="card timeline-card">
      <div class="timeline-row">
        <span class="tl-label">LEG 1 (#1–30)</span>
        <div class="tile-grid">${buildStrip(0)}</div>
      </div>
      <div class="timeline-row">
        <span class="tl-label">LEG 2 (#1–30)</span>
        <div class="tile-grid">${buildStrip(1)}</div>
      </div>
    </section>
  `;

  drawScoreTrajectoryCanvas(document.getElementById('replayChart'), duel, app.currentStep, botA.color, botB.color);

  document.getElementById('btnLoadSeed')?.addEventListener('click', () => {
    app.seed = Math.max(1, Number(document.getElementById('repSeed').value) || 4201);
    app.stopAutoPlay();
    app.runCurrentDuel(false);
    app.renderAll();
  });
  document.getElementById('btnRepPrev')?.addEventListener('click', () => app.stepTo(app.currentStep - 1));
  document.getElementById('btnRepNext')?.addEventListener('click', () => app.stepTo(app.currentStep + 1));
  document.getElementById('btnRepPlay')?.addEventListener('click', () => app.togglePlay());
  document.getElementById('btnImportOpen')?.addEventListener('click', () => app.setView('developer'));
  document.getElementById('btnExportLog')?.addEventListener('click', () => {
    const json = exportDuelLogJson(duel);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `botarena-seed-${duel.seed}-${duel.logHash}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });
  root.querySelectorAll('.order-tile').forEach((tile) => {
    tile.addEventListener('click', () => app.stepTo(Number(tile.dataset.gstep)));
  });
}

export function renderLeaderboardScreen(root, app) {
  const lb = runRoundRobinLeaderboard(app.bots, app.leaderboardSeeds);

  root.innerHTML = `
    <section class="section-hero">
      <div>
        <div class="hero-kicker">ROUND-ROBIN CHAMPIONSHIP · SWAPPED SEATS PER DUEL</div>
        <h2 class="hero-title">Built-in Bots Leaderboard</h2>
      </div>
      <div class="hero-meta-pills">
        <span class="meta-pill">SEEDS: ${lb.seeds.join(', ')}</span>
        <span class="meta-pill">SCORING: 3 PTS WIN · 1 PT DRAW</span>
        <span class="meta-pill">${lb.duels.length} DUELS (${lb.duels.length * 60} ORDERS)</span>
      </div>
    </section>

    <section class="leaderboard-grid">
      <div class="card">
        <div class="card-head">
          <h3>League Standings</h3>
          <span class="muted-small">All pairs played across ${lb.seeds.length} deterministic seeds (both seat orders)</span>
        </div>
        <table class="data-table standings-table">
          <thead>
            <tr><th>#</th><th>Bot Strategy</th><th>W</th><th>D</th><th>L</th><th>League Pts</th><th>Avg Score</th><th>Win %</th></tr>
          </thead>
          <tbody>
            ${lb.standings.map((row, idx) => `
              <tr class="${idx === 0 ? 'row-champ' : ''}">
                <td><span class="rank-pill rank-${idx + 1}">${idx + 1}</span></td>
                <td>
                  <div class="bot-cell">
                    <i class="dot" style="background:${row.color}"></i>
                    <div><strong>${row.name}</strong> <span class="ver-tag">${row.version}</span><div class="bot-desc">${row.summary}</div></div>
                  </div>
                </td>
                <td class="num-pos"><strong>${row.wins}</strong></td>
                <td>${row.draws}</td>
                <td class="num-neg">${row.losses}</td>
                <td class="pts-cell"><strong>${row.leaguePoints}</strong></td>
                <td class="mono-cell">${row.avgScore.toFixed(1)}</td>
                <td class="mono-cell">${row.winRate}%</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>

      <div class="card">
        <div class="card-head">
          <h3>Head-to-Head Pairwise Matrix</h3>
          <span class="muted-small">Click any cell to inspect Seed ${lb.seeds[0]} in Replay</span>
        </div>
        <table class="matrix-table">
          <thead>
            <tr>
              <th>Row vs Col</th>
              ${lb.standings.map((b) => `<th>${b.name}</th>`).join('')}
            </tr>
          </thead>
          <tbody>
            ${lb.standings.map((row) => `
              <tr>
                <th><i class="dot" style="background:${row.color}"></i> ${row.name}</th>
                ${lb.standings.map((col) => {
                  if (row.id === col.id) return `<td class="mx-self">—</td>`;
                  const cell = lb.matrix[row.id][col.id];
                  const cls = cell.wins > cell.losses ? 'mx-win' : cell.wins < cell.losses ? 'mx-loss' : 'mx-draw';
                  return `<td class="mx-cell ${cls}" data-a="${row.id}" data-b="${col.id}"><strong>${cell.wins}W-${cell.losses}L</strong><small>${Math.round(cell.scoreFor / lb.seeds.length)}–${Math.round(cell.scoreAgainst / lb.seeds.length)}</small></td>`;
                }).join('')}
              </tr>
            `).join('')}
          </tbody>
        </table>
        <div class="rules-footer-box">
          <div class="rf-title">ENGINE RULES CHECKLIST (LIVE VERIFIED)</div>
          <div class="rf-grid">
            <span><b>Orders:</b> 30/leg · Size 1–5 · Ceiling 8–28</span>
            <span><b>Cost:</b> 3 × Size · Bid &gt; Cost &amp; ≤ Ceiling</span>
            <span><b>Capacity:</b> Fresh 24 units each leg</span>
            <span><b>Tie-Break:</b> Seat 1 wins equal valid bids</span>
            <span><b>Fairness:</b> Exact 30 orders swapped in Leg 2</span>
            <span><b>League:</b> 3 pts Win · 1 pt Draw · 0 Loss</span>
          </div>
        </div>
      </div>
    </section>
  `;

  root.querySelectorAll('.mx-cell').forEach((cell) => {
    cell.addEventListener('click', () => {
      app.botAId = cell.dataset.a;
      app.botBId = cell.dataset.b;
      app.seed = lb.seeds[0];
      app.runCurrentDuel(false);
      app.currentStep = 30;
      app.setView('replay');
    });
  });
}

export function renderCompareScreen(root, app) {
  const botX = app.findBot(app.compareXId);
  const botY = app.findBot(app.compareYId);
  const opponents = app.bots.filter((b) => b.id !== botX.id && b.id !== botY.id).slice(0, 3);
  const cmp = compareBotVersions(botX, botY, opponents, app.compareSeeds);
  const sign = cmp.scoreDelta > 0 ? '+' : '';
  const botOptions = (selId) =>
    app.bots.map((b) => `<option value="${b.id}" ${b.id === selId ? 'selected' : ''}>${b.name} (${b.version})</option>`).join('');

  root.innerHTML = `
    <section class="section-hero compare-hero">
      <div>
        <div class="hero-kicker">VERSION COMPARISON · IDENTICAL 3 OPPONENTS &amp; IDENTICAL SEEDS (${cmp.seeds.join(', ')})</div>
        <h2 class="hero-title">${botX.name} vs ${botY.name}</h2>
      </div>
      <div class="delta-banner ${cmp.scoreDelta >= 0 ? 'delta-pos' : 'delta-neg'}">
        <span class="delta-big">${sign}${cmp.scoreDelta} PTS</span>
        <span class="delta-sub">${botY.name}: ${cmp.winsY}/${cmp.totalDuels} wins vs ${botX.name}: ${cmp.winsX}/${cmp.totalDuels} wins · ${cmp.changedOrders.length} changed orders</span>
      </div>
    </section>

    <section class="toolbar-card">
      <div class="toolbar-fields">
        <label>Version X <select id="selCmpX">${botOptions(app.compareXId)}</select></label>
        <label>Version Y <select id="selCmpY">${botOptions(app.compareYId)}</select></label>
        <button id="btnRunCompare" class="btn-primary">Compare Versions</button>
      </div>
      <div class="toolbar-controls">
        <span class="muted-small">Opponents: <b>${opponents.map((o) => o.name).join(', ')}</b></span>
      </div>
    </section>

    <section class="compare-grid">
      <div class="card">
        <div class="card-head">
          <h3>Score Comparison by Opponent (${cmp.seeds.length} Seeds Each)</h3>
          <span class="muted-small">Avg Delta: ${cmp.avgDelta >= 0 ? '+' : ''}${cmp.avgDelta} pts/duel</span>
        </div>
        <canvas id="compareChart" height="215"></canvas>
        <div class="dev-sdk-mini">
          <div class="dev-sdk-head">
            <span class="dev-sdk-badge">DEVELOPER SDK &amp; LOG API</span>
            <button id="btnCmpToDev" class="btn-outline">Open Developer Tab ↗</button>
          </div>
          <div class="dev-sdk-lines">
            <code>Bot API: ${BOT_INTERFACE_SPEC.signature}</code>
            <code>Log I/O: exportDuelLogJson(duel) · importDuelLogJson(json)</code>
            <code>Schema: botarena/duel-log/v1 · Deterministic FNV-1a Hash · Zero eval</code>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <h3>Orders Where Result Changed (Top Impact Swings)</h3>
          <span class="muted-small">Showing top 12 of ${cmp.changedOrders.length} diffs</span>
        </div>
        <table class="data-table compact-table">
          <thead>
            <tr><th>Seed·Leg·#</th><th>Opp</th><th>Ord</th><th>${botX.name}</th><th>${botY.name}</th><th>Swing</th></tr>
          </thead>
          <tbody>
            ${cmp.changedOrders.slice(0, 12).map((c) => `
              <tr>
                <td class="mono-cell">${c.seed}·L${c.leg}·#${c.orderNumber}</td>
                <td>${c.opponentName}</td>
                <td class="mono-cell">${c.size}u/${c.ceiling}</td>
                <td>${c.bidX ?? 'PASS'} <small>${c.outcomeX}</small></td>
                <td><b>${c.bidY ?? 'PASS'}</b> <small>${c.outcomeY}</small></td>
                <td class="${c.netSwing >= 0 ? 'num-pos' : 'num-neg'}"><strong>${c.netSwing >= 0 ? '+' : ''}${c.netSwing}</strong></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </section>
  `;

  drawComparisonDeltaCanvas(document.getElementById('compareChart'), cmp);

  document.getElementById('btnRunCompare')?.addEventListener('click', () => {
    app.compareXId = document.getElementById('selCmpX').value;
    app.compareYId = document.getElementById('selCmpY').value;
    app.renderAll();
  });
  document.getElementById('btnCmpToDev')?.addEventListener('click', () => app.setView('developer'));
}

export function renderDeveloperScreen(root, app) {
  const exported = exportDuelLogJson(app.currentDuel);

  root.innerHTML = `
    <section class="section-hero">
      <div>
        <div class="hero-kicker">DEVELOPER INTERFACE &amp; DETERMINISTIC LOG TOOLING</div>
        <h2 class="hero-title">Bot Strategy Contract &amp; JSON Log Export / Import</h2>
      </div>
      <div class="hero-meta-pills">
        <span class="meta-pill">ZERO EVAL · PURE ES MODULES</span>
        <span class="meta-pill">SCHEMA: botarena/duel-log/v1</span>
      </div>
    </section>

    <section class="dev-grid">
      <div class="card">
        <div class="card-head">
          <h3>1. Bot Strategy Interface (game/src/bots.js)</h3>
        </div>
        <pre class="code-block">// ${BOT_INTERFACE_SPEC.signature}
export const customBot = {
  id: 'my-bot-v1',
  name: 'MyBot',
  version: 'v1.0',
  decide(state) {
    // Visible state: { orderIndex, totalOrders: 30, size: 1..5, ceiling: 8..28,
    //                  cost: 3*size, myCapacity: 0..24, seat: 1|2, leg: 1|2, seed, pastOrders }
    if (state.myCapacity &lt; state.size || state.ceiling &lt;= state.cost) return null;
    return Math.min(state.ceiling, state.cost + Math.ceil((state.ceiling - state.cost) * 0.45));
  }
};</pre>

        <h4 class="sub-head">Register Live Custom Bot (Parameterized Strategy)</h4>
        <div class="custom-form">
          <label>Name <input id="cbName" value="MyBot v1" /></label>
          <label>Markup % <input id="cbMarkup" type="number" min="5" max="95" value="42" /></label>
          <label>Min Yield/u <input id="cbYield" type="number" min="0" max="10" step="0.5" value="2.0" /></label>
          <label>Late Discount % <input id="cbLate" type="number" min="0" max="40" value="15" /></label>
          <button id="btnRegisterBot" class="btn-primary">Register &amp; Test in Arena</button>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <h3>2. Full Duel Log JSON Export &amp; Import</h3>
          <span class="muted-small">Active Log Hash: <b>${app.currentDuel.logHash}</b></span>
        </div>
        <div class="json-actions">
          <button id="btnCopyJson" class="btn-outline">Copy Export JSON</button>
          <button id="btnDownloadJson" class="btn-outline">⬇ Download .json</button>
          <button id="btnImportJson" class="btn-primary">⬆ Import JSON into Replay</button>
        </div>
        <div id="importStatus" class="import-status">${app.importedNotice || 'Paste any exported botarena/duel-log/v1 JSON below and click Import to verify hash and step through its replay.'}</div>
        <textarea id="jsonArea" class="json-area" spellcheck="false">${exported}</textarea>
      </div>
    </section>
  `;

  document.getElementById('btnRegisterBot')?.addEventListener('click', () => {
    const newBot = createBotStrategy({
      name: document.getElementById('cbName').value,
      markupPct: document.getElementById('cbMarkup').value,
      minUnitProfit: document.getElementById('cbYield').value,
      lateDiscount: document.getElementById('cbLate').value,
      seat2Undercut: true,
    });
    app.bots.push(newBot);
    app.botAId = newBot.id;
    app.runCurrentDuel(true);
    app.setView('arena');
  });

  document.getElementById('btnCopyJson')?.addEventListener('click', () => {
    navigator.clipboard?.writeText(document.getElementById('jsonArea').value).catch(() => {});
    document.getElementById('importStatus').textContent = 'Copied canonical duel log JSON to clipboard.';
  });

  document.getElementById('btnDownloadJson')?.addEventListener('click', () => {
    const blob = new Blob([document.getElementById('jsonArea').value], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `botarena-seed-${app.currentDuel.seed}-${app.currentDuel.logHash}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  document.getElementById('btnImportJson')?.addEventListener('click', () => {
    const res = importDuelLogJson(document.getElementById('jsonArea').value);
    if (!res.ok) {
      document.getElementById('importStatus').textContent = `Import error: ${res.error}`;
      return;
    }
    app.currentDuel = res.log;
    app.seed = res.log.seed;
    app.currentStep = 1;
    app.importedNotice = res.hashVerified
      ? `Imported log verified: HASH ${res.log.logHash} matches canonical recomputation.`
      : res.error;
    app.setView('replay');
  });
}

window.addEventListener('DOMContentLoaded', () => {
  new BotArenaApp();
});
