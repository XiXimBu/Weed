import { Router } from "express";
import * as weedController from "../controllers/weed.controller";

const router: Router = Router();

router.get("/", weedController.getHome);
router.get("/weed-detection", weedController.getWeedDetection);
router.get("/weed-detection/live", weedController.getLive);

router.post("/api/weed-detection/stream", weedController.postStreamData);

router.post("/api/camera/start", weedController.postStartCamera);
router.post("/api/camera/stop", weedController.postStopCamera);

export default router;
