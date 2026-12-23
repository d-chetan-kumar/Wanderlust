const mongoose = require("mongoose");
const Schema = mongoose.Schema;

const inventorySchema = new Schema(
  {
    listing: {
      type: Schema.Types.ObjectId,
      ref: "Listing",
      required: true,
    },
    date: {
      type: String, // Property-local YYYY-MM-DD
      required: true,
    },
    status: {
      type: String,
      enum: ["booked", "held"],
      default: "booked",
    },
    booking: {
      type: Schema.Types.ObjectId,
      ref: "Booking",
    },
    holdToken: {
      type: String,
      default: null,
    },
    holdExpiresAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

inventorySchema.index({ listing: 1, date: 1 }, { unique: true });

module.exports = mongoose.model("Inventory", inventorySchema);
