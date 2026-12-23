const express = require("express");
const router = express.Router({ mergeParams: true });

const wrapAsync = require("../utils/wrapAsync.js");
const ExpressError = require("../utils/ExpressError.js");
const { reviewSchema } = require("../schema.js");
const Review = require("../models/review.js");
const Listing = require("../models/listing.js");
const { setFlash, isMemoryMode, isLoggedIn } = require("../utils/auth.js");
const memoryStore = require("../utils/memoryStore.js");

const validateReview = (req, res, next) => {
  const { error } = reviewSchema.validate(req.body);
  if (error) {
    const errMsg = error.details.map((el) => el.message).join(", ");
    throw new ExpressError(400, errMsg);
  }
  next();
};

// Create review
router.post(
  "/",
  validateReview,
  wrapAsync(async (req, res) => {
    if (isMemoryMode()) {
      const listing = memoryStore.getState().listings.find((l) => l._id === req.params.id);
      if (!listing) throw new ExpressError(404, "Listing not found");
      const newReview = {
        _id: memoryStore.newRandomId(),
        rating: Number(req.body.review.rating),
        comment: req.body.review.comment,
        authorName: req.user
          ? req.user.username
          : (req.body.review.authorName || "").trim() || "Verified Guest",
        author: req.user ? req.user._id : null,
        createdAt: new Date(),
      };
      memoryStore.getState().reviews.push(newReview);
      listing.reviews.push(newReview._id);
      setFlash(res, "success", "Thanks for sharing your review!");
      return res.redirect(`/listings/${listing._id}#reviews-section`);
    }

    const listing = await Listing.findById(req.params.id);
    if (!listing) {
      throw new ExpressError(404, "Listing not found");
    }

    const reviewData = {
      rating: req.body.review.rating,
      comment: req.body.review.comment,
      authorName: req.user
        ? req.user.username
        : (req.body.review.authorName || "").trim() || "Verified Guest",
    };
    if (req.user) {
      reviewData.author = req.user._id;
    }

    const newReview = new Review(reviewData);
    listing.reviews.push(newReview);

    await newReview.save();
    await listing.save();

    setFlash(res, "success", "Thanks for sharing your review!");
    res.redirect(`/listings/${listing._id}#reviews-section`);
  })
);

// Delete review (authenticated author only)
router.delete(
  "/:reviewId",
  isLoggedIn,
  wrapAsync(async (req, res) => {
    const { id, reviewId } = req.params;
    if (isMemoryMode()) {
      const mem = memoryStore.getState();
      const review = mem.reviews.find((r) => r._id === reviewId);
      if (review && review.author && String(review.author) !== String(req.user._id)) {
        setFlash(res, "error", "You can only delete your own review.");
        return res.redirect(`/listings/${id}#reviews-section`);
      }
      const listing = mem.listings.find((l) => l._id === id);
      if (listing) listing.reviews = listing.reviews.filter((rid) => String(rid) !== reviewId);
      mem.reviews = mem.reviews.filter((r) => r._id !== reviewId);
      setFlash(res, "success", "Review deleted.");
      return res.redirect(`/listings/${id}#reviews-section`);
    }
    const review = await Review.findById(reviewId);
    if (review && review.author && String(review.author) !== String(req.user._id)) {
      setFlash(res, "error", "You can only delete your own review.");
      return res.redirect(`/listings/${id}#reviews-section`);
    }

    await Listing.findByIdAndUpdate(id, { $pull: { reviews: reviewId } });
    await Review.findByIdAndDelete(reviewId);

    setFlash(res, "success", "Review deleted.");
    res.redirect(`/listings/${id}#reviews-section`);
  })
);

module.exports = router;
