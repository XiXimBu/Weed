import type { StreamInput } from "../services/weed.service";

export type ValidateFail = { ok: false; message: string; status?: number };
export type ValidateOk<T> = { ok: true; data: T };
export type ValidateResult<T> = ValidateOk<T> | ValidateFail;

const fail = (message: string, status = 400): ValidateFail => ({
  ok: false,
  message,
  status,
});

const ok = <T>(data: T): ValidateOk<T> => ({ ok: true, data });

const toNum = (value: unknown): number | null => {
  if (value === undefined || value === null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

export const validateChartLimit = (limitRaw: unknown): ValidateResult<number> => {
  if (limitRaw === undefined || limitRaw === "") {
    return ok(30);
  }
  const n = toNum(limitRaw);
  if (n === null || n < 1) {
    return fail("limit phai la so nguyen duong");
  }
  return ok(Math.min(Math.floor(n), 100));
};

export const validateFrameVersion = (
  versionRaw: unknown
): ValidateResult<number | undefined> => {
  if (versionRaw === undefined || versionRaw === "") {
    return ok(undefined);
  }
  const n = toNum(versionRaw);
  if (n === null || n < 0) {
    return fail("v phai la so khong am");
  }
  return ok(Math.floor(n));
};

export const validateStreamBody = (body: unknown): ValidateResult<StreamInput> => {
  if (!body || typeof body !== "object") {
    return fail("Body khong hop le");
  }

  const raw = body as Record<string, unknown>;
  const hasCount =
    raw.currentWeeds !== undefined ||
    raw.totalWeeds !== undefined ||
    raw.quantity !== undefined;

  if (!hasCount) {
    return fail("Thieu currentWeeds, totalWeeds hoac quantity");
  }

  const current =
    toNum(raw.currentWeeds) ?? toNum(raw.quantity) ?? 0;
  const total = toNum(raw.totalWeeds) ?? 0;
  const confidence = toNum(raw.confidence) ?? 0;

  if (current < 0 || total < 0 || confidence < 0 || confidence > 1) {
    return fail("Gia tri so khong hop le");
  }

  const data: StreamInput = {
    currentWeeds: Math.floor(current),
    totalWeeds: Math.floor(total),
    quantity: Math.floor(current),
    confidence,
    alertSent: Boolean(raw.alertSent),
  };

  if (typeof raw.detectedAt === "string") data.detectedAt = raw.detectedAt;
  if (typeof raw.source === "string") data.source = raw.source;
  if (typeof raw.farmId === "string") data.farmId = raw.farmId;
  if (typeof raw.recordId === "string") data.recordId = raw.recordId;
  if (typeof raw.weedType === "string") data.weedType = raw.weedType;
  if (typeof raw.imageBase64 === "string" && raw.imageBase64.length > 0) {
    data.imageBase64 = raw.imageBase64;
  }

  return ok(data);
};

export const validateCameraMode = (
  body: unknown
): ValidateResult<"demo" | "realtime"> => {
  if (!body || typeof body !== "object") {
    return fail('Thieu mode: "demo" | "realtime"');
  }

  const mode = String((body as Record<string, unknown>).mode || "")
    .trim()
    .toLowerCase();

  if (mode !== "demo" && mode !== "realtime") {
    return fail('mode phai la "demo" hoac "realtime"');
  }

  return ok(mode as "demo" | "realtime");
};

export const isValidateFail = <T>(
  result: ValidateResult<T>
): result is ValidateFail => !result.ok;
