// Terminal commands for a deployed registry.
//
//   export CONSENT_REGISTRY=0x<deployed address>
//   npx hardhat consent:grant --provider 0xProvider --record patient-42 --days 30 --network sepolia
//   npx hardhat consent:check --patient 0xPatient --provider 0xProvider --record patient-42
//   npx hardhat consent:list  --patient 0xPatient
//
// Without --network these run against Hardhat's in-process chain, which is how
// the tests exercise them.
const { task, types } = require("hardhat/config");

const STATE_NAMES = ["none", "active", "expired", "revoked"];

/// A record id is hashed off-chain: keccak256 of the identifier the caller
/// already has (a document id, a CID). A 32-byte 0x value is used as-is.
function recordHash(value, ethers) {
  if (/^0x[0-9a-fA-F]{64}$/.test(value)) return value;
  return ethers.id(value);
}

function stateName(state) {
  return STATE_NAMES[Number(state)] || `unknown(${state})`;
}

function registryAddress() {
  const address = process.env.CONSENT_REGISTRY;
  if (!address) {
    throw new Error("set CONSENT_REGISTRY to the deployed ConsentRegistry address");
  }
  return address;
}

async function registry(hre) {
  return hre.ethers.getContractAt("ConsentRegistry", registryAddress());
}

function isoDate(seconds) {
  return new Date(Number(seconds) * 1000).toISOString();
}

task("consent:grant", "Grant a provider access to one record")
  .addParam("provider", "address of the provider")
  .addParam("record", "record id, or a 0x 32-byte hash")
  .addParam("days", "days until the consent expires", undefined, types.int)
  .setAction(async (args, hre) => {
    if (!process.env.CONSENT_REGISTRY) {
      console.error("set CONSENT_REGISTRY to the deployed ConsentRegistry address");
      process.exitCode = 1;
      return;
    }
    if (!Number.isInteger(args.days) || args.days < 1) {
      console.error("--days must be a whole number of days, 1 or more");
      process.exitCode = 1;
      return;
    }
    const contract = await registry(hre);
    const hash = recordHash(args.record, hre.ethers);
    const expiresAt = Math.floor(Date.now() / 1000) + args.days * 86400;
    const tx = await contract.grant(args.provider, hash, expiresAt);
    const receipt = await tx.wait();
    console.log(`granted ${args.provider} access to ${hash}`);
    console.log(`expires ${isoDate(expiresAt)}`);
    console.log(`transaction ${receipt.hash}`);
  });

task("consent:check", "Check whether a provider may see a record")
  .addParam("patient", "address of the patient")
  .addParam("provider", "address of the provider")
  .addParam("record", "record id, or a 0x 32-byte hash")
  .setAction(async (args, hre) => {
    if (!process.env.CONSENT_REGISTRY) {
      console.error("set CONSENT_REGISTRY to the deployed ConsentRegistry address");
      process.exitCode = 1;
      return;
    }
    const contract = await registry(hre);
    const hash = recordHash(args.record, hre.ethers);
    const state = await contract.consentState(args.patient, args.provider, hash);
    const expiry = await contract.consentExpiry(args.patient, args.provider, hash);
    const suffix = Number(expiry) > 0 ? `, expires ${isoDate(expiry)}` : "";
    console.log(`${stateName(state)}${suffix}`);
  });

task("consent:list", "List every consent a patient has granted")
  .addParam("patient", "address of the patient")
  .setAction(async (args, hre) => {
    if (!process.env.CONSENT_REGISTRY) {
      console.error("set CONSENT_REGISTRY to the deployed ConsentRegistry address");
      process.exitCode = 1;
      return;
    }
    const contract = await registry(hre);
    const count = await contract.consentCount(args.patient);
    if (count === 0n) {
      console.log("no consents granted");
      return;
    }
    for (let index = 0n; index < count; index += 1n) {
      const entry = await contract.consentAt(args.patient, index);
      const expiry = await contract.consentExpiry(args.patient, entry.provider, entry.recordHash);
      const when = Number(expiry) > 0 ? ` expires ${isoDate(expiry)}` : "";
      console.log(`${index} ${entry.provider} ${entry.recordHash} ${stateName(entry.state)}${when}`);
    }
  });

module.exports = { recordHash, stateName };
