import fs from "fs";
import path from "path";

const COOLDOWN_SEC = Number(process.env.ALERT_COOLDOWN || 20);
let lastAlertAt = 0;

const getConfig = () => {
  const token = (process.env.TELEGRAM_TOKEN || "").trim().replace(/^"|"$/g, "");
  const chatId = (process.env.CHAT_ID || "").trim().replace(/^"|"$/g, "");
  return { token, chatId };
};

export interface WeedAlertPayload {
  imageBuffer: Buffer;
  currentWeeds: number;
  totalWeeds: number;
  confidence: number;
  source?: string;
  detectedAt?: Date;
}

export const isTelegramEnabled = (): boolean => {
  const { token, chatId } = getConfig();
  return Boolean(token && chatId);
};

export const sendWeedAlert = async (
  payload: WeedAlertPayload
): Promise<boolean> => {
  const { token, chatId } = getConfig();
  if (!token || !chatId) {
    console.log("Telegram not configured, skip alert");
    return false;
  }

  const now = Date.now();
  if (now - lastAlertAt < COOLDOWN_SEC * 1000) {
    console.log(`Telegram cooldown (${COOLDOWN_SEC}s)`);
    return false;
  }

  const detectedAt = payload.detectedAt ?? new Date();
  const timeStr = detectedAt.toLocaleString("vi-VN");
  const caption = [
    "CANH BAO CO DAI!",
    "",
    `Thoi gian: ${timeStr}`,
    `Hien tai: ${payload.currentWeeds} cay`,
    `Tong co dai: ${payload.totalWeeds} cay`,
    `Do tin cay: > ${(payload.confidence * 100).toFixed(0)}%`,
    payload.source ? `Nguon: ${payload.source}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const screenshotsDir = path.resolve(__dirname, "../public/screenshots");
    fs.mkdirSync(screenshotsDir, { recursive: true });
    const filename = `weed_${Date.now()}.jpg`;
    const filepath = path.join(screenshotsDir, filename);
    fs.writeFileSync(filepath, payload.imageBuffer);

    const form = new FormData();
    form.append("chat_id", chatId);
    form.append("caption", caption);
    form.append(
      "photo",
      new Blob([new Uint8Array(payload.imageBuffer)], { type: "image/jpeg" }),
      filename
    );

    const res = await fetch(
      `https://api.telegram.org/bot${token}/sendPhoto`,
      { method: "POST", body: form }
    );

    if (!res.ok) {
      console.error("Telegram error:", res.status, await res.text());
      return false;
    }

    lastAlertAt = now;
    console.log("Telegram alert sent");
    return true;
  } catch (error) {
    console.error(
      "Telegram send failed:",
      error instanceof Error ? error.message : error
    );
    return false;
  }
};
