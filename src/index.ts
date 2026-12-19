import { createApp } from "./app.js";
import { ensureAdminUser } from "./config/bootstrap.js";
import { connectDB, disconnectDB } from "./config/db.js";
import { env } from "./config/env.js";

async function bootstrap(): Promise<void> {
  await connectDB();
  await ensureAdminUser();

  const app = createApp();
  const server = app.listen(env.port, () => {
    console.log(`[server] PixelMart API running on http://localhost:${env.port}`);
    console.log(`[server] CORS client origin: ${env.clientUrl}`);
  });

  const shutdown = (signal: string) => {
    console.log(`\n[server] ${signal} received — shutting down gracefully...`);
    server.close(() => {
      void disconnectDB().finally(() => process.exit(0));
    });
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

bootstrap().catch((error) => {
  console.error("[server] Failed to start PixelMart API:", error);
  process.exit(1);
});

export { createApp };
