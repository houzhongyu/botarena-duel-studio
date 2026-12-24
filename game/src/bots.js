// Deterministic built-in bot strategies, clean Bot Interface spec,
// and safe zero-eval custom strategy factory for BotArena developers.

import { createSeededRng } from './engine.js';

export const BOT_INTERFACE_SPEC = {
  signature: 'decide(visibleState) => integer | null',
  visibleFields: [
    'orderIndex (0..29)',
    'orderNumber (1..30)',
    'totalOrders (30)',
    'size (1..5 capacity units)',
    'ceiling (8..28 points)',
    'cost (3 * size)',
    'myCapacity (remaining capacity, starts at 24)',
    'seat (1 or 2; Seat 1 wins equal valid bids)',
    'leg (1 or 2)',
    'seed (deterministic duel seed)',
    'pastOrders (resolved public order history)',
  ],
  returnRule: 'Return an integer bid with cost < bid <= ceiling when myCapacity >= size, or null to pass.',
};

function clampInt(val, lo, hi) {
  return Math.max(lo, Math.min(hi, Math.round(val)));
}

export const sprintBot = {
  id: 'sprint',
  name: 'Sprint',
  version: 'v1.0',
  color: '#ea580c',
  summary: 'Aggressive volume hunter: undercuts sharply near cost to grab early orders.',
  decide(state) {
    if (state.myCapacity < state.size || state.ceiling <= state.cost) return null;
    const headroom = state.ceiling - state.cost;
    if (headroom <= 1) return state.ceiling;
    // Bids tightly at cost + 1..3 depending on ceiling headroom.
    const markup = headroom >= 10 ? 3 : headroom >= 5 ? 2 : 1;
    return clampInt(state.cost + markup, state.cost + 1, state.ceiling);
  },
};

export const margeBot = {
  id: 'marge',
  name: 'Marge',
  version: 'v1.0',
  color: '#7c3aed',
  summary: 'Margin specialist: skips low-yield orders and bids high (74% headroom) for fat profits.',
  decide(state) {
    if (state.myCapacity < state.size || state.ceiling <= state.cost) return null;
    const headroom = state.ceiling - state.cost;
    const ordersLeft = state.totalOrders - state.orderIndex;
    const unitYield = headroom / state.size;
    // Skip low-density orders early to hoard capacity for premium payouts.
    if (ordersLeft > 8 && unitYield < 2.4) return null;
    const target = state.cost + Math.ceil(headroom * 0.74);
    return clampInt(target, state.cost + 1, state.ceiling);
  },
};

export const taktikV1Bot = {
  id: 'taktik-v1',
  name: 'Taktik v1',
  version: 'v1.0',
  color: '#0284c7',
  summary: 'Adaptive baseline: scales bid markup smoothly from remaining capacity vs orders left.',
  decide(state) {
    if (state.myCapacity < state.size || state.ceiling <= state.cost) return null;
    const headroom = state.ceiling - state.cost;
    const ordersLeft = state.totalOrders - state.orderIndex;
    const capRatio = state.myCapacity / 24;
    const timeRatio = ordersLeft / state.totalOrders;
    // If capacity is scarce relative to orders left, demand higher margin; otherwise bid lower.
    const scarcity = Math.max(0.18, Math.min(0.82, 0.50 + (timeRatio - capRatio) * 0.55));
    if (state.size >= 4 && headroom < 5 && ordersLeft > 6) return null;
    const bid = state.cost + Math.ceil(headroom * scarcity);
    return clampInt(bid, state.cost + 1, state.ceiling);
  },
};

export const taktikV2Bot = {
  id: 'taktik-v2',
  name: 'Taktik v2',
  version: 'v2.0',
  color: '#2563eb',
  summary: 'Upgraded adaptive bidder: tracks opponent capacity from public history, extracts ceiling on monopolies, and shades competitive bids.',
  decide(state) {
    if (state.myCapacity < state.size || state.ceiling <= state.cost) return null;
    const headroom = state.ceiling - state.cost;
    const ordersLeft = state.totalOrders - state.orderIndex;
    const oppSeat = state.seat === 1 ? 2 : 1;

    // Infer opponent remaining capacity strictly from public pastOrders history.
    let oppUsed = 0;
    let oppWinRatios = [];
    for (const prev of state.pastOrders) {
      if (prev.winnerSeat === oppSeat) {
        oppUsed += prev.size;
        const prevHeadroom = Math.max(1, prev.ceiling - prev.size * 3);
        oppWinRatios.push(prev.profit / prevHeadroom);
      }
    }
    const oppCap = Math.max(0, 24 - oppUsed);

    // Monopoly capture: if opponent lacks capacity for this order, bid the exact ceiling for maximum profit.
    if (oppCap < state.size) {
      const unitYield = headroom / state.size;
      if (ordersLeft > 6 && state.myCapacity <= ordersLeft * 0.9 && unitYield < 1.8) return null;
      return state.ceiling;
    }

    // Filter out low profit-per-capacity orders while ample rounds remain.
    const unitYield = headroom / state.size;
    const densityFloor = ordersLeft > 16 ? 2.4 : ordersLeft > 8 ? 1.6 : 0.3;
    if (unitYield < densityFloor && state.myCapacity < ordersLeft * 1.8) return null;

    // Estimate opponent bid fraction from observed wins and shade just enough to win profitably.
    let targetRatio = 0.56;
    if (oppWinRatios.length >= 2) {
      const recent = oppWinRatios.slice(-5);
      const meanOpp = recent.reduce((a, b) => a + b, 0) / recent.length;
      // Undercut high-margin opponents slightly while refusing ruinous low-margin races.
      targetRatio = Math.max(0.38, Math.min(0.72, meanOpp * 0.94));
    }

    const capRatio = state.myCapacity / 24;
    const timeRatio = ordersLeft / state.totalOrders;
    const scarcityAdj = (timeRatio - capRatio) * 0.16;
    const frac = Math.max(0.32, Math.min(0.84, targetRatio + scarcityAdj));
    const seatNudge = state.seat === 1 ? 0 : -1;
    const raw = state.cost + Math.max(2, Math.round(headroom * frac)) + seatNudge;
    return clampInt(raw, state.cost + 1, state.ceiling);
  },
};

export const zufallFixBot = {
  id: 'zufall-fix',
  name: 'Zufall-fix',
  version: 'v1.0',
  color: '#059669',
  summary: 'Seeded deterministic pseudo-random strategy: repeatable random valid bids & passes.',
  decide(state) {
    if (state.myCapacity < state.size || state.ceiling <= state.cost) return null;
    const orderSeed = (state.seed * 2654435761 + state.leg * 97 + state.orderIndex * 31 + state.seat * 13) >>> 0;
    const rng = createSeededRng(orderSeed);
    if (rng() < 0.16) return null; // deterministic 16% pass chance
    const minBid = state.cost + 1;
    const span = state.ceiling - minBid + 1;
    return minBid + Math.floor(rng() * span);
  },
};

export const BUILTIN_BOTS = [
  taktikV2Bot,
  taktikV1Bot,
  sprintBot,
  margeBot,
  zufallFixBot,
];

export function createBotStrategy(config) {
  const id = (config.id || `custom-${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase() || 'custom-bot';
  const name = (config.name || 'CustomBot').trim().slice(0, 22);
  const version = (config.version || 'v1.0').trim().slice(0, 12);
  const markupPct = Math.max(5, Math.min(95, Number(config.markupPct ?? 45))) / 100;
  const minUnitProfit = Math.max(0, Math.min(12, Number(config.minUnitProfit ?? 1.5)));
  const lateDiscount = Math.max(0, Math.min(40, Number(config.lateDiscount ?? 15))) / 100;
  const seat2Undercut = config.seat2Undercut ? 1 : 0;

  return {
    id,
    name,
    version,
    color: config.color || '#db2777',
    isCustom: true,
    summary: `Custom (${Math.round(markupPct * 100)}% markup, min ${minUnitProfit}/u yield)`,
    decide(state) {
      if (state.myCapacity < state.size || state.ceiling <= state.cost) return null;
      const headroom = state.ceiling - state.cost;
      const ordersLeft = state.totalOrders - state.orderIndex;
      if (ordersLeft > 6 && headroom / state.size < minUnitProfit) return null;
      const frac = ordersLeft <= 8 ? Math.max(0.1, markupPct - lateDiscount) : markupPct;
      const bid = state.cost + Math.max(1, Math.round(headroom * frac)) - (state.seat === 2 ? seat2Undercut : 0);
      return clampInt(bid, state.cost + 1, state.ceiling);
    },
  };
}
