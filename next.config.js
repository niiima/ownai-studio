const { networkInterfaces } = require("os");

// The addresses of this computer, such as 192.168.1.20.
const ownAddresses = Object.values(networkInterfaces())
  .flat()
  .filter(({ family }) => family === "IPv4")
  .map(({ address }) => address);

module.exports = {
  // Without this, "next dev" reloads the page again and again when it is
  // opened at one of these addresses instead of localhost.
  allowedDevOrigins: ownAddresses,
  // The dev badge would cover the settings button. Errors still show.
  devIndicators: false,
  // These two stop "next dev" from writing an AGENTS.md file into the project.
  agentRules: false,
  experimental: { agentUpgrade: false },

  compiler: {
    // Enables the styled-components SWC transform
    styledComponents: true,
  },
  // experimental: { appDir: true },
  // webpack(config) {
  //   config.experiments = { ...config.experiments, topLevelAwait: true };
  //   return config;
  // },
};
