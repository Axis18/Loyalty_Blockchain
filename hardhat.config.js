
require("@nomicfoundation/hardhat-toolbox");
require("@nomicfoundation/hardhat-verify");
require("dotenv").config();

const networks = {
  hardhat: {
    allowUnlimitedContractSize: true,
  },

  localhost: {
    url: "http://127.0.0.1:8545",
    chainId: 31337,
  },
};

if (
  process.env.SEPOLIA_RPC_URL &&
  process.env.DEPLOYER_PRIVATE_KEY
) {
  networks.sepolia = {
    url: process.env.SEPOLIA_RPC_URL,
    chainId: 11155111,
    accounts: [process.env.DEPLOYER_PRIVATE_KEY],
  };
}

module.exports = {
  solidity: {
    version: "0.8.28",

    settings: {
      optimizer: {
        enabled: true,
        runs: 200,
      },

      evmVersion: "cancun",

      modelChecker: {
        engine: "chc",
        targets: [
          "assert",
          "underflow",
          "overflow",
          "divByZero",
          "outOfBounds",
        ],
        timeout: 20000,
      },
    },
  },

  networks,

  etherscan: {
    apiKey: process.env.ETHERSCAN_API_KEY || "",
  },

  sourcify: {
    enabled: false,
  },
};
