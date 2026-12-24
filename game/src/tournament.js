// Round-robin leaderboard tournament runner (3 pts win, 1 pt draw, swapped seats per duel)
// and deterministic Version X vs Version Y head-to-head opponent comparison with order-level diffs.

import { runSwappedSeatDuel } from './engine.js';

export function runRoundRobinLeaderboard(bots, seeds = [4201, 4202, 4203, 4204]) {
  const stats = new Map();
  const matrix = {};

  for (const bot of bots) {
    stats.set(bot.id, {
      id: bot.id,
      name: bot.name,
      version: bot.version,
      color: bot.color,
      summary: bot.summary,
      played: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      leaguePoints: 0,
      totalScore: 0,
      totalOrdersWon: 0,
      avgScore: 0,
      winRate: 0,
    });
    matrix[bot.id] = {};
    for (const opp of bots) {
      matrix[bot.id][opp.id] = { wins: 0, draws: 0, losses: 0, scoreFor: 0, scoreAgainst: 0 };
    }
  }

  const duels = [];
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      const botA = bots[i];
      const botB = bots[j];
      for (const seed of seeds) {
        // Each runSwappedSeatDuel plays BOTH seat orders (Leg 1 A-first, Leg 2 B-first).
        const duel = runSwappedSeatDuel(botA, botB, seed);
        duels.push(duel);

        const sA = stats.get(botA.id);
        const sB = stats.get(botB.id);
        sA.played++;
        sB.played++;
        sA.totalScore += duel.totals.botA;
        sB.totalScore += duel.totals.botB;
        sA.totalOrdersWon += duel.totals.wonOrdersA;
        sB.totalOrdersWon += duel.totals.wonOrdersB;

        const mAB = matrix[botA.id][botB.id];
        const mBA = matrix[botB.id][botA.id];
        mAB.scoreFor += duel.totals.botA;
        mAB.scoreAgainst += duel.totals.botB;
        mBA.scoreFor += duel.totals.botB;
        mBA.scoreAgainst += duel.totals.botA;

        if (duel.totals.winnerId === botA.id) {
          sA.wins++;
          sA.leaguePoints += 3;
          sB.losses++;
          mAB.wins++;
          mBA.losses++;
        } else if (duel.totals.winnerId === botB.id) {
          sB.wins++;
          sB.leaguePoints += 3;
          sA.losses++;
          mBA.wins++;
          mAB.losses++;
        } else {
          sA.draws++;
          sB.draws++;
          sA.leaguePoints += 1;
          sB.leaguePoints += 1;
          mAB.draws++;
          mBA.draws++;
        }
      }
    }
  }

  const standings = [...stats.values()].map((row) => ({
    ...row,
    avgScore: row.played > 0 ? Number((row.totalScore / row.played).toFixed(1)) : 0,
    winRate: row.played > 0 ? Math.round(((row.wins + row.draws * 0.5) / row.played) * 100) : 0,
  }));

  standings.sort((a, b) =>
    b.leaguePoints - a.leaguePoints ||
    b.avgScore - a.avgScore ||
    b.wins - a.wins ||
    a.name.localeCompare(b.name)
  );

  return { seeds, standings, matrix, duels };
}

export function findChangedOrders(duelX, duelY, opponentName, seed) {
  const changes = [];
  for (let legIdx = 0; legIdx < 2; legIdx++) {
    const stepsX = duelX.legs[legIdx].steps;
    const stepsY = duelY.legs[legIdx].steps;
    // In Leg 1 candidate is Seat 1; in Leg 2 candidate is Seat 2.
    const candSeat = legIdx === 0 ? 1 : 2;

    for (let i = 0; i < stepsX.length; i++) {
      const sx = stepsX[i];
      const sy = stepsY[i];
      const wonX = sx.winnerSeat === candSeat;
      const wonY = sy.winnerSeat === candSeat;
      const profitX = wonX ? sx.profit : 0;
      const profitY = wonY ? sy.profit : 0;
      const oppProfitX = sx.winnerSeat !== 0 && !wonX ? sx.profit : 0;
      const oppProfitY = sy.winnerSeat !== 0 && !wonY ? sy.profit : 0;

      if (sx.winnerSeat !== sy.winnerSeat || profitX !== profitY) {
        const bidX = candSeat === 1 ? sx.bid1 : sx.bid2;
        const bidY = candSeat === 1 ? sy.bid1 : sy.bid2;
        const oppBid = candSeat === 1 ? sy.bid2 : sy.bid1;
        const netSwing = (profitY - profitX) - (oppProfitY - oppProfitX);

        changes.push({
          seed,
          leg: legIdx + 1,
          orderNumber: sx.orderNumber,
          opponentName,
          size: sx.size,
          ceiling: sx.ceiling,
          cost: sx.cost,
          bidX,
          bidY,
          oppBid,
          outcomeX: wonX ? `WON (+${profitX})` : sx.winnerSeat === 0 ? 'UNASSIGNED' : `LOST (-${oppProfitX} opp)`,
          outcomeY: wonY ? `WON (+${profitY})` : sy.winnerSeat === 0 ? 'UNASSIGNED' : `LOST (-${oppProfitY} opp)`,
          profitDelta: profitY - profitX,
          netSwing,
          duelXHash: duelX.logHash,
          duelYHash: duelY.logHash,
        });
      }
    }
  }
  return changes;
}

export function compareBotVersions(botX, botY, opponents, seeds = [4201, 4202, 4203]) {
  const perOpponent = [];
  const changedOrders = [];
  let totalScoreX = 0;
  let totalScoreY = 0;
  let winsX = 0;
  let winsY = 0;
  let drawsX = 0;
  let drawsY = 0;
  let totalDuels = 0;

  for (const opp of opponents) {
    let oppScoreX = 0;
    let oppScoreY = 0;
    let oppWinsX = 0;
    let oppWinsY = 0;
    let oppChanged = 0;

    for (const seed of seeds) {
      const duelX = runSwappedSeatDuel(botX, opp, seed);
      const duelY = runSwappedSeatDuel(botY, opp, seed);
      totalDuels++;

      oppScoreX += duelX.totals.botA;
      oppScoreY += duelY.totals.botA;
      totalScoreX += duelX.totals.botA;
      totalScoreY += duelY.totals.botA;

      if (duelX.totals.winnerId === botX.id) { winsX++; oppWinsX++; }
      else if (duelX.totals.winnerId === 'DRAW') drawsX++;

      if (duelY.totals.winnerId === botY.id) { winsY++; oppWinsY++; }
      else if (duelY.totals.winnerId === 'DRAW') drawsY++;

      const diffs = findChangedOrders(duelX, duelY, opp.name, seed);
      oppChanged += diffs.length;
      changedOrders.push(...diffs);
    }

    perOpponent.push({
      opponentId: opp.id,
      opponentName: opp.name,
      opponentColor: opp.color,
      duels: seeds.length,
      scoreX: oppScoreX,
      scoreY: oppScoreY,
      delta: oppScoreY - oppScoreX,
      winsX: oppWinsX,
      winsY: oppWinsY,
      changedCount: oppChanged,
    });
  }

  changedOrders.sort((a, b) => Math.abs(b.netSwing) - Math.abs(a.netSwing) || a.seed - b.seed || a.leg - b.leg || a.orderNumber - b.orderNumber);

  return {
    botX,
    botY,
    opponents,
    seeds,
    totalDuels,
    totalScoreX,
    totalScoreY,
    scoreDelta: totalScoreY - totalScoreX,
    avgDelta: totalDuels > 0 ? Number(((totalScoreY - totalScoreX) / totalDuels).toFixed(1)) : 0,
    winsX,
    winsY,
    drawsX,
    drawsY,
    perOpponent,
    changedOrders,
  };
}
