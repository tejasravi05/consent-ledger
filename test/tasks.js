const { expect } = require("chai");
const { ethers, run } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");
const { recordHash, stateName } = require("../scripts/tasks");

describe("terminal tasks", function () {
  let registry, patient, provider, other;
  let printed;

  beforeEach(async function () {
    [patient, provider, other] = await ethers.getSigners();
    registry = await (await ethers.getContractFactory("ConsentRegistry")).deploy();
    await registry.waitForDeployment();
    process.env.CONSENT_REGISTRY = await registry.getAddress();

    printed = [];
    this.originalLog = console.log;
    console.log = (...args) => printed.push(args.join(" "));
  });

  afterEach(function () {
    console.log = this.originalLog;
    delete process.env.CONSENT_REGISTRY;
  });

  it("hashes a record id and passes a 32-byte hash through unchanged", function () {
    expect(recordHash("patient-42", ethers)).to.equal(ethers.id("patient-42"));
    const hash = ethers.id("already-a-hash");
    expect(recordHash(hash, ethers)).to.equal(hash);
  });

  it("names each consent state", function () {
    expect([0, 1, 2, 3].map(stateName)).to.deep.equal(["none", "active", "expired", "revoked"]);
  });

  it("grants through the command and says so", async function () {
    await run("consent:grant", { provider: provider.address, record: "patient-42", days: 30 });

    const hash = ethers.id("patient-42");
    expect(await registry.hasConsent(patient.address, provider.address, hash)).to.equal(true);
    const out = printed.join("\n");
    expect(out).to.contain("granted");
    expect(out).to.contain("transaction 0x");
  });

  it("checks a consent and prints its state and expiry", async function () {
    const hash = ethers.id("patient-42");
    await registry.connect(patient).grant(provider.address, hash, (await time.latest()) + 3600);

    await run("consent:check", { patient: patient.address, provider: provider.address, record: "patient-42" });
    expect(printed.join("\n")).to.match(/^active, expires /);
  });

  it("says none for a consent that was never granted", async function () {
    await run("consent:check", { patient: patient.address, provider: provider.address, record: "nothing" });
    expect(printed.join("\n")).to.equal("none");
  });

  it("lists what the patient granted, and says when there is nothing", async function () {
    await run("consent:list", { patient: patient.address });
    expect(printed.join("\n")).to.equal("no consents granted");

    await run("consent:grant", { provider: provider.address, record: "patient-42", days: 1 });
    await run("consent:grant", { provider: other.address, record: "patient-43", days: 1 });
    printed.length = 0;

    await run("consent:list", { patient: patient.address });
    const lines = printed.filter((line) => /^\d+ /.test(line));
    expect(lines).to.have.length(2);
    // the contract returns checksummed addresses, so compare without case
    expect(lines[0].toLowerCase()).to.contain(provider.address.toLowerCase());
    expect(lines[0]).to.contain("active");
    expect(lines[1].toLowerCase()).to.contain(other.address.toLowerCase());
  });

  it("refuses a duration that is not at least one day", async function () {
    const errors = [];
    const originalError = console.error;
    console.error = (...args) => errors.push(args.join(" "));
    try {
      await run("consent:grant", { provider: provider.address, record: "patient-42", days: 0 });
    } finally {
      console.error = originalError;
    }
    expect(errors.join("")).to.contain("--days");
    expect(process.exitCode).to.equal(1);
    process.exitCode = 0;
    expect(await registry.consentCount(patient.address)).to.equal(0);
  });

  it("shows when each listed consent expires", async function () {
    await run("consent:grant", { provider: provider.address, record: "patient-42", days: 2 });
    printed.length = 0;
    await run("consent:list", { patient: patient.address });
    const line = printed.find((entry) => /^0 /.test(entry));
    expect(line).to.contain("expires");
  });

  it("says what to set, and fails, when no address is configured", async function () {
    delete process.env.CONSENT_REGISTRY;
    const errors = [];
    const originalError = console.error;
    console.error = (...args) => errors.push(args.join(" "));
    try {
      await run("consent:check", { patient: patient.address, provider: provider.address, record: "x" });
    } finally {
      console.error = originalError;
    }
    expect(errors.join("")).to.contain("CONSENT_REGISTRY");
    expect(process.exitCode).to.equal(1);
    process.exitCode = 0;
  });
});
