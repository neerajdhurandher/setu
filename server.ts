import { X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type RequestListener } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { networkInterfaces } from "node:os";
import next from "next";
import { HistoryStore } from "./database/history";
import { createSignalingServer, isLocalAddress } from "./services/signaling";
import { loadDeploymentConfig, isLoopback } from "./services/public-config";
import { createPublicSignalingServer } from "./services/public-signaling";

async function main() {
  const config = loadDeploymentConfig();
  if (
    config.mode === "lan" &&
    process.env.SETU_PIN &&
    !/^[0-9]{4,8}$/.test(process.env.SETU_PIN)
  )
    throw new Error("SETU_PIN must be 4 to 8 digits.");
  const port = Number(process.env.PORT ?? 3000);
  const dev = process.env.NODE_ENV !== "production";
  const localHttps = process.env.SETU_LOCAL_HTTPS === "1";
  const httpsLan = process.env.SETU_HTTPS_LAN === "1";
  if (httpsLan && !localHttps)
    throw new Error("SETU_HTTPS_LAN requires SETU_LOCAL_HTTPS=1.");
  if (localHttps && (!dev || config.mode !== "lan"))
    throw new Error(
      "SETU_LOCAL_HTTPS is only available in LAN development mode.",
    );
  const httpsOptions = localHttps
    ? {
        key: readFileSync(".certs/localhost-key.pem"),
        cert: readFileSync(".certs/localhost.pem"),
      }
    : undefined;
  const certificate =
    httpsLan && httpsOptions ? new X509Certificate(httpsOptions.cert) : null;
  const app = next({ dev, hostname: "0.0.0.0", port });
  const getAddresses = () => {
    if (localHttps && !httpsLan) return [];
    const addresses = Object.values(networkInterfaces())
      .flat()
      .filter(
        (address) =>
          address &&
          address.family === "IPv4" &&
          !address.internal &&
          isLocalAddress(address.address) &&
          (!certificate || certificate.checkIP(address.address)),
      )
      .map(
        (address) =>
          `${localHttps ? "https" : "http"}://${address!.address}:${port}`,
      );
    if (config.mode === "lan" && !localHttps && process.env.SETU_PUBLIC_URL) {
      const publicUrl = new URL(process.env.SETU_PUBLIC_URL);
      if (!["http:", "https:"].includes(publicUrl.protocol))
        throw new Error("SETU_PUBLIC_URL must use HTTP or HTTPS.");
      addresses.unshift(publicUrl.origin);
    }
    return addresses;
  };
  const initialAddresses = config.mode === "lan" ? getAddresses() : [];
  if (httpsLan && initialAddresses.length === 0)
    throw new Error(
      "The HTTPS certificate does not cover any current LAN address. Regenerate it with your LAN IP.",
    );
  await app.prepare();
  const handle = app.getRequestHandler();
  const history = config.mode === "lan" ? new HistoryStore() : undefined;
  let publicBackend: ReturnType<typeof createPublicSignalingServer> | undefined;
  const requestListener: RequestListener = (request, response) => {
    const path = request.url?.split("?")[0];
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("X-Frame-Options", "DENY");
    response.setHeader("Referrer-Policy", "no-referrer");
    if (config.mode === "public") {
      if (publicBackend!.handleRequest(request, response)) return;
    } else if (
      path === "/healthz" &&
      request.method === "GET" &&
      isLoopback(request.socket.remoteAddress ?? "")
    ) {
      response
        .writeHead(200, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        })
        .end('{"ok":true}');
      return;
    } else if (!isLocalAddress(request.socket.remoteAddress ?? "")) {
      response.writeHead(403).end("Setu is only available on a local network.");
      return;
    }
    if (config.mode === "lan" && path === "/api/config") {
      response
        .writeHead(request.method === "GET" ? 200 : 405, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        })
        .end(
          request.method === "GET"
            ? '{"mode":"lan"}'
            : '{"error":"Method not allowed."}',
        );
      return;
    }
    handle(request, response).catch(() => {
      console.error("Request failed.");
      if (!response.headersSent) response.writeHead(500);
      response.end("Something went wrong.");
    });
  };
  const server = httpsOptions
    ? createHttpsServer(httpsOptions, requestListener)
    : createServer(requestListener);
  const io =
    config.mode === "public"
      ? (publicBackend = createPublicSignalingServer(server, config)).io
      : createSignalingServer(server, history!, getAddresses);
  server.on("error", (error) => {
    if (config.mode === "public")
      console.error("Cannot start Setu. Check the configured PORT.");
    else
      console.error(
        "Cannot start Setu. Choose another PORT if it is already in use.",
        error,
      );
    process.exit(1);
  });
  server.listen(port, localHttps && !httpsLan ? "127.0.0.1" : "0.0.0.0", () => {
    console.log(
      `\nSetu is ready: ${localHttps ? "https" : "http"}://localhost:${port}`,
    );
    initialAddresses.forEach((address) =>
      console.log(`On your Wi-Fi: ${address}`),
    );
  });
  const shutdown = () => {
    io.close(() => {
      history?.close();
      app.close().finally(() => process.exit(0));
    });
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

main().catch((error: unknown) => {
  console.error("Cannot start Setu. Check deployment configuration and build.");
  if (process.env.NODE_ENV !== "production") console.error(error);
  process.exit(1);
});
