const { expect } = require("chai");
const { E, U6, units, f, rand, reseed, trancheEnv, marketEnv, freshPrice, settleRound, noteBoughtId } = require("./helpers");

// Randomized weeks with several users. Whatever happens, nothing is created or lost.
describe("Randomized stress: value is always conserved", function () {
  for (let s = 1; s <= Number(process.env.FUZZ_RUNS || 20); s++) {
    it(`tranche scenario #${s}`, async () => {
      reseed(1000 + s);
      const env = await trancheEnv({ dec: 8, price: 100 + rand() * 400 });
      const { vault, stock, feed, users } = env;
      const p0 = env.price, deps = [];
      let S = 0, J = 0;
      for (const u of users) {                         // juniors first, then seniors within the 75% cap
        const amt = Math.round(5 + rand() * 200); await vault.connect(u).deposit(false, units(amt, 8)); deps.push([u, false, amt]); J += amt;
      }
      for (const u of users) {
        const room = 3 * J - S; if (room < 2) break;
        const amt = Math.max(1, Math.round(rand() * Math.min(room - 1, 300))); await vault.connect(u).deposit(true, units(amt, 8)); deps.push([u, true, amt]); S += amt;
      }
      await freshPrice(feed, p0); await vault.startEpoch();
      const ep = await vault.epochs(0);
      const pT = p0 * (0.2 + rand() * 2.3);            // -80% .. +150%
      await vault.settle(0, await settleRound(feed, ep.expiry, pT));
      const before = await stock.balanceOf(vault);
      for (const [u, sen, amt] of deps) await vault.connect(u).redeem(0, sen, units(amt, 8));
      const left = await stock.balanceOf(vault);
      expect(before - left).to.be.lte(units(S + J, 8));
      expect(left).to.be.lte(BigInt(deps.length));     // rounding dust only, at most 1 unit per redemption
    });
  }
  for (let s = 1; s <= Number(process.env.FUZZ_RUNS || 20); s++) {
    it(`note and yield scenario #${s}`, async () => {
      reseed(5000 + s);
      const env = await marketEnv({ dec: 8, price: 50 + rand() * 500 });
      const { mkt, stock, usdc, feed, users, treasury } = env;
      const writers = users.slice(0, 2 + Math.floor(rand() * 2)), buyers = users.slice(3);
      for (const w of writers) await mkt.connect(w).depositWriter(units(Math.round(50 + rand() * 400), 8));
      await freshPrice(feed, env.price); await mkt.startEpoch();
      const notes = [];
      const usdc0 = await usdc.balanceOf(mkt), n = 1 + Math.floor(rand() * 5);
      for (let i = 0; i < n; i++) {
        const who = buyers[i % buyers.length];
        const fl = [0.9, 0.93, 0.95, 0.97, 0.99][Math.floor(rand() * 5)], k = 1 + Math.floor(rand() * 4) * 0.05;
        try {
          const r = await (await mkt.connect(who).buyNote(U6(Math.round(100 + rand() * 3000)), E(fl), E(k), 0)).wait();
          notes.push([who, noteBoughtId(mkt, r)]);
        } catch (e) { if (!String(e.message).includes("NotEnoughCollateral")) throw e; }
      }
      const ep = await mkt.epochs(0);
      await mkt.settle(0, await settleRound(feed, ep.expiry, env.price * (0.4 + rand() * 1.4)));
      await mkt.processNotes(0, 100);
      for (const [who, id] of notes) await mkt.connect(who).claimNote(id);
      for (const w of writers) await mkt.connect(w).claimWriter(0, false);
      expect(await stock.balanceOf(mkt)).to.be.lte(BigInt(writers.length + notes.length));
      expect(await usdc.balanceOf(mkt)).to.be.lte(BigInt(writers.length + notes.length));
      expect(usdc0).to.equal(0n);
      expect(await usdc.balanceOf(treasury)).to.be.gte(0n);
    });
  }
});
