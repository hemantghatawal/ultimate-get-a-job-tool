import { createServer } from "node:http";
import { randomBytes, createHash } from "node:crypto";
import { saveGmailTokens } from "../apps/worker/src/gmail";
const clientId = process.env.GMAIL_CLIENT_ID,
  clientSecret = process.env.GMAIL_CLIENT_SECRET;
if (!clientId || !clientSecret)
  throw Error(
    "Set GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET for a Google Desktop OAuth client in .env first.",
  );
const state = randomBytes(32).toString("base64url"),
  verifier = randomBytes(32).toString("base64url");
let redirect = "";
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", redirect);
    if (url.pathname !== "/oauth2callback") {
      res.writeHead(404);
      res.end();
      return;
    }
    if (url.searchParams.get("state") !== state)
      throw Error("Invalid OAuth state");
    const code = url.searchParams.get("code");
    if (!code) throw Error("Authorization was not granted");
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        redirect_uri: redirect,
        grant_type: "authorization_code",
        code_verifier: verifier,
      }),
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw Error("Token exchange failed");
    const tokens = await response.json();
    if (!tokens.refresh_token)
      throw Error("No offline token returned; reconnect with consent");
    await saveGmailTokens({
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      expires_at: Date.now() + tokens.expires_in * 1000,
    });
    res.setHeader("Content-Type", "text/plain");
    res.end(
      "Gmail connected for read-only application tracking. You can close this tab.",
    );
    console.log(
      "Gmail connected. Credentials saved only in the protected local runtime directory.",
    );
    server.close();
    clearTimeout(timer);
  } catch {
    res.writeHead(400, { "Content-Type": "text/plain" });
    res.end(
      "Connection failed. Restart the local connection command. No credentials were logged.",
    );
  }
});
await new Promise<void>((resolve, reject) => {
  server.once("error", reject);
  server.listen(0, "127.0.0.1", resolve);
});
const address = server.address() as { port: number };
redirect = `http://127.0.0.1:${address.port}/oauth2callback`;
const params = new URLSearchParams({
  client_id: clientId,
  redirect_uri: redirect,
  response_type: "code",
  scope: "https://www.googleapis.com/auth/gmail.readonly",
  access_type: "offline",
  prompt: "consent",
  state,
  code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  code_challenge_method: "S256",
});
console.log(
  "Open this official Google consent URL in your browser to authorize read-only application tracking:",
);
console.log("https://accounts.google.com/o/oauth2/v2/auth?" + params);
const timer = setTimeout(() => {
  console.log("Connection timed out. Run the command again when ready.");
  server.close();
}, 600000);
