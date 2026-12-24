// Deterministic duel-log hashing, forensic order outcome explanations,
// and full JSON duel-log export & import with integrity verification.

export const LOG_SCHEMA = 'botarena/duel-log/v1';

function fnv1a32(str, init) {
  let h = init >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).toUpperCase().padStart(8, '0');
}

export function computeCanonicalLogHash(duel) {
  // Hash seed, bot identities, all 30 orders, and every bid/winner/score across both swapped-seat legs.
  const payload = JSON.stringify({
    s: duel.seed,
    a: duel.botA?.id,
    b: duel.botB?.id,
    o: duel.orders.map((x) => [x.size, x.ceiling]),
    l: duel.legs.map((leg) =>
      leg.steps.map((st) => [st.bid1, st.bid2, st.winnerSeat, st.profit, st.capAfter1, st.capAfter2])
    ),
    t: [duel.totals.botA, duel.totals.botB],
  });
  const h1 = fnv1a32(payload, 0x811c9dc5).slice(0, 4);
  const h2 = fnv1a32('BA:' + payload, 0x9e3779b1).slice(0, 4);
  return `${h1}-${h2}`;
}

export function verifyDeterministicLogHash(duelLog) {
  if (!duelLog || typeof duelLog !== 'object') return false;
  const recomputed = computeCanonicalLogHash(duelLog);
  return typeof duelLog.logHash === 'string' && duelLog.logHash === recomputed;
}

export function explainOrderOutcome(step, seat1Name, seat2Name) {
  const b1Txt = step.status1 === 'PASS' ? 'PASS' : `bid ${step.bid1} (${step.status1.toLowerCase()})`;
  const b2Txt = step.status2 === 'PASS' ? 'PASS' : `bid ${step.bid2} (${step.status2.toLowerCase()})`;

  if (step.winnerSeat === 0) {
    if (step.ceiling <= step.cost) {
      return `Unassigned: ceiling ${step.ceiling} <= cost ${step.cost} (no valid bid possible).`;
    }
    return `Unassigned: no valid bid (${seat1Name} ${b1Txt}; ${seat2Name} ${b2Txt}).`;
  }

  const winnerName = step.winnerSeat === 1 ? seat1Name : seat2Name;
  const loserName = step.winnerSeat === 1 ? seat2Name : seat1Name;
  const loserBid = step.winnerSeat === 1 ? step.bid2 : step.bid1;
  const loserStatus = step.winnerSeat === 1 ? step.status2 : step.status1;

  if (step.tieBreak) {
    return `${winnerName} (Seat 1) won tie at bid ${step.winningBid} by Seat 1 priority -> +${step.profit} pts (${step.winningBid} - ${step.cost} cost), -${step.size} cap.`;
  }
  if (loserStatus === 'VALID') {
    const undercut = loserBid - step.winningBid;
    return `${winnerName} undercut ${loserName} by ${undercut} pt${undercut === 1 ? '' : 's'} (${step.winningBid} vs ${loserBid}) -> +${step.profit} pts (${step.winningBid} - ${step.cost} cost), -${step.size} cap.`;
  }
  const loserReason = loserStatus === 'PASS' ? 'passed' : `failed (${loserStatus.replace('INVALID_', '').toLowerCase()})`;
  return `${winnerName} won uncontested at bid ${step.winningBid} (${loserName} ${loserReason}) -> +${step.profit} pts, -${step.size} cap.`;
}

export function exportDuelLogJson(duelLog) {
  return JSON.stringify(duelLog, null, 2);
}

export function importDuelLogJson(rawJsonText) {
  let parsed;
  try {
    parsed = JSON.parse(rawJsonText);
  } catch (err) {
    return { ok: false, log: null, hashVerified: false, error: `Invalid JSON: ${err.message}` };
  }

  if (!parsed || parsed.schema !== LOG_SCHEMA) {
    return { ok: false, log: null, hashVerified: false, error: `Expected schema "${LOG_SCHEMA}".` };
  }
  if (!Array.isArray(parsed.orders) || parsed.orders.length !== 30) {
    return { ok: false, log: null, hashVerified: false, error: 'Duel log must contain exactly 30 orders.' };
  }
  if (!Array.isArray(parsed.legs) || parsed.legs.length !== 2) {
    return { ok: false, log: null, hashVerified: false, error: 'Duel log must contain exactly 2 swapped-seat legs.' };
  }
  if (parsed.legs[0].steps?.length !== 30 || parsed.legs[1].steps?.length !== 30) {
    return { ok: false, log: null, hashVerified: false, error: 'Each leg must record all 30 order steps.' };
  }

  const expectedHash = computeCanonicalLogHash(parsed);
  const hashVerified = parsed.logHash === expectedHash;
  return {
    ok: true,
    log: parsed,
    hashVerified,
    expectedHash,
    error: hashVerified ? null : `Hash mismatch: log claims ${parsed.logHash}, computed ${expectedHash}.`,
  };
}
