const { expect } = require("chai");
const { ethers } = require("hardhat");
const { E, f, DAY } = require("./helpers");
const cases = require("./bs_cases.json");

describe("StrataBS: Black-Scholes onchain", function () {
  let bs;
  before(async () => { bs = await (await ethers.getContractFactory("BSHarness")).deploy(); });
  const call = (k, s, d, r) => bs.call(E(k), E(s), Math.round(d * DAY), E(r)).then((x) => f(x));

  describe("matches scipy on every reference case (within 2e-6)", () => {
    for (const c of cases) {
      it(`k=${c.k} sigma=${c.s} ${c.d}d r=${c.r}`, async () => {
        expect(await call(c.k, c.s, c.d, c.r)).to.be.closeTo(c.c, 2e-6);
      });
    }
  });

  describe("normal CDF", () => {
    for (const x of [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 2.5, 3, 4]) {
      it(`is symmetric at ±${x}`, async () => {
        const a = f(await bs.cdf(E(x))), b = f(await bs.cdf(E(-x)));
        expect(a + b).to.be.closeTo(1, 1e-9);
      });
    }
    const known = [[0, 0.5], [1, 0.841344746], [1.96, 0.975002105], [-1.645, 0.049984905], [2.326, 0.98999072], [-3, 0.001349898]];
    for (const [x, v] of known) {
      it(`N(${x}) = ${v}`, async () => { expect(f(await bs.cdf(E(x)))).to.be.closeTo(v, 2e-7); });
    }
    it("clamps to 0 and 1 far in the tails", async () => {
      expect(f(await bs.cdf(E(12)))).to.equal(1);
      expect(f(await bs.cdf(E(-12)))).to.equal(0);
    });
  });

  describe("at expiry it pays intrinsic value", () => {
    for (const [k, v] of [[0.9, 0.1], [0.75, 0.25], [1, 0], [1.1, 0]]) {
      it(`strike ${k} pays ${v}`, async () => { expect(f(await bs.call(E(k), E(0.5), 0, E(0.045)))).to.be.closeTo(v, 1e-12); });
    }
  });

  describe("rejects nonsense inputs", () => {
    it("zero strike", async () => { await expect(bs.call(0, E(0.5), DAY, E(0.045))).to.be.reverted; });
    it("zero vol", async () => { await expect(bs.call(E(1), 0, DAY, E(0.045))).to.be.reverted; });
  });

  describe("no-arbitrage bounds", () => {
    const grid = [[0.9, 0.3, 7], [1, 0.5, 7], [1.05, 0.5, 30], [1.2, 0.9, 30], [1, 0.2, 365], [1.5, 0.6, 90]];
    for (const [k, s, d] of grid) {
      it(`call never exceeds the stock (k=${k}, ${s}, ${d}d)`, async () => { expect(await call(k, s, d, 0.045)).to.be.lte(1); });
      it(`call is at least intrinsic value (k=${k}, ${s}, ${d}d)`, async () => {
        const lb = Math.max(0, 1 - k * Math.exp(-0.045 * d / 365));
        expect(await call(k, s, d, 0.045)).to.be.gte(lb - 1e-9);
      });
    }
  });

  describe("moves the right way", () => {
    it("more vol, higher price", async () => {
      let prev = 0;
      for (const s of [0.1, 0.2, 0.4, 0.8, 1.6]) { const v = await call(1.05, s, 30, 0.045); expect(v).to.be.gt(prev); prev = v; }
    });
    it("higher strike, lower price", async () => {
      let prev = 1;
      for (const k of [0.8, 0.95, 1, 1.05, 1.2, 1.5]) { const v = await call(k, 0.5, 30, 0.045); expect(v).to.be.lt(prev); prev = v; }
    });
    it("more time, higher price", async () => {
      let prev = 0;
      for (const d of [1, 7, 30, 90, 365]) { const v = await call(1.05, 0.5, d, 0.045); expect(v).to.be.gt(prev); prev = v; }
    });
  });
});
