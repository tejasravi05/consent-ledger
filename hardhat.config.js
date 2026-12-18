require("@nomicfoundation/hardhat-toolbox");
require("./scripts/tasks");

// Network settings come from the environment so no keys are ever committed.
//   export SEPOLIA_RPC_URL=https://sepolia.infura.io/v3/<your-key>
//   export SEPOLIA_PRIVATE_KEY=0x<your-key>
// The .env file is gitignored; see the README for the deploy steps.
const SEPOLIA_RPC_URL = process.env.SEPOLIA_RPC_URL ?? "";
const SEPOLIA_PRIVATE_KEY = process.env.SEPOLIA_PRIVATE_KEY ?? "";

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.24",
    settings: { optimizer: { enabled: true, runs: 200 } },
  },
  networks: {
    sepolia: {
      url: SEPOLIA_RPC_URL,
      accounts: SEPOLIA_PRIVATE_KEY ? [SEPOLIA_PRIVATE_KEY] : [],
    },
  },
};
