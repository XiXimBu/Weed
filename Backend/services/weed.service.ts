import { spawn, ChildProcess } from "child_process";
import path from "path";
import { syncWeedRecordToBlockchain } from "../helpers/blockchain.helper";
import { sendWeedAlert } from "../helpers/telegram.helper";
import Weed from "../models/weed.model";

export interface LiveMetrics {
  currentWeeds: number;
  totalWeeds: number;
  confidence: number;
  detectedAt: Date;
  source?: string;
}

export interface StreamInput {
  currentWeeds?: number;
  totalWeeds?: number;
  quantity?: number;
  confidence?: number;
  detectedAt?: string | Date;
  source?: string;
  farmId?: string;
  recordId?: string;
  weedType?: string;
  alertSent?: boolean;
  imageBase64?: string;
}

let frameBuffer: Buffer | null = null;
let frameVersion = 0;
let liveMetrics: LiveMetrics | null = null;
let demoProcess: ChildProcess | null = null;
let lastSavedTotalWeeds = -1;

// Mang luu lich su metrics trong RAM de frontend keo ra ve chart
const HISTORY_MAX = 50;
const metricsHistory: LiveMetrics[] = [];

const visionRoot = path.resolve(__dirname, "../../VisionComputer");
const pythonExe = path.join(visionRoot, "venv", "Scripts", "python.exe");
const scriptPath = path.join(visionRoot, "weed_detection.py");
const streamUrl =
  process.env.API_STREAM_URL ||
  "http://localhost:3000/home/api/weed-detection/stream";

const formatTime = (date: Date): string => {
  const h = String(date.getHours()).padStart(2, "0");
  const m = String(date.getMinutes()).padStart(2, "0");
  const s = String(date.getSeconds()).padStart(2, "0");
  return `${h}:${m}:${s}`;
};

const setLiveMetrics = (meta: LiveMetrics): void => {
  liveMetrics = meta;
};

const setLiveFrame = (
  buffer: Buffer,
  meta: Omit<LiveMetrics, "detectedAt"> & { detectedAt?: Date }
): number => {
  frameBuffer = buffer;
  frameVersion += 1;
  liveMetrics = {
    currentWeeds: meta.currentWeeds,
    totalWeeds: meta.totalWeeds,
    confidence: meta.confidence,
    detectedAt: meta.detectedAt ?? new Date(),
    source: meta.source,
  };
  return frameVersion;
};

export const ingestStream = async (input: StreamInput) => {
  const currentWeeds = Number(input.currentWeeds ?? input.quantity ?? 0);
  const totalWeeds = Number(input.totalWeeds ?? 0);
  const confidence = Number(input.confidence ?? 0);
  const detectedAt = input.detectedAt ? new Date(input.detectedAt) : new Date();
  const source =
    input.source ||
    [input.farmId, input.recordId, input.weedType].filter(Boolean).join(" / ") ||
    "";

  const meta: LiveMetrics = {
    currentWeeds,
    totalWeeds,
    confidence,
    detectedAt,
    source,
  };

  setLiveMetrics(meta);

  // Luu vao mang lich su RAM de frontend ve chart
  metricsHistory.push({ ...meta });
  if (metricsHistory.length > HISTORY_MAX) {
    metricsHistory.shift();
  }

  let version = frameVersion;
  if (input.imageBase64) {
    version = setLiveFrame(Buffer.from(input.imageBase64, "base64"), meta);
  }

  let saved = null;

  // Bo qua request cu den sau (async). Chi luu khi tong tang.
  if (totalWeeds > lastSavedTotalWeeds) {
    try {
      saved = await Weed.create({
        currentWeeds,
        totalWeeds,
        confidence,
        detectedAt,
        source,
        alertSent: Boolean(input.alertSent),
      });
      lastSavedTotalWeeds = totalWeeds;

      const scanId = String(saved._id);
      void syncWeedRecordToBlockchain({
        scan_id: scanId,
        mongoId: scanId,
        currentWeeds,
        totalWeeds,
        confidence,
        detectedAt: detectedAt.toISOString(),
        source: source || undefined,
        alertSent: Boolean(input.alertSent),
        farmId: input.farmId,
        recordId: input.recordId,
        weedType: input.weedType,
      });
    } catch (err) {
      console.error("[weed] Mongo save failed:", err);
      throw err;
    }
  }

  if (input.alertSent && input.imageBase64) {
    const imageBuffer = Buffer.from(input.imageBase64, "base64");
    void sendWeedAlert({
      imageBuffer,
      currentWeeds,
      totalWeeds,
      confidence,
      source,
      detectedAt,
    });
  }

  return { frameVersion: version, id: saved?._id ?? null };
};

export const getChartData = async (limit = 30) => {
  const cap = Math.min(Math.max(limit, 1), 100);

  try {
    const rows = await Weed.find()
      .sort({ detectedAt: -1 })
      .limit(cap)
      .lean();

    if (rows.length > 0) {
      const records: LiveMetrics[] = [...rows].reverse().map((r) => ({
        currentWeeds: r.currentWeeds,
        totalWeeds: r.totalWeeds,
        confidence: r.confidence,
        detectedAt: r.detectedAt,
        source: r.source,
      }));

      return {
        labels: records.map((r) => formatTime(new Date(r.detectedAt))),
        currentWeeds: records.map((r) => r.currentWeeds),
        totalWeeds: records.map((r) => r.totalWeeds),
        records,
      };
    }
  } catch (err) {
    console.error("[weed] chart query failed:", err);
  }

  const slice = metricsHistory.slice(-cap);
  return {
    labels: slice.map((r) => formatTime(new Date(r.detectedAt))),
    currentWeeds: slice.map((r) => r.currentWeeds),
    totalWeeds: slice.map((r) => r.totalWeeds),
    records: slice,
  };
};

export const getLatestFrame = (clientVersion?: number) => {
  if (!frameBuffer?.length) return null;

  const version = frameVersion;
  if (clientVersion !== undefined && clientVersion === version) {
    return { notModified: true as const, version };
  }

  return {
    notModified: false as const,
    buffer: frameBuffer,
    version,
    metrics: liveMetrics,
  };
};

export const getLiveState = () => ({
  metrics: liveMetrics,
  frameVersion,
  camera: getCameraStatus(),
});

const logDemo = (chunk: Buffer, isErr = false): void => {
  const line = chunk.toString().trim();
  if (!line) return;
  console.log(isErr ? "[demo:err]" : "[demo]", line);
};

export const startCamera = (mode: "demo" | "realtime"): { running: boolean; pid?: number; message: string } => {
  if (demoProcess && demoProcess.exitCode === null && !demoProcess.killed) {
    return { running: true, pid: demoProcess.pid, message: "Camera dang chay" };
  }

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HEADLESS_DEMO: "1",
    API_STREAM_URL: streamUrl,
  };

  if (mode === "realtime") {
    env.VIDEO_PATH = ""; // Force empty string to trigger STREAM_URL in resolve_source()
  }

  lastSavedTotalWeeds = -1;

  demoProcess = spawn(pythonExe, [scriptPath], {
    cwd: visionRoot,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });

  demoProcess.stdout?.on("data", (d) => logDemo(d));
  demoProcess.stderr?.on("data", (d) => logDemo(d, true));
  demoProcess.on("exit", (code) => {
    console.log("[camera] exited", code);
    demoProcess = null;
  });
  demoProcess.on("error", (err) => {
    console.error("[camera] spawn error", err.message);
    demoProcess = null;
  });

  return {
    running: true,
    pid: demoProcess.pid,
    message: `Da khoi dong camera (${mode})`,
  };
};

export const stopCamera = (): { running: boolean; message: string } => {
  if (!demoProcess || demoProcess.killed) {
    demoProcess = null;
    return { running: false, message: "Camera khong chay" };
  }

  const pid = demoProcess.pid;
  if (process.platform === "win32" && pid) {
    spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true });
  } else {
    demoProcess.kill("SIGTERM");
  }

  demoProcess = null;
  lastSavedTotalWeeds = -1;
  return { running: false, message: "Da dung camera" };
};

export const getCameraStatus = (): { running: boolean; pid: number | null } => ({
  running:
    demoProcess !== null && demoProcess.exitCode === null && !demoProcess.killed,
  pid: demoProcess?.pid ?? null,
});
