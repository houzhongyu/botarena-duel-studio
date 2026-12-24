// Pure HTML5 Canvas 2D visualizations for BotArena:
// cumulative score trajectories across both swapped legs, 24-unit capacity meters,
// and Version X vs Version Y opponent comparison bar charts.

function prepareCanvas(canvas) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(240, canvas.clientWidth || canvas.width || 500);
  const h = Math.max(120, canvas.clientHeight || canvas.height || 200);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

export function drawScoreTrajectoryCanvas(canvas, duel, activeGlobalStep, colorA = '#2563eb', colorB = '#ea580c') {
  if (!canvas || !duel) return;
  const { ctx, w, h } = prepareCanvas(canvas);
  const padL = 46, padR = 18, padT = 22, padB = 28;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  // Build cumulative score curves for Bot A and Bot B across all 60 orders (Leg 1 + Leg 2).
  const seriesA = [0];
  const seriesB = [0];
  const leg1 = duel.legs[0].steps;
  const leg2 = duel.legs[1].steps;
  for (let i = 0; i < 30; i++) {
    seriesA.push(leg1[i].scoreAfter1);
    seriesB.push(leg1[i].scoreAfter2);
  }
  const baseA = duel.legs[0].score1;
  const baseB = duel.legs[0].score2;
  for (let i = 0; i < 30; i++) {
    // Leg 2 swaps seats: Seat 1 is Bot B, Seat 2 is Bot A.
    seriesA.push(baseA + leg2[i].scoreAfter2);
    seriesB.push(baseB + leg2[i].scoreAfter1);
  }

  const maxY = Math.max(20, ...seriesA, ...seriesB) * 1.12;
  const xAt = (idx) => padL + (idx / 60) * plotW;
  const yAt = (val) => padT + plotH - (val / maxY) * plotH;

  // Clean subtle gridlines.
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  for (let g = 0; g <= 4; g++) {
    const val = (maxY * g) / 4;
    const y = yAt(val);
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(w - padR, y);
    ctx.stroke();
    ctx.fillStyle = '#64748b';
    ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(Math.round(val)), padL - 8, y);
  }

  // Leg 2 shaded backdrop + vertical swap divider at Order 30.
  const xSwap = xAt(30);
  ctx.fillStyle = 'rgba(241, 245, 249, 0.72)';
  ctx.fillRect(xSwap, padT, w - padR - xSwap, plotH);
  ctx.strokeStyle = '#94a3b8';
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(xSwap, padT);
  ctx.lineTo(xSwap, padT + plotH);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = '#475569';
  ctx.font = '800 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('LEG 1 (A = Seat 1)', padL + plotW * 0.25, padT - 10);
  ctx.fillText('LEG 2 (Seats Swapped)', padL + plotW * 0.75, padT - 10);

  const visibleStep = Math.max(1, Math.min(60, activeGlobalStep));

  // Draw faint preview curve past active step, bold solid curve up to active step.
  const drawCurve = (series, color) => {
    ctx.beginPath();
    for (let i = 0; i <= 60; i++) {
      const x = xAt(i), y = yAt(series[i]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = color + '35';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    for (let i = 0; i <= visibleStep; i++) {
      const x = xAt(i), y = yAt(series[i]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 3.5;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Active dot
    ctx.beginPath();
    ctx.arc(xAt(visibleStep), yAt(series[visibleStep]), 5.5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  };

  drawCurve(seriesA, colorA);
  drawCurve(seriesB, colorB);

  // Active order cursor line.
  const xCur = xAt(visibleStep);
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(xCur, padT);
  ctx.lineTo(xCur, padT + plotH);
  ctx.stroke();

  // X-axis order ticks.
  ctx.fillStyle = '#64748b';
  ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  for (const t of [1, 15, 30, 45, 60]) {
    const label = t <= 30 ? `L1·#${t}` : `L2·#${t - 30}`;
    ctx.fillText(label, xAt(t), h - 10);
  }
}

export function drawComparisonDeltaCanvas(canvas, comparison) {
  if (!canvas || !comparison) return;
  const { ctx, w, h } = prepareCanvas(canvas);
  const rows = comparison.perOpponent;
  const padL = 50, padR = 20, padT = 28, padB = 34;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const maxScore = Math.max(40, ...rows.flatMap((r) => [r.scoreX, r.scoreY])) * 1.18;
  const yAt = (v) => padT + plotH - (v / maxScore) * plotH;

  // Gridlines
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  for (let g = 0; g <= 4; g++) {
    const val = (maxScore * g) / 4;
    const y = yAt(val);
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(w - padR, y);
    ctx.stroke();
    ctx.fillStyle = '#64748b';
    ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(Math.round(val)), padL - 8, y);
  }

  const groupW = plotW / Math.max(1, rows.length);
  const barW = Math.min(44, groupW * 0.28);

  rows.forEach((row, idx) => {
    const cx = padL + groupW * (idx + 0.5);
    const xX = cx - barW - 4;
    const xY = cx + 4;
    const yX = yAt(row.scoreX);
    const yY = yAt(row.scoreY);
    const base = padT + plotH;

    // Version X bar (muted slate-blue)
    ctx.fillStyle = '#64748b';
    ctx.fillRect(xX, yX, barW, base - yX);
    // Version Y bar (vibrant cobalt or emerald)
    ctx.fillStyle = row.delta >= 0 ? '#2563eb' : '#ea580c';
    ctx.fillRect(xY, yY, barW, base - yY);

    // Value labels above bars
    ctx.font = '800 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#475569';
    ctx.fillText(String(row.scoreX), xX + barW * 0.5, yX - 8);
    ctx.fillStyle = '#0f172a';
    ctx.fillText(String(row.scoreY), xY + barW * 0.5, yY - 8);

    // Opponent name + delta pill on X axis
    const sign = row.delta > 0 ? '+' : '';
    ctx.font = '800 12px system-ui, sans-serif';
    ctx.fillStyle = '#0f172a';
    ctx.fillText(`vs ${row.opponentName} (${sign}${row.delta})`, cx, h - 14);
  });
}
