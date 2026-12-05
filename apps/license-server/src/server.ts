import crypto from "node:crypto";
import http from "node:http";

export interface LicenseClaims {
  userId: string;
  tier: "free" | "pro";
  monthlyQuota: number;
  expiresAt: string;
}

export function signLicense(claims: LicenseClaims, secret: string): string {
  const payload = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyLicense(token: string, secret: string, now = new Date()): LicenseClaims | null {
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expected);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as LicenseClaims;
  if (new Date(claims.expiresAt).getTime() <= now.getTime()) {
    return null;
  }
  return claims;
}

export function createLicenseServer(secret: string): http.Server {
  return http.createServer((req, res) => {
    if (req.method === "GET" && req.url === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (req.method === "POST" && req.url === "/v1/licenses/verify") {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        try {
          const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { token?: string };
          const claims = body.token ? verifyLicense(body.token, secret) : null;
          res.writeHead(claims ? 200 : 401, { "Content-Type": "application/json" });
          res.end(JSON.stringify(claims ? { valid: true, claims } : { valid: false }));
        } catch {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ valid: false }));
        }
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });
}
