function resolveGatewayUrl(): string | null {
  const raw = process.env.BLOCKCHAIN_GATEWAY_URL?.trim();
  if (raw === "0" || raw === "false") return null;
  return raw || "http://localhost:8080/api/weed-detection";
}

/** POST body must include scan_id (gateway + chaincode contract). */
export async function syncWeedRecordToBlockchain(
  body: Record<string, unknown>
): Promise<void> {
  const gatewayUrl = resolveGatewayUrl();
  if (!gatewayUrl) {
    return;
  }
  if (!body.scan_id) {
    console.warn("[weed] blockchain: skip, missing scan_id");
    return;
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);

  try {
    const res = await fetch(gatewayUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const text = await res.text();
    if (!res.ok) {
      console.error("[weed] blockchain gateway HTTP", res.status, text.slice(0, 500));
      return;
    }
    console.log("[weed] blockchain:", text.slice(0, 200));
  } catch (err) {
    console.error("[weed] blockchain gateway:", err);
  } finally {
    clearTimeout(timer);
  }
}
