const { expect } = require("chai");
const { loadFixture } = require("@nomicfoundation/hardhat-network-helpers");
const { E, U6, units, f, marketEnv, freshPrice, settleRound, noteBoughtId } = require("./helpers");

// 4 floors x 3 strikes x 6 moves. For each: the note buyer always gets at least the
// floor, the stock payout matches q*(pT-K)/pT, and USDC + stock are fully conserved.
const FLOORS = [0.9, 0.95, 0.97, 0.99];
const STRIKES = [1.0, 1.05, 1.2];
const MOVES = [-0.5, -0.05, 0, 0.03, 0.1, 0.4];

describe("StrataMarket: note and yield grid (72 cases)", function () {
  const fixture = () => marketEnv({ dec: 8, price: 150 });
  for (const fl of FLOORS) for (const k of STRIKES) for (const m of MOVES) {
    it(`floor ${fl * 100}%, strike +${((k - 1) * 100).toFixed(0)}%, stock ${m >= 0 ? "+" : ""}${(m * 100).toFixed(0)}%`, async () => {
      const { mkt, stock, usdc, feed, a, b, c, treasury, dec } = await loadFixture(fixture);
      await mkt.connect(a).depositWriter(units(300, dec));
      await mkt.connect(b).depositWriter(units(200, dec));
      await freshPrice(feed, 150);
      await mkt.startEpoch();

      const N = 1000;
      const q = await mkt.quote(U6(N), E(fl), E(k));
      const id = noteBoughtId(mkt, await (await mkt.connect(c).buyNote(U6(N), E(fl), E(k), q.participation)).wait());
      const note = await mkt.notes(id);
      const ep = await mkt.epochs(0);
      const pT = 150 * (1 + m);
      await mkt.settle(0, await settleRound(feed, ep.expiry, pT));
      await mkt.processNotes(0, 50);

      const u0 = await usdc.balanceOf(c), s0 = await stock.balanceOf(c);
      await mkt.connect(c).claimNote(id);
      const uOut = f((await usdc.balanceOf(c)) - u0, 6), sOut = f((await stock.balanceOf(c)) - s0, dec);

      expect(uOut).to.be.closeTo(N * fl, 1e-6);                                   // floor always paid
      const K = f(note.strike), qt = f(note.tokens, dec);
      expect(sOut).to.be.closeTo(pT > K ? qt * (pT - K) / pT : 0, 1e-6);          // payout formula
      expect(sOut).to.be.lte(qt + 1e-9);                                           // never more than covered

      await mkt.connect(a).claimWriter(0, false);
      await mkt.connect(b).claimWriter(0, false);
      expect(await usdc.balanceOf(mkt)).to.be.lte(2n);                             // everything paid out
      expect(await stock.balanceOf(mkt)).to.be.lte(2n);
      const premium = N * (1 - fl);
      expect(f(await usdc.balanceOf(treasury), 6)).to.be.closeTo(premium * 0.05, 1e-5); // 5% fee, nothing more
    });
  }
});
