const mongoose = require("mongoose");
const Schema = mongoose.Schema;

const EXPENSE_CATEGORIES = [
  "Accommodation",
  "Food",
  "Transport",
  "Activities",
  "Shopping",
  "Misc",
];

const expenseSchema = new Schema({
  title: {
    type: String,
    required: true,
    trim: true,
  },
  category: {
    type: String,
    enum: EXPENSE_CATEGORIES,
    default: "Misc",
  },
  amount: {
    type: Number,
    required: true,
    min: 0,
  },
  isEstimate: {
    type: Boolean,
    default: true,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

const tripBudgetSchema = new Schema(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    guestKey: {
      type: String,
      index: true,
    },
    booking: {
      type: Schema.Types.ObjectId,
      ref: "Booking",
    },
    listing: {
      type: Schema.Types.ObjectId,
      ref: "Listing",
    },
    title: {
      type: String,
      required: true,
      trim: true,
      default: "My Trip Budget",
    },
    destination: {
      type: String,
      trim: true,
      default: "",
    },
    totalBudget: {
      type: Number,
      required: true,
      min: 0,
      default: 25000,
    },
    days: {
      type: Number,
      min: 1,
      default: 3,
    },
    accommodationCost: {
      type: Number,
      min: 0,
      default: 0,
    },
    serviceFee: {
      type: Number,
      min: 0,
      default: 0,
    },
    taxes: {
      type: Number,
      min: 0,
      default: 0,
    },
    expenses: [expenseSchema],
  },
  { timestamps: true }
);

const TripBudget = mongoose.model("TripBudget", tripBudgetSchema);
module.exports = { TripBudget, EXPENSE_CATEGORIES };
