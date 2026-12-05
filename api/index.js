let app = null;
let bootError = null;

try {
  const loaded = require("../lib/server.cjs").default;
  if (typeof loaded === "function") {
    app = loaded;
  } else {
    bootError = new Error("The API entry did not start.");
  }
} catch (error) {
  bootError = error;
}

module.exports = function handler(req, res) {
  if (app === null) {
    const message = bootError instanceof Error ? bootError.message : "The API did not start.";
    console.error(message);
    res.statusCode = 500;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ error: { code: "CONFIG", message } }));
    return;
  }
  return app(req, res);
};
