const sampleListings = [
  {
    title: "Cozy Beachfront Cottage",
    description:
      "Escape to this charming beachfront cottage for a relaxing getaway. Enjoy stunning ocean views and easy access to the beach.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1552733407-5d5c46c3bb3b?ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8MTB8fHRyYXZlbHxlbnwwfHwwfHx8MA%3D%3D&auto=format&fit=crop&w=800&q=60",
    },
    price: 1500,
    location: "Malibu",
    country: "United States",
  },
  {
    title: "Modern Loft in Downtown",
    description:
      "Stay in the heart of the city in this stylish loft apartment. Perfect for urban explorers!",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1501785888041-af3ef285b470?ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8MTh8fHRyYXZlbHxlbnwwfHwwfHx8MA%3D%3D&auto=format&fit=crop&w=800&q=60",
    },
    price: 1200,
    location: "New York City",
    country: "United States",
  },
  {
    title: "Mountain Retreat",
    description:
      "Unplug and unwind in this peaceful mountain cabin. Surrounded by nature, it's a perfect place to recharge.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1571896349842-33c89424de2d?ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8N3x8aG90ZWxzfGVufDB8fDB8fHww&auto=format&fit=crop&w=800&q=60",
    },
    price: 1000,
    location: "Aspen",
    country: "United States",
  },
  {
    title: "Historic Villa in Tuscany",
    description:
      "Experience the charm of Tuscany in this beautifully restored villa. Explore the rolling hills and vineyards.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1566073771259-6a8506099945?ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8M3x8aG90ZWxzfGVufDB8fDB8fHww&auto=format&fit=crop&w=800&q=60",
    },
    price: 2500,
    location: "Florence",
    country: "Italy",
  },
  {
    title: "Secluded Treehouse Getaway",
    description:
      "Live among the treetops in this unique treehouse retreat. A true nature lover's paradise.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1520250497591-112f2f40a3f4?ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8MTV8fGhvdGVsc3xlbnwwfHwwfHx8MA%3D%3D&auto=format&fit=crop&w=800&q=60",
    },
    price: 800,
    location: "Portland",
    country: "United States",
  },
  {
    title: "Beachfront Paradise",
    description:
      "Step out of your door onto the sandy beach. This beachfront condo offers the ultimate relaxation.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1571003123894-1f0594d2b5d9?ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8MjB8fGhvdGVsc3xlbnwwfHwwfHx8MA%3D%3D&auto=format&fit=crop&w=800&q=60",
    },
    price: 2000,
    location: "Cancun",
    country: "Mexico",
  },
  {
    title: "Rustic Cabin by the Lake",
    description:
      "Spend your days fishing and kayaking on the serene lake. This cozy cabin is perfect for outdoor enthusiasts.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8MTB8fG1vdW50YWlufGVufDB8fDB8fHww&auto=format&fit=crop&w=800&q=60",
    },
    price: 900,
    location: "Lake Tahoe",
    country: "United States",
  },
  {
    title: "Luxury Penthouse with City Views",
    description:
      "Indulge in luxury living with panoramic city views from this stunning penthouse apartment.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1622396481328-9b1b78cdd9fd?ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8M3x8c2t5JTIwdmFjYXRpb258ZW58MHx8MHx8fDA%3D&auto=format&fit=crop&w=800&q=60",
    },
    price: 3500,
    location: "Los Angeles",
    country: "United States",
  },
  {
    title: "Ski-In/Ski-Out Chalet",
    description:
      "Hit the slopes right from your doorstep in this ski-in/ski-out chalet in the Swiss Alps.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1502784444187-359ac186c5bb?ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8MTJ8fHNreSUyMHZhY2F0aW9ufGVufDB8fDB8fHww&auto=format&fit=crop&w=800&q=60",
    },
    price: 3000,
    location: "Verbier",
    country: "Switzerland",
  },
  {
    title: "Safari Lodge in the Serengeti",
    description:
      "Experience the thrill of the wild in a comfortable safari lodge. Witness the Great Migration up close.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1493246507139-91e8fad9978e?ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8Mjl8fG1vdW50YWlufGVufDB8fDB8fHww&auto=format&fit=crop&w=800&q=60",
    },
    price: 4000,
    location: "Serengeti National Park",
    country: "Tanzania",
  },
  {
    title: "Historic Canal House",
    description:
      "Stay in a piece of history in this beautifully preserved canal house in Amsterdam's iconic district.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1504280390367-361c6d9f38f4?ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8M3x8Y2FtcGluZ3xlbnwwfHwwfHx8MA%3D%3D&auto=format&fit=crop&w=800&q=60",
    },
    price: 1800,
    location: "Amsterdam",
    country: "Netherlands",
  },
  {
    title: "Private Island Retreat",
    description:
      "Have an entire island to yourself for a truly exclusive and unforgettable vacation experience.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1618140052121-39fc6db33972?ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8NHx8bG9kZ2V8ZW58MHx8MHx8fDA%3D&auto=format&fit=crop&w=800&q=60",
    },
    price: 10000,
    location: "Fiji",
    country: "Fiji",
  },
  {
    title: "Charming Cottage in the Cotswolds",
    description:
      "Escape to the picturesque Cotswolds in this quaint and charming cottage with a thatched roof.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1602088113235-229c19758e9f?ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8N3x8YmVhY2glMjB2YWNhdGlvbnxlbnwwfHwwfHx8MA%3D%3D&auto=format&fit=crop&w=800&q=60",
    },
    price: 1200,
    location: "Cotswolds",
    country: "United Kingdom",
  },
  {
    title: "Historic Brownstone in Boston",
    description:
      "Step back in time in this elegant historic brownstone located in the heart of Boston.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1533619239233-6280475a633a?ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8MTR8fHNreSUyMHZhY2F0aW9ufGVufDB8fDB8fHww&auto=format&fit=crop&w=800&q=60",
    },
    price: 2200,
    location: "Boston",
    country: "United States",
  },
  {
    title: "Beachfront Bungalow in Bali",
    description:
      "Relax on the sandy shores of Bali in this beautiful beachfront bungalow with a private pool.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1602391833977-358a52198938?ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8MzJ8fGNhbXBpbmd8ZW58MHx8MHx8fDA%3D&auto=format&fit=crop&w=800&q=60",
    },
    price: 1800,
    location: "Bali",
    country: "Indonesia",
  },
  {
    title: "Mountain View Cabin in Banff",
    description:
      "Enjoy breathtaking mountain views from this cozy cabin in the Canadian Rockies.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1521401830884-6c03c1c87ebb?ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8MTJ8fGxvZGdlfGVufDB8fDB8fHww&auto=format&fit=crop&w=800&q=60",
    },
    price: 1500,
    location: "Banff",
    country: "Canada",
  },
  {
    title: "Art Deco Apartment in Miami",
    description:
      "Step into the glamour of the 1920s in this stylish Art Deco apartment in South Beach.",
    image: {
      filename: "listingimage",
      url: "https://plus.unsplash.com/premium_photo-1670963964797-942df1804579?ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8MTZ8fGxvZGdlfGVufDB8fDB8fHww&auto=format&fit=crop&w=800&q=60",
    },
    price: 1600,
    location: "Miami",
    country: "United States",
  },
  {
    title: "Tropical Villa in Phuket",
    description:
      "Escape to a tropical paradise in this luxurious villa with a private infinity pool in Phuket.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1470165301023-58dab8118cc9?ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8MTl8fGxvZGdlfGVufDB8fDB8fHww&auto=format&fit=crop&w=800&q=60",
    },
    price: 3000,
    location: "Phuket",
    country: "Thailand",
  },
  {
    title: "Historic Castle in Scotland",
    description:
      "Live like royalty in this historic castle in the Scottish Highlands. Explore the rugged beauty of the area.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1585543805890-6051f7829f98?ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8MTl8fGJlYWNoJTIwdmFjYXRpb258ZW58MHx8MHx8fDA%3D&auto=format&fit=crop&w=800&q=60",
    },
    price: 4000,
    location: "Scottish Highlands",
    country: "United Kingdom",
  },
  {
    title: "Desert Oasis in Dubai",
    description:
      "Experience luxury in the middle of the desert in this opulent oasis in Dubai with a private pool.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1518684079-3c830dcef090?ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8Mnx8ZHViYWl8ZW58MHx8MHx8fDA%3D&auto=format&fit=crop&w=800&q=60",
    },
    price: 5000,
    location: "Dubai",
    country: "United Arab Emirates",
  },
  {
    title: "Rustic Log Cabin in Montana",
    description:
      "Unplug and unwind in this cozy log cabin surrounded by the natural beauty of Montana.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1586375300773-8384e3e4916f?ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8MTN8fGxvZGdlfGVufDB8fDB8fHww&auto=format&fit=crop&w=800&q=60",
    },
    price: 1100,
    location: "Montana",
    country: "United States",
  },
  {
    title: "Beachfront Villa in Greece",
    description:
      "Enjoy the crystal-clear waters of the Mediterranean in this beautiful beachfront villa on a Greek island.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1602343168117-bb8ffe3e2e9f?ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8NXx8dmlsbGF8ZW58MHx8MHx8fDA%3D&auto=format&fit=crop&w=800&q=60",
    },
    price: 2500,
    location: "Mykonos",
    country: "Greece",
  },
  {
    title: "Eco-Friendly Treehouse Retreat",
    description:
      "Stay in an eco-friendly treehouse nestled in the forest. It's the perfect escape for nature lovers.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1488462237308-ecaa28b729d7?ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8OXx8c2t5JTIwdmFjYXRpb258ZW58MHx8MHx8fDA%3D&auto=format&fit=crop&w=800&q=60",
    },
    price: 750,
    location: "Costa Rica",
    country: "Costa Rica",
  },
  {
    title: "Historic Cottage in Charleston",
    description:
      "Experience the charm of historic Charleston in this beautifully restored cottage with a private garden.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1587381420270-3e1a5b9e6904?ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8MTB8fGxvZGdlfGVufDB8fDB8fHww&auto=format&fit=crop&w=800&q=60",
    },
    price: 1600,
    location: "Charleston",
    country: "United States",
  },
  {
    title: "Modern Apartment in Tokyo",
    description:
      "Explore the vibrant city of Tokyo from this modern and centrally located apartment.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1480796927426-f609979314bd?ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8MTV8fHRva3lvfGVufDB8fDB8fHww&auto=format&fit=crop&w=800&q=60",
    },
    price: 2000,
    location: "Tokyo",
    country: "Japan",
  },
  {
    title: "Lakefront Cabin in New Hampshire",
    description:
      "Spend your days by the lake in this cozy cabin in the scenic White Mountains of New Hampshire.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1578645510447-e20b4311e3ce?ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8NDF8fGNhbXBpbmd8ZW58MHx8MHx8fDA%3D&auto=format&fit=crop&w=800&q=60",
    },
    price: 1200,
    location: "New Hampshire",
    country: "United States",
  },
  {
    title: "Luxury Villa in the Maldives",
    description:
      "Indulge in luxury in this overwater villa in the Maldives with stunning views of the Indian Ocean.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1439066615861-d1af74d74000?ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8NHx8bGFrZXxlbnwwfHwwfHx8MA%3D%3D&auto=format&fit=crop&w=800&q=60",
    },
    price: 6000,
    location: "Maldives",
    country: "Maldives",
  },
  {
    title: "Ski Chalet in Aspen",
    description:
      "Hit the slopes in style with this luxurious ski chalet in the world-famous Aspen ski resort.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1476514525535-07fb3b4ae5f1?ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8MTh8fGxha2V8ZW58MHx8MHx8fDA%3D&auto=format&fit=crop&w=800&q=60",
    },
    price: 4000,
    location: "Aspen",
    country: "United States",
  },
  {
    title: "Secluded Beach House in Costa Rica",
    description:
      "Escape to a secluded beach house on the Pacific coast of Costa Rica. Surf, relax, and unwind.",
    image: {
      filename: "listingimage",
      url: "https://images.unsplash.com/photo-1499793983690-e29da59ef1c2?ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8Mnx8YmVhY2glMjBob3VzZXxlbnwwfHwwfHx8MA%3D%3D&auto=format&fit=crop&w=800&q=60",
    },
    price: 1800,
    location: "Costa Rica",
    country: "Costa Rica",
  },
];

const enrichment = [
  { category: "Beachfront", maxGuests: 4, bedrooms: 2, beds: 2, bathrooms: 2, hostName: "Elena", geometry: { lat: 34.0259, lng: -118.7798 }, amenities: ["Fast Wifi", "Beach access", "Kitchen", "Patio or balcony", "Free parking", "Self check-in"] },
  { category: "Iconic Cities", maxGuests: 3, bedrooms: 1, beds: 2, bathrooms: 1, hostName: "Marcus", geometry: { lat: 40.7128, lng: -74.0060 }, amenities: ["Fast Wifi", "Kitchen", "Air conditioning", "Dedicated workspace", "TV", "Self check-in"] },
  { category: "Mountains", maxGuests: 6, bedrooms: 3, beds: 4, bathrooms: 2, hostName: "Clara", geometry: { lat: 39.1911, lng: -106.8175 }, amenities: ["Fast Wifi", "Mountain view", "Kitchen", "Free parking", "Washer", "Patio or balcony"] },
  { category: "Castles", maxGuests: 8, bedrooms: 4, beds: 5, bathrooms: 3.5, hostName: "Lorenzo", geometry: { lat: 43.7696, lng: 11.2558 }, amenities: ["Fast Wifi", "Pool", "Kitchen", "Patio or balcony", "Free parking", "Air conditioning"] },
  { category: "Camping", maxGuests: 2, bedrooms: 1, beds: 1, bathrooms: 1, hostName: "Noah", geometry: { lat: 45.5152, lng: -122.6784 }, amenities: ["Fast Wifi", "Patio or balcony", "Free parking", "Self check-in", "Kitchen"] },
  { category: "Beachfront", maxGuests: 4, bedrooms: 2, beds: 2, bathrooms: 2, hostName: "Sofia", geometry: { lat: 21.1619, lng: -86.8515 }, amenities: ["Fast Wifi", "Beach access", "Pool", "Air conditioning", "Kitchen", "Patio or balcony"] },
  { category: "Boats", maxGuests: 5, bedrooms: 2, beds: 3, bathrooms: 1.5, hostName: "Liam", geometry: { lat: 39.0968, lng: -120.0324 }, amenities: ["Fast Wifi", "Mountain view", "Kitchen", "Free parking", "Patio or balcony"] },
  { category: "Iconic Cities", maxGuests: 4, bedrooms: 2, beds: 2, bathrooms: 2, hostName: "Chloe", geometry: { lat: 34.0522, lng: -118.2437 }, amenities: ["Fast Wifi", "Air conditioning", "Dedicated workspace", "TV", "Kitchen", "Free parking"] },
  { category: "Arctic", maxGuests: 6, bedrooms: 3, beds: 4, bathrooms: 3, hostName: "Lukas", geometry: { lat: 46.0961, lng: 7.2286 }, amenities: ["Fast Wifi", "Mountain view", "Kitchen", "Washer", "Free parking", "Self check-in"] },
  { category: "Camping", maxGuests: 4, bedrooms: 2, beds: 2, bathrooms: 2, hostName: "Amina", geometry: { lat: -2.3333, lng: 34.8333 }, amenities: ["Patio or balcony", "Free parking", "Self check-in", "Dedicated workspace"] },
  { category: "Boats", maxGuests: 4, bedrooms: 2, beds: 2, bathrooms: 1, hostName: "Bram", geometry: { lat: 52.3676, lng: 4.9041 }, amenities: ["Fast Wifi", "Kitchen", "Dedicated workspace", "TV", "Washer"] },
  { category: "Beachfront", maxGuests: 10, bedrooms: 5, beds: 6, bathrooms: 5, hostName: "Kailani", geometry: { lat: -17.7134, lng: 178.0650 }, amenities: ["Fast Wifi", "Beach access", "Pool", "Air conditioning", "Kitchen", "Patio or balcony"] },
  { category: "Farms", maxGuests: 4, bedrooms: 2, beds: 2, bathrooms: 1.5, hostName: "Oliver", geometry: { lat: 51.8330, lng: -1.8433 }, amenities: ["Fast Wifi", "Kitchen", "Free parking", "Patio or balcony", "Washer"] },
  { category: "Rooms", maxGuests: 4, bedrooms: 2, beds: 2, bathrooms: 2, hostName: "Hannah", geometry: { lat: 42.3601, lng: -71.0589 }, amenities: ["Fast Wifi", "Kitchen", "Air conditioning", "TV", "Dedicated workspace", "Washer"] },
  { category: "Amazing Pools", maxGuests: 4, bedrooms: 2, beds: 2, bathrooms: 2, hostName: "Made", geometry: { lat: -8.3405, lng: 115.0920 }, amenities: ["Fast Wifi", "Pool", "Beach access", "Air conditioning", "Kitchen", "Patio or balcony"] },
  { category: "Mountains", maxGuests: 4, bedrooms: 2, beds: 3, bathrooms: 1, hostName: "Ethan", geometry: { lat: 51.1784, lng: -115.5708 }, amenities: ["Fast Wifi", "Mountain view", "Kitchen", "Free parking", "Self check-in"] },
  { category: "Iconic Cities", maxGuests: 2, bedrooms: 1, beds: 1, bathrooms: 1, hostName: "Mateo", geometry: { lat: 25.7617, lng: -80.1918 }, amenities: ["Fast Wifi", "Air conditioning", "Pool", "TV", "Self check-in"] },
  { category: "Amazing Pools", maxGuests: 6, bedrooms: 3, beds: 3, bathrooms: 3, hostName: "Niran", geometry: { lat: 7.8804, lng: 98.3923 }, amenities: ["Fast Wifi", "Pool", "Air conditioning", "Kitchen", "Patio or balcony", "Free parking"] },
  { category: "Castles", maxGuests: 12, bedrooms: 6, beds: 8, bathrooms: 5, hostName: "Callum", geometry: { lat: 57.4778, lng: -4.2247 }, amenities: ["Fast Wifi", "Kitchen", "Free parking", "Mountain view", "Washer"] },
  { category: "Domes", maxGuests: 6, bedrooms: 3, beds: 3, bathrooms: 3.5, hostName: "Zayd", geometry: { lat: 25.2048, lng: 55.2708 }, amenities: ["Fast Wifi", "Pool", "Air conditioning", "Kitchen", "Free parking", "TV"] },
  { category: "Mountains", maxGuests: 4, bedrooms: 2, beds: 2, bathrooms: 1, hostName: "Wyatt", geometry: { lat: 46.8797, lng: -110.3626 }, amenities: ["Fast Wifi", "Mountain view", "Kitchen", "Free parking", "Patio or balcony"] },
  { category: "Beachfront", maxGuests: 6, bedrooms: 3, beds: 4, bathrooms: 3, hostName: "Nikos", geometry: { lat: 37.4467, lng: 25.3289 }, amenities: ["Fast Wifi", "Beach access", "Pool", "Air conditioning", "Kitchen", "Patio or balcony"] },
  { category: "Camping", maxGuests: 2, bedrooms: 1, beds: 1, bathrooms: 1, hostName: "Camila", geometry: { lat: 10.4678, lng: -84.6427 }, amenities: ["Fast Wifi", "Patio or balcony", "Self check-in", "Kitchen"] },
  { category: "Rooms", maxGuests: 4, bedrooms: 2, beds: 2, bathrooms: 2, hostName: "Grace", geometry: { lat: 32.7765, lng: -79.9311 }, amenities: ["Fast Wifi", "Air conditioning", "Kitchen", "Patio or balcony", "Free parking", "Washer"] },
  { category: "Iconic Cities", maxGuests: 3, bedrooms: 1, beds: 2, bathrooms: 1, hostName: "Kenji", geometry: { lat: 35.6762, lng: 139.6503 }, amenities: ["Fast Wifi", "Air conditioning", "Dedicated workspace", "TV", "Washer", "Self check-in"] },
  { category: "Farms", maxGuests: 5, bedrooms: 2, beds: 3, bathrooms: 1.5, hostName: "Emma", geometry: { lat: 44.1644, lng: -71.4325 }, amenities: ["Fast Wifi", "Kitchen", "Free parking", "Patio or balcony", "Mountain view"] },
  { category: "Amazing Pools", maxGuests: 2, bedrooms: 1, beds: 1, bathrooms: 1.5, hostName: "Ayaan", geometry: { lat: 3.2028, lng: 73.2207 }, amenities: ["Fast Wifi", "Beach access", "Pool", "Air conditioning", "Patio or balcony"] },
  { category: "Arctic", maxGuests: 8, bedrooms: 4, beds: 5, bathrooms: 4, hostName: "Freya", geometry: { lat: 39.1911, lng: -106.8175 }, amenities: ["Fast Wifi", "Mountain view", "Kitchen", "Free parking", "Washer", "TV"] },
  { category: "Trending", maxGuests: 6, bedrooms: 3, beds: 3, bathrooms: 2.5, hostName: "Diego", geometry: { lat: 9.7489, lng: -83.7534 }, amenities: ["Fast Wifi", "Beach access", "Kitchen", "Patio or balcony", "Free parking", "Self check-in"] },
];

const enrichedListings = sampleListings.map((item, idx) => ({
  ...item,
  ...(enrichment[idx] || {}),
}));

module.exports = { data: enrichedListings };
