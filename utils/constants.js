const CATEGORIES = [
  { id: "Trending", label: "Trending", icon: "fa-solid fa-fire" },
  { id: "Beachfront", label: "Beachfront", icon: "fa-solid fa-umbrella-beach" },
  { id: "Rooms", label: "Rooms", icon: "fa-solid fa-bed" },
  { id: "Iconic Cities", label: "Iconic Cities", icon: "fa-solid fa-mountain-city" },
  { id: "Mountains", label: "Mountains", icon: "fa-solid fa-mountain" },
  { id: "Amazing Pools", label: "Amazing Pools", icon: "fa-solid fa-person-swimming" },
  { id: "Castles", label: "Castles", icon: "fa-brands fa-fort-awesome" },
  { id: "Camping", label: "Camping", icon: "fa-solid fa-campground" },
  { id: "Farms", label: "Farms", icon: "fa-solid fa-cow" },
  { id: "Arctic", label: "Arctic", icon: "fa-regular fa-snowflake" },
  { id: "Domes", label: "Domes", icon: "fa-solid fa-igloo" },
  { id: "Boats", label: "Boats", icon: "fa-solid fa-ship" },
];

const CATEGORY_IDS = CATEGORIES.map((c) => c.id);

const AMENITIES = [
  { label: "Fast Wifi", icon: "fa-solid fa-wifi" },
  { label: "Kitchen", icon: "fa-solid fa-kitchen-set" },
  { label: "Free parking", icon: "fa-solid fa-square-parking" },
  { label: "Air conditioning", icon: "fa-regular fa-snowflake" },
  { label: "Pool", icon: "fa-solid fa-water-ladder" },
  { label: "Dedicated workspace", icon: "fa-solid fa-laptop" },
  { label: "TV", icon: "fa-solid fa-tv" },
  { label: "Washer", icon: "fa-solid fa-shirt" },
  { label: "Patio or balcony", icon: "fa-solid fa-sun" },
  { label: "Beach access", icon: "fa-solid fa-umbrella-beach" },
  { label: "Mountain view", icon: "fa-solid fa-mountain-sun" },
  { label: "Self check-in", icon: "fa-solid fa-key" },
];

function inferCategory(listing) {
  const text = `${listing.title || ""} ${listing.description || ""} ${listing.location || ""}`.toLowerCase();
  if (/beach|ocean|sea|island|maldives|mykonos|bali|cancun/.test(text)) return "Beachfront";
  if (/ski|snow|alps|verbier|arctic/.test(text)) return "Arctic";
  if (/mountain|cabin|aspen|banff|tahoe|montana/.test(text)) return "Mountains";
  if (/castle|historic|villa|tuscany|highlands/.test(text)) return "Castles";
  if (/pool|infinity/.test(text)) return "Amazing Pools";
  if (/treehouse|camp|safari|eco|serengeti/.test(text)) return "Camping";
  if (/city|loft|penthouse|downtown|tokyo|new york|boston|miami|amsterdam|dubai/.test(text)) return "Iconic Cities";
  if (/lake|boat|canal/.test(text)) return "Boats";
  if (/cottage|cotswolds|farm/.test(text)) return "Farms";
  return "Trending";
}

module.exports = {
  CATEGORIES,
  CATEGORY_IDS,
  AMENITIES,
  inferCategory,
};
