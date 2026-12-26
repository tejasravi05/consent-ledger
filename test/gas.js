// A ceiling on what the two writes cost. Not a benchmark: a guard, so a change
// that quietly makes a grant expensive for a patient shows up here.
const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

describe("gas", function () {
  let registry, patient, provider;
  const recordHash = ethers.id("record-001");

  beforeEach(async function () {
    [patient, provider] = await ethers.getSigners();
    registry = await (await ethers.getContractFactory("ConsentRegistry")).deploy();
  });

  async function gasOf(tx) {
    return (await tx.wait()).gasUsed;
  }

  it("keeps a first grant, a repeat grant and a revoke within their ceilings", async function () {
    const expiresAt = (await time.latest()) + 3600;

    const first = await gasOf(await registry.connect(patient).grant(provider.address, recordHash, expiresAt));
    const repeat = await gasOf(await registry.connect(patient).grant(provider.address, recordHash, expiresAt + 60));
    const revoke = await gasOf(await registry.connect(patient).revoke(provider.address, recordHash));

    console.log(`      first grant ${first} gas, repeat ${repeat} gas, revoke ${revoke} gas`);

    expect(first).to.be.lessThan(150000);
    // the second grant reuses the index entry, so it must not cost more than the first
    expect(repeat).to.be.lessThanOrEqual(first);
    expect(revoke).to.be.lessThan(60000);
  });
});
