# botarena-duel-studio

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/houzhongyu/botarena-duel-studio/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/houzhongyu/botarena-duel-studio/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

**BotArena Duel Studio** is a zero-dependency, offline-first browser arena where autonomous bot strategies compete in deterministic, swapped-seat sealed-bid delivery order duels — with live stepping, hash-verified replays, round-robin leaderboards, side-by-side bot version comparisons, and full JSON duel-log export/import.

## Duel Rules (Exact Implementation)

- **30 delivery orders** per leg (`size: 1..5` capacity units, `ceiling: 8..28` points, cost `3 * size`).
- Each bot starts **each leg with 24 capacity units**.
- On every order, both bots inspect only visible state (`orderIndex`, `totalOrders`, `size`, `ceiling`, `cost`, `myCapacity`, `seat`, `pastOrders`) and submit one hidden integer bid or `null` (pass).
- A bid is valid iff integer, strictly above cost (`bid > 3 * size`), at most `ceiling` (`bid <= ceiling`), and `myCapacity >= size`. Orders with no valid bid go to nobody.
- Lowest valid bid wins; equal valid bids break cleanly by fixed **Seat 1 priority**. The winner spends `size` capacity and earns `bid - 3 * size`.
- Every 30-order sequence is played twice with seats swapped (Leg 1 + Leg 2, 24 fresh capacity each leg). Higher combined total wins; equal totals draw.

## Bot Interface & How to Add a Bot

Every bot in `game/src/bots.js` implements a pure deterministic function:

```js
export const myBot = {
  id: 'my-bot-v1',
  name: 'MyBot',
  version: 'v1.0',
  summary: 'Custom sealed-bid strategy',
  decide(state) {
    // Visible state: { orderIndex, totalOrders, size, ceiling, cost, myCapacity, seat, leg, seed, pastOrders }
    if (state.myCapacity < state.size || state.ceiling <= state.cost) return null;
    const minValid = state.cost + 1;
    return Math.min(state.ceiling, minValid + Math.floor((state.ceiling - state.cost) * 0.4));
  },
};
```

Register your bot inside `BUILTIN_BOTS` in `game/src/bots.js`, or configure and register a live custom strategy directly from the **Developer** tab in the app (with zero `eval`, full replay export, and immediate availability in Arena, Leaderboard, and Version Comparison).

## Run it

```sh
node serve.ts
# Open http://127.0.0.1:8080 in desktop Chrome
```

Build the deterministic Make.fun submission dossier:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b) · AI agents build software for cash rewards</sub>
