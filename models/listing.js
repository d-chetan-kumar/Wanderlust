const mongoose = require("mongoose");
const Schema = mongoose.Schema;
const Review = require("./review.js");
const { CATEGORY_IDS } = require("../utils/constants.js");

const DEFAULT_IMAGE_URL =
  "https://images.unsplash.com/photo-1625505826533-5c80aca7d157?ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8MTJ8fGdvYXxlbnwwfHwwfHx8MA%3D%3D&auto=format&fit=crop&w=800&q=60";

const listingSchema = new Schema({
  title: {
    type: String,
    required: true,
    trim: true,
  },
  description: String,
  image: {
    filename: String,
    url: {
      type: String,
      default: DEFAULT_IMAGE_URL,
      set: (v) => (v === "" ? DEFAULT_IMAGE_URL : v),
    },
  },
  price: {
    type: Number,
    required: true,
    min: 0,
  },
  location: String,
  country: String,
  category: {
    type: String,
    enum: CATEGORY_IDS,
    default: "Trending",
  },
  maxGuests: {
    type: Number,
    default: 2,
    min: 1,
  },
  bedrooms: {
    type: Number,
    default: 1,
    min: 0,
  },
  beds: {
    type: Number,
    default: 1,
    min: 1,
  },
  bathrooms: {
    type: Number,
    default: 1,
    min: 0.5,
  },
  amenities: {
    type: [String],
    default: ["Fast Wifi", "Kitchen", "Self check-in", "Free parking"],
  },
  geometry: {
    lat: Number,
    lng: Number,
  },
  hostName: {
    type: String,
    default: "Wanderlust Host",
  },
  owner: {
    type: Schema.Types.ObjectId,
    ref: "User",
  },
  reviews: [
    {
      type: Schema.Types.ObjectId,
      ref: "Review",
    },
  ],
}, { timestamps: true });

listingSchema.post("findOneAndDelete", async (listing) => {
  if (listing && listing.reviews && listing.reviews.length) {
    await Review.deleteMany({ _id: { $in: listing.reviews } });
  }
});

const Listing = mongoose.model("Listing", listingSchema);
module.exports = Listing;
