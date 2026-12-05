const { expect } = require("chai");
const { ethers } = require("hardhat");
const { P8, f, time } = require("./helpers");

describe("StrataOracle: Chainlink reads", function () {
  let h, feed;
  beforeEach(async () => {
    h = await (await ethers.getContractFactory("OracleHarness")).deploy();
    feed = await (await ethers.getContractFactory("MockFeed")).deploy();
  });
  const push = async (p, t) => { const id = await feed.push.staticCall(P8(p), t); await feed.push(P8(p), t); return id; };

  it("scales an 8-decimal answer to 18 decimals", async () => {
    await push(147.14204341, await time.latest());
    expect((await h.spot(feed, 3600))[0]).to.equal(ethers.parseUnits("147.14204341", 18));
  });
  it("refuses a price older than the allowed age", async () => {
    await push(150, (await time.latest()) - 7200);
    await expect(h.spot(feed, 3600)).to.be.reverted;
  });
  it("refuses a zero price", async () => {
    await push(0, await time.latest());
    await expect(h.spot(feed, 3600)).to.be.reverted;
  });
  it("accepts the first round at or after expiry", async () => {
    const t = await time.latest();
    await push(100, t - 100); const first = await push(110, t + 50); await push(120, t + 60);
    expect(f(await h.settlement(feed, first, t))).to.equal(110);
  });
  it("rejects a round published before expiry", async () => {
    const t = await time.latest();
    const early = await push(100, t - 100); await push(110, t + 50);
    await expect(h.settlement(feed, early, t)).to.be.reverted;
  });
  it("rejects a later, cherry-picked round", async () => {
    const t = await time.latest();
    await push(100, t - 100); await push(110, t + 50); const later = await push(130, t + 70);
    await expect(h.settlement(feed, later, t)).to.be.reverted;
  });
  it("accepts the very first round of a phase when it is after expiry", async () => {
    const t = await time.latest();
    const first = await push(105, t + 10);
    expect(f(await h.settlement(feed, first, t))).to.equal(105);
  });
  it("accepts a round published exactly at expiry", async () => {
    const t = await time.latest();
    await push(100, t - 1); const at = await push(101, t);
    expect(f(await h.settlement(feed, at, t))).to.equal(101);
  });
  it("reverts on a round that does not exist", async () => {
    await expect(h.settlement(feed, (1n << 64n) | 99n, 0)).to.be.reverted;
  });
});
