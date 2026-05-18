import { Request, Response } from "express";
import * as weedService from "../services/weed.service";
import * as weedValidate from "../validations/weed.validate";

const sendError = (
  res: Response,
  status: number,
  message: string
): void => {
  res.status(status).json({ success: false, message });
};

export const getHome = async (_req: Request, res: Response): Promise<void> => {
  res.render("pages/home/index", {
    pageTitle: "He thong nhan dien co dai",
    pageMode: "home",
  });
};

export const getWeedDetection = async (
  req: Request,
  res: Response
): Promise<void> => {
  if (req.query.limit) {
    const check = weedValidate.validateChartLimit(req.query.limit);
    if (weedValidate.isValidateFail(check)) {
      sendError(res, check.status ?? 400, check.message);
      return;
    }

    const chart = await weedService.getChartData(check.data);
    res.json({
      success: true,
      chart: {
        labels: chart.labels,
        currentWeeds: chart.currentWeeds,
        totalWeeds: chart.totalWeeds,
      },
      records: chart.records,
    });
    return;
  }

  res.render("pages/home/index", {
    pageTitle: "Lich su phat hien co dai",
    pageMode: "history",
  });
};

export const getLive = async (req: Request, res: Response): Promise<void> => {
  if (req.query.frame === "1") {
    const check = weedValidate.validateFrameVersion(req.query.v);
    if (weedValidate.isValidateFail(check)) {
      sendError(res, check.status ?? 400, check.message);
      return;
    }

    try {
      const frame = weedService.getLatestFrame(check.data);

      if (!frame) {
        sendError(res, 404, "Chua co khung hinh");
        return;
      }

      if (frame.notModified) {
        res.status(304).end();
        return;
      }

      const metrics = frame.metrics;
      res.set("Content-Type", "image/jpeg");
      res.set("X-Frame-Version", String(frame.version));
      res.set("Cache-Control", "no-store");
      if (metrics) {
        res.set("X-Current-Weeds", String(metrics.currentWeeds));
        res.set("X-Total-Weeds", String(metrics.totalWeeds));
        res.set("X-Detected-At", metrics.detectedAt.toISOString());
      }
      res.send(frame.buffer);
    } catch (error) {
      sendError(
        res,
        500,
        error instanceof Error ? error.message : "Loi lay frame"
      );
    }
    return;
  }

  if (req.query.data === "json") {
    const live = weedService.getLiveState();
    res.json({ success: true, ...live });
    return;
  }

  res.render("pages/home/index", {
    pageTitle: "Camera truc tiep",
    pageMode: "live",
  });
};

export const postStreamData = async (
  req: Request,
  res: Response
): Promise<void> => {
  const check = weedValidate.validateStreamBody(req.body);
  if (weedValidate.isValidateFail(check)) {
    sendError(res, check.status ?? 400, check.message);
    return;
  }

  try {
    const result = await weedService.ingestStream(check.data);
    res.status(201).json({ success: true, ...result });
  } catch (error) {
    sendError(
      res,
      500,
      error instanceof Error ? error.message : "Loi luu stream"
    );
  }
};

export const postStartCamera = async (req: Request, res: Response): Promise<void> => {
  const check = weedValidate.validateCameraMode(req.body);
  if (weedValidate.isValidateFail(check)) {
    sendError(res, check.status ?? 400, check.message);
    return;
  }

  try {
    const result = weedService.startCamera(check.data);
    res.json({
      success: true,
      running: result.running,
      pid: result.pid,
      message: result.message,
    });
  } catch (error) {
    sendError(
      res,
      500,
      error instanceof Error ? error.message : "Loi khoi dong camera"
    );
  }
};

export const postStopCamera = async (_req: Request, res: Response): Promise<void> => {
  try {
    const result = weedService.stopCamera();
    res.json({ success: true, ...result });
  } catch (error) {
    sendError(
      res,
      500,
      error instanceof Error ? error.message : "Loi dung camera"
    );
  }
};
