require("@nomicfoundation/hardhat-toolbox");
module.exports = {
  solidity: { version: "0.8.28", settings: { optimizer: { enabled: true, runs: 200 }, viaIR: true, evmVersion: "cancun" } },
  networks: {
    baseSepolia: { url: process.env.BASE_SEPOLIA_RPC || "https://sepolia.base.org", accounts: process.env.PK ? [process.env.PK] : [] },
    base: { url: process.env.BASE_RPC || "https://mainnet.base.org", accounts: process.env.PK ? [process.env.PK] : [] },
  },
};
