import mongoose from "mongoose";

export interface WeedDetectionDocument {
  totalWeeds: number;
  currentWeeds: number;
  confidence: number;
  detectedAt: Date;
  imageUrl?: string;
  source?: string;
  alertSent?: boolean;
}

const weedSchema = new mongoose.Schema<WeedDetectionDocument>(
  {
    totalWeeds: { type: Number, required: true, default: 0 },
    currentWeeds: { type: Number, required: true, default: 0 },
    confidence: { type: Number, required: true },
    detectedAt: { type: Date, default: Date.now },
    imageUrl: { type: String },
    source: { type: String },
    alertSent: { type: Boolean, default: false },
  },
  { timestamps: true }
);

const Weed = mongoose.model<WeedDetectionDocument>("Weed", weedSchema, "weeds");

export default Weed;
