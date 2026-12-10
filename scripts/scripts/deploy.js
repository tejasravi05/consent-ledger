// Deploys ConsentRegistry to whichever network --network selects.
//   npx hardhat run scripts/deploy.js --network sepolia
// Without --network it runs against Hardhat's in-process chain, which is a
// quick way to check the script still works before spending testnet gas.
const hre = require("hardhat");

async function main() {
  const registry = await hre.ethers.deployContract("ConsentRegistry");
  await registry.waitForDeployment();

  const address = await registry.getAddress();
  const { chainId } = await hre.ethers.provider.getNetwork();

  console.log(`ConsentRegistry deployed to ${address}`);
  console.log(`chainId ${chainId}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
