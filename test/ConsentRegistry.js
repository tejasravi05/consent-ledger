const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

describe("ConsentRegistry", function () {
  let registry, patient, provider, other;
  const recordHash = ethers.id("record-001");

  beforeEach(async function () {
    [patient, provider, other] = await ethers.getSigners();
    registry = await (await ethers.getContractFactory("ConsentRegistry")).deploy();
  });

  async function expiryIn(seconds) {
    return (await time.latest()) + seconds;
  }

  it("has no consent by default", async function () {
    expect(await registry.hasConsent(patient.address, provider.address, recordHash)).to.equal(false);
  });

  it("grants consent and emits an event", async function () {
    const expiresAt = await expiryIn(3600);
    await expect(registry.connect(patient).grant(provider.address, recordHash, expiresAt))
      .to.emit(registry, "ConsentGranted")
      .withArgs(patient.address, provider.address, recordHash, expiresAt);
    expect(await registry.hasConsent(patient.address, provider.address, recordHash)).to.equal(true);
    expect(await registry.consentExpiry(patient.address, provider.address, recordHash)).to.equal(expiresAt);
  });

  it("scopes consent to one provider and one record", async function () {
    await registry.connect(patient).grant(provider.address, recordHash, await expiryIn(3600));
    expect(await registry.hasConsent(patient.address, other.address, recordHash)).to.equal(false);
    expect(await registry.hasConsent(patient.address, provider.address, ethers.id("record-002"))).to.equal(false);
  });

  it("expires after the expiry time", async function () {
    await registry.connect(patient).grant(provider.address, recordHash, await expiryIn(3600));
    await time.increase(3601);
    expect(await registry.hasConsent(patient.address, provider.address, recordHash)).to.equal(false);
  });

  it("rejects an expiry in the past", async function () {
    await expect(
      registry.connect(patient).grant(provider.address, recordHash, await expiryIn(-10))
    ).to.be.revertedWithCustomError(registry, "InvalidExpiry");
  });

  it("rejects an empty record hash", async function () {
    await expect(
      registry.connect(patient).grant(provider.address, ethers.ZeroHash, await expiryIn(3600))
    ).to.be.revertedWithCustomError(registry, "InvalidRecord");
  });

  it("rejects the zero address and self as provider", async function () {
    const expiresAt = await expiryIn(3600);
    await expect(
      registry.connect(patient).grant(ethers.ZeroAddress, recordHash, expiresAt)
    ).to.be.revertedWithCustomError(registry, "InvalidProvider");
    await expect(
      registry.connect(patient).grant(patient.address, recordHash, expiresAt)
    ).to.be.revertedWithCustomError(registry, "InvalidProvider");
  });

  it("lets the patient revoke, and emits an event", async function () {
    await registry.connect(patient).grant(provider.address, recordHash, await expiryIn(3600));
    await expect(registry.connect(patient).revoke(provider.address, recordHash))
      .to.emit(registry, "ConsentRevoked")
      .withArgs(patient.address, provider.address, recordHash);
    expect(await registry.hasConsent(patient.address, provider.address, recordHash)).to.equal(false);
  });

  it("cannot revoke a consent that does not exist or is already revoked", async function () {
    await expect(
      registry.connect(patient).revoke(provider.address, recordHash)
    ).to.be.revertedWithCustomError(registry, "NoActiveConsent");
    await registry.connect(patient).grant(provider.address, recordHash, await expiryIn(3600));
    await registry.connect(patient).revoke(provider.address, recordHash);
    await expect(
      registry.connect(patient).revoke(provider.address, recordHash)
    ).to.be.revertedWithCustomError(registry, "NoActiveConsent");
  });

  it("only affects the caller's own consents", async function () {
    await registry.connect(patient).grant(provider.address, recordHash, await expiryIn(3600));
    await expect(
      registry.connect(other).revoke(provider.address, recordHash)
    ).to.be.revertedWithCustomError(registry, "NoActiveConsent");
    expect(await registry.hasConsent(patient.address, provider.address, recordHash)).to.equal(true);
  });

  it("reports None for a consent that was never granted", async function () {
    expect(await registry.consentState(patient.address, provider.address, recordHash)).to.equal(0); // None
  });

  it("reports Active while a consent is live", async function () {
    await registry.connect(patient).grant(provider.address, recordHash, await expiryIn(3600));
    expect(await registry.consentState(patient.address, provider.address, recordHash)).to.equal(1); // Active
  });

  it("reports Expired once the expiry passes", async function () {
    await registry.connect(patient).grant(provider.address, recordHash, await expiryIn(3600));
    await time.increase(3601);
    expect(await registry.consentState(patient.address, provider.address, recordHash)).to.equal(2); // Expired
    expect(await registry.hasConsent(patient.address, provider.address, recordHash)).to.equal(false);
  });

  it("reports Revoked, and keeps reporting Revoked after the expiry passes", async function () {
    await registry.connect(patient).grant(provider.address, recordHash, await expiryIn(3600));
    await registry.connect(patient).revoke(provider.address, recordHash);
    expect(await registry.consentState(patient.address, provider.address, recordHash)).to.equal(3); // Revoked
    await time.increase(3601);
    expect(await registry.consentState(patient.address, provider.address, recordHash)).to.equal(3); // still Revoked
  });

  it("reports Active again after a fresh grant following a revoke", async function () {
    await registry.connect(patient).grant(provider.address, recordHash, await expiryIn(3600));
    await registry.connect(patient).revoke(provider.address, recordHash);
    await registry.connect(patient).grant(provider.address, recordHash, await expiryIn(7200));
    expect(await registry.consentState(patient.address, provider.address, recordHash)).to.equal(1); // Active
  });

  it("allows granting again after a revoke", async function () {
    await registry.connect(patient).grant(provider.address, recordHash, await expiryIn(3600));
    await registry.connect(patient).revoke(provider.address, recordHash);
    await registry.connect(patient).grant(provider.address, recordHash, await expiryIn(7200));
    expect(await registry.hasConsent(patient.address, provider.address, recordHash)).to.equal(true);
  });
  it("lists the consents a patient has granted, in the order they were first granted", async function () {
    const otherRecord = ethers.id("record-002");
    await registry.connect(patient).grant(provider.address, recordHash, await expiryIn(3600));
    await registry.connect(patient).grant(other.address, recordHash, await expiryIn(3600));
    await registry.connect(patient).grant(provider.address, otherRecord, await expiryIn(3600));

    expect(await registry.consentCount(patient.address)).to.equal(3);
    const first = await registry.consentAt(patient.address, 0);
    expect(first.provider).to.equal(provider.address);
    expect(first.recordHash).to.equal(recordHash);
    expect(first.state).to.equal(1); // Active
    const third = await registry.consentAt(patient.address, 2);
    expect(third.provider).to.equal(provider.address);
    expect(third.recordHash).to.equal(otherRecord);
  });

  it("keeps one entry when the same pair is granted again", async function () {
    await registry.connect(patient).grant(provider.address, recordHash, await expiryIn(3600));
    await registry.connect(patient).grant(provider.address, recordHash, await expiryIn(7200));
    expect(await registry.consentCount(patient.address)).to.equal(1);
  });

  it("keeps revoked and expired consents in the list with their state", async function () {
    const otherRecord = ethers.id("record-002");
    await registry.connect(patient).grant(provider.address, recordHash, await expiryIn(3600));
    await registry.connect(patient).grant(provider.address, otherRecord, await expiryIn(3600));
    await registry.connect(patient).revoke(provider.address, recordHash);
    await time.increase(3601);

    expect(await registry.consentCount(patient.address)).to.equal(2);
    expect((await registry.consentAt(patient.address, 0)).state).to.equal(3); // Revoked
    expect((await registry.consentAt(patient.address, 1)).state).to.equal(2); // Expired
  });

  it("keeps each patient's list separate and rejects an index past the end", async function () {
    await registry.connect(patient).grant(provider.address, recordHash, await expiryIn(3600));
    expect(await registry.consentCount(other.address)).to.equal(0);
    await expect(registry.consentAt(patient.address, 1))
      .to.be.revertedWithCustomError(registry, "NoSuchConsent")
      .withArgs(1);
  });

  it("says which index was missing when the list is empty", async function () {
    await expect(registry.consentAt(patient.address, 0))
      .to.be.revertedWithCustomError(registry, "NoSuchConsent")
      .withArgs(0);
  });
});
