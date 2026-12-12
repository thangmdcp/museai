"use strict";

const path = require("path");
const { MuseServer } = require("./server");

async function main() {
  if (process.env.MUSE_ALLOW_PLAINTEXT !== "1") {
    throw new Error("CLI mode uses plaintext storage. Use the encrypted desktop app, or explicitly set MUSE_ALLOW_PLAINTEXT=1 with a separate MUSE_DATA_DIR.");
  }
  const port = Number(process.env.PORT || 18638);
  const srv = new MuseServer({
    rootDir: path.resolve(__dirname, ".."),
    port,
    dataDir: process.env.MUSE_DATA_DIR || path.resolve(__dirname, "..", "cli-data"),
  });
  const url = await srv.start();
  console.log("=========================================================");
  console.log("  Muse Studio Server đã khởi động!");
  console.log(`  Giao diện quản trị: ${url}`);
  console.log(`  OpenAI Base URL   : ${url}/v1`);
  console.log(`  Admin token: ${srv.adminToken}`);
  console.log(`  API Key           : ${srv.store.settings.apiKey}`);
  console.log("=========================================================");
}

if (require.main === module) {
  main().catch((err) => {
    console.error("Lỗi khởi chạy server:", err);
    process.exit(1);
  });
}
