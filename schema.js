const Joi = require("joi");
const { CATEGORY_IDS } = require("./utils/constants.js");

const listingSchema = Joi.object({
  listing: Joi.object({
    title: Joi.string().required(),
    description: Joi.string().required(),
    location: Joi.string().required(),
    country: Joi.string().required(),
    price: Joi.number().required().min(0),
    category: Joi.string().valid(...CATEGORY_IDS).optional(),
    maxGuests: Joi.number().integer().min(1).max(30).optional(),
    bedrooms: Joi.number().integer().min(0).max(20).optional(),
    beds: Joi.number().integer().min(1).max(30).optional(),
    bathrooms: Joi.number().min(0.5).max(20).optional(),
    hostName: Joi.string().allow("", null).optional(),
    amenities: Joi.alternatives().try(
      Joi.array().items(Joi.string()),
      Joi.string()
    ).optional(),
    image: Joi.object({
      url: Joi.string().allow("", null),
      filename: Joi.string().allow("", null),
    }).optional(),
  }).required(),
});

const reviewSchema = Joi.object({
  review: Joi.object({
    rating: Joi.number().required().min(1).max(5),
    comment: Joi.string().required(),
    authorName: Joi.string().allow("", null).optional(),
  }).required(),
});

const bookingSchema = Joi.object({
  booking: Joi.object({
    checkIn: Joi.date().required(),
    checkOut: Joi.date().required(),
    guests: Joi.number().integer().min(1).max(30).required(),
    guestName: Joi.string().trim().min(1).optional(),
    guestEmail: Joi.string().email({ tlds: false }).allow("", null).optional(),
    idempotencyKey: Joi.string().trim().max(120).allow("", null).optional(),
  }).required(),
});

module.exports = { listingSchema, reviewSchema, bookingSchema };
