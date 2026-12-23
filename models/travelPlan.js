const mongoose = require("mongoose");
const Schema = mongoose.Schema;

const itineraryItemSchema = new Schema({
  time: { type: String, default: "10:00" },
  duration: { type: String, default: "2 hours" },
  title: { type: String, required: true, trim: true },
  category: { type: String, default: "Activity" },
  location: { type: String, default: "" },
  notes: { type: String, default: "" },
  status: { type: String, enum: ["Booked", "Suggested"], default: "Suggested" },
  matchScore: { type: Number, default: 0 },
  matchedInterests: { type: [String], default: [] },
  distanceLabel: { type: String, default: "" },
  lat: { type: Number },
  lng: { type: Number },
});

const dayPlanSchema = new Schema({
  day: { type: Number, required: true },
  date: { type: String, default: "" },
  theme: { type: String, default: "" },
  routeDistanceKm: { type: Number, default: 0 },
  weatherNote: { type: String, default: "" },
  items: [itineraryItemSchema],
});

const messageSchema = new Schema({
  role: { type: String, enum: ["user", "assistant"], required: true },
  text: { type: String, required: true },
  createdAt: { type: Date, default: Date.now },
});

const travelPlanSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    destination: { type: String, required: true, trim: true },
    checkIn: { type: String, required: true },
    checkOut: { type: String, required: true },
    guests: { type: Number, min: 1, default: 2 },
    budget: { type: Number, min: 0, default: 20000 },
    vibes: { type: [String], default: ["Historical places and monuments", "Food and cultural experiences"] },
    maxDistanceKm: { type: Number, min: 1, max: 25, default: 8 },
    preferredActivities: { type: String, default: "" },
    pace: { type: String, enum: ["Relaxed", "Moderate", "Packed"], default: "Moderate" },
    source: { type: String, default: "grounded-planner" },
    summary: { type: String, default: "" },
    pipelineStats: { type: Schema.Types.Mixed, default: {} },
    days: [dayPlanSchema],
    recommendedListingIds: [{ type: Schema.Types.ObjectId, ref: "Listing" }],
    messages: [messageSchema],
  },
  { timestamps: true }
);

module.exports = mongoose.model("TravelPlan", travelPlanSchema);
