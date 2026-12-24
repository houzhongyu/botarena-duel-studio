// Deterministic sealed-bid delivery-order duel engine for BotArena.
// Exact rules: 30 orders (size 1..5, ceiling 8..28, cost 3*size), 24 capacity per bot per leg,
// lowest valid integer bid (> cost and <= ceiling) wins, fixed Seat 1 tie-break, swapped seats in Leg 2.

import { computeCanonicalLogHash, explainOrderOutcome } from './replayLog.js';

export const ORDER_COUNT = 30;
export const START_CAPACITY = 24;
export const UNIT_COST = 3;
export const TIE_BREAK_RULE = 'Seat 1 wins equal valid bids (swapped in Leg 2)';

export function createSeededRng(seed) {
  let state = (Number(seed) >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let z = Math.imul(state ^ (state >>> 15), 1 | state);
    z = (z + Math.imul(z ^ (z >>> 7), 61 | z)) ^ z;
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateOrderSequence(seed) {
  const rng = createSeededRng(seed);
  const orders = [];
  for (let i = 0; i < ORDER_COUNT; i++) {
    const size = 1 + Math.floor(rng() * 5); // 1..5 capacity units
    const ceiling = 8 + Math.floor(rng() * 21); // 8..28 points
    const cost = size * UNIT_COST;
    orders.push({
      index: i,
      orderNumber: i + 1,
      size,
      ceiling,
      cost,
      feasible: ceiling > cost,
    });
  }
  return orders;
}

export function validateSealedBid(rawBid, order, remainingCapacity) {
  if (rawBid === null || rawBid === undefined) {
    return { valid: false, bid: null, status: 'PASS' };
  }
  if (typeof rawBid !== 'number' || !Number.isInteger(rawBid)) {
    return { valid: false, bid: rawBid, status: 'INVALID_NON_INT' };
  }
  if (remainingCapacity < order.size) {
    return { valid: false, bid: rawBid, status: 'INVALID_CAPACITY' };
  }
  if (rawBid <= order.cost) {
    return { valid: false, bid: rawBid, status: 'INVALID_BELOW_COST' };
  }
  if (rawBid > order.ceiling) {
    return { valid: false, bid: rawBid, status: 'INVALID_ABOVE_CEILING' };
  }
  return { valid: true, bid: rawBid, status: 'VALID' };
}

export function resolveSealedBidOrder(order, rawBid1, rawBid2, cap1, cap2) {
  const check1 = validateSealedBid(rawBid1, order, cap1);
  const check2 = validateSealedBid(rawBid2, order, cap2);

  let winnerSeat = 0;
  let tieBreak = false;
  let winningBid = null;
  let profit = 0;

  if (check1.valid && check2.valid) {
    if (check1.bid < check2.bid) {
      winnerSeat = 1;
      winningBid = check1.bid;
    } else if (check2.bid < check1.bid) {
      winnerSeat = 2;
      winningBid = check2.bid;
    } else {
      // Fixed deterministic tie-break: Seat 1 wins equal valid bids.
      winnerSeat = 1;
      tieBreak = true;
      winningBid = check1.bid;
    }
  } else if (check1.valid) {
    winnerSeat = 1;
    winningBid = check1.bid;
  } else if (check2.valid) {
    winnerSeat = 2;
    winningBid = check2.bid;
  }

  let nextCap1 = cap1;
  let nextCap2 = cap2;
  if (winnerSeat === 1) {
    nextCap1 = cap1 - order.size;
    profit = winningBid - order.cost;
  } else if (winnerSeat === 2) {
    nextCap2 = cap2 - order.size;
    profit = winningBid - order.cost;
  }

  return {
    bid1: check1,
    bid2: check2,
    winnerSeat,
    tieBreak,
    winningBid,
    profit,
    nextCap1,
    nextCap2,
  };
}

export function runSingleLeg(orders, seat1Bot, seat2Bot, seed, legNumber) {
  let cap1 = START_CAPACITY;
  let cap2 = START_CAPACITY;
  let score1 = 0;
  let score2 = 0;
  let wonCount1 = 0;
  let wonCount2 = 0;
  let unassignedCount = 0;
  const steps = [];
  const pastOrders = [];

  for (let i = 0; i < orders.length; i++) {
    const order = orders[i];
    const baseVisible = {
      orderIndex: i,
      orderNumber: order.orderNumber,
      totalOrders: ORDER_COUNT,
      size: order.size,
      ceiling: order.ceiling,
      cost: order.cost,
      seed,
      leg: legNumber,
      pastOrders: pastOrders.slice(),
    };

    let raw1 = null;
    let raw2 = null;
    try {
      raw1 = seat1Bot.decide({ ...baseVisible, myCapacity: cap1, seat: 1 });
    } catch {
      raw1 = null;
    }
    try {
      raw2 = seat2Bot.decide({ ...baseVisible, myCapacity: cap2, seat: 2 });
    } catch {
      raw2 = null;
    }

    const res = resolveSealedBidOrder(order, raw1, raw2, cap1, cap2);
    const capBefore1 = cap1;
    const capBefore2 = cap2;
    cap1 = res.nextCap1;
    cap2 = res.nextCap2;

    if (res.winnerSeat === 1) {
      score1 += res.profit;
      wonCount1++;
    } else if (res.winnerSeat === 2) {
      score2 += res.profit;
      wonCount2++;
    } else {
      unassignedCount++;
    }

    const stepRecord = {
      leg: legNumber,
      orderIndex: i,
      orderNumber: order.orderNumber,
      size: order.size,
      ceiling: order.ceiling,
      cost: order.cost,
      seat1BotId: seat1Bot.id,
      seat2BotId: seat2Bot.id,
      capBefore1,
      capBefore2,
      capAfter1: cap1,
      capAfter2: cap2,
      bid1: res.bid1.bid,
      bid2: res.bid2.bid,
      status1: res.bid1.status,
      status2: res.bid2.status,
      winnerSeat: res.winnerSeat,
      winnerBotId: res.winnerSeat === 1 ? seat1Bot.id : res.winnerSeat === 2 ? seat2Bot.id : null,
      tieBreak: res.tieBreak,
      winningBid: res.winningBid,
      profit: res.profit,
      scoreAfter1: score1,
      scoreAfter2: score2,
      reason: '',
    };
    stepRecord.reason = explainOrderOutcome(stepRecord, seat1Bot.name, seat2Bot.name);
    steps.push(stepRecord);

    pastOrders.push({
      orderNumber: order.orderNumber,
      size: order.size,
      ceiling: order.ceiling,
      winnerSeat: res.winnerSeat,
      winningBid: res.winningBid,
      profit: res.profit,
    });
  }

  return {
    leg: legNumber,
    seat1BotId: seat1Bot.id,
    seat2BotId: seat2Bot.id,
    seat1Name: seat1Bot.name,
    seat2Name: seat2Bot.name,
    score1,
    score2,
    remainingCap1: cap1,
    remainingCap2: cap2,
    wonCount1,
    wonCount2,
    unassignedCount,
    steps,
  };
}

export function runSwappedSeatDuel(botA, botB, rawSeed) {
  const seed = Math.max(1, Math.floor(Math.abs(Number(rawSeed) || 4201)) >>> 0);
  const orders = generateOrderSequence(seed);

  // Leg 1: Bot A in Seat 1, Bot B in Seat 2 (both start with 24 capacity).
  const leg1 = runSingleLeg(orders, botA, botB, seed, 1);
  // Leg 2: Identical 30 orders with seats swapped (Bot B in Seat 1, Bot A in Seat 2, fresh 24 capacity each).
  const leg2 = runSingleLeg(orders, botB, botA, seed, 2);

  const totalA = leg1.score1 + leg2.score2;
  const totalB = leg1.score2 + leg2.score1;
  const winnerId = totalA > totalB ? botA.id : totalB > totalA ? botB.id : 'DRAW';
  const winnerName = totalA > totalB ? botA.name : totalB > totalA ? botB.name : 'DRAW';

  const duel = {
    schema: 'botarena/duel-log/v1',
    seed,
    rules: {
      ordersPerLeg: ORDER_COUNT,
      startCapacity: START_CAPACITY,
      unitCost: UNIT_COST,
      tieBreak: TIE_BREAK_RULE,
      swappedSeats: true,
    },
    botA: { id: botA.id, name: botA.name, version: botA.version },
    botB: { id: botB.id, name: botB.name, version: botB.version },
    orders,
    legs: [leg1, leg2],
    totals: {
      botA: totalA,
      botB: totalB,
      leg1A: leg1.score1,
      leg1B: leg1.score2,
      leg2A: leg2.score2,
      leg2B: leg2.score1,
      wonOrdersA: leg1.wonCount1 + leg2.wonCount2,
      wonOrdersB: leg1.wonCount2 + leg2.wonCount1,
      unassigned: leg1.unassignedCount + leg2.unassignedCount,
      winnerId,
      winnerName,
      margin: Math.abs(totalA - totalB),
    },
    logHash: '',
  };

  duel.logHash = computeCanonicalLogHash(duel);
  return duel;
}
