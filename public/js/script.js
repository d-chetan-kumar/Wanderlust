(() => {
  "use strict";

  const GUEST_WISHLIST_KEY = "wl_guest_wishlist";
  const pageCache = new Map();
  const CACHE_TTL_MS = 12000;
  let activeNavAbort = null;
  let activeEventSource = null;
  let leafletPromise = null;

  // Progress bar helpers
  const progressBar = document.getElementById("wl-progress-bar");
  let progressTimer = null;

  function startProgress() {
    if (!progressBar) return;
    clearTimeout(progressTimer);
    progressBar.classList.add("active");
    progressBar.style.width = "25%";
    progressTimer = setTimeout(() => {
      progressBar.style.width = "72%";
    }, 100);
  }

  function finishProgress() {
    if (!progressBar) return;
    clearTimeout(progressTimer);
    progressBar.style.width = "100%";
    setTimeout(() => {
      progressBar.classList.remove("active");
      setTimeout(() => {
        if (!progressBar.classList.contains("active")) {
          progressBar.style.width = "0%";
        }
      }, 200);
    }, 120);
  }

  function isLoggedIn() {
    return document.body.dataset.loggedIn === "true";
  }

  // Toast helper
  function showToast(message) {
    const toastEl = document.getElementById("wlToast");
    const toastBody = document.getElementById("wlToastBody");
    if (!toastEl || !toastBody || typeof bootstrap === "undefined") return;
    toastBody.textContent = message;
    bootstrap.Toast.getOrCreateInstance(toastEl, { delay: 2500 }).show();
  }

  // Guest wishlist localStorage helpers
  function getGuestWishlist() {
    try {
      const raw = localStorage.getItem(GUEST_WISHLIST_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function setGuestWishlist(ids) {
    try {
      localStorage.setItem(GUEST_WISHLIST_KEY, JSON.stringify(ids));
    } catch {}
  }

  function syncHeartButtons(id, isSaved) {
    document
      .querySelectorAll(`.wl-heart-btn[data-listing-id="${id}"], .wl-heart-btn-inline[data-listing-id="${id}"]`)
      .forEach((btn) => {
        btn.classList.toggle("saved", isSaved);
        const icon = btn.querySelector("i");
        if (icon) {
          icon.classList.toggle("fa-solid", isSaved);
          icon.classList.toggle("fa-regular", !isSaved);
        }
        const label = btn.querySelector("span");
        if (label) {
          label.textContent = isSaved ? "Saved" : "Save";
        }
      });
  }

  // On-demand Leaflet loader (only when a map exists on the page)
  function ensureLeaflet() {
    if (typeof window.L !== "undefined") return Promise.resolve(window.L);
    if (leafletPromise) return leafletPromise;

    leafletPromise = new Promise((resolve, reject) => {
      if (!document.querySelector('link[data-wl-leaflet="1"]')) {
        const css = document.createElement("link");
        css.rel = "stylesheet";
        css.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
        css.dataset.wlLeaflet = "1";
        document.head.appendChild(css);
      }

      const script = document.createElement("script");
      script.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
      script.async = true;
      script.onload = () => resolve(window.L);
      script.onerror = reject;
      document.body.appendChild(script);
    });
    return leafletPromise;
  }

  // Page-specific feature initializer (runs on initial load & after every soft transition)
  function initPageFeatures() {
    // 0. Ensure page modals live directly under <body> so they always layer above backdrop
    const mainEl = document.getElementById("wl-main");
    if (mainEl) {
      mainEl.querySelectorAll(".modal").forEach((modalEl) => {
        if (modalEl.id) {
          document.querySelectorAll(`body > .wl-page-modal#${modalEl.id}`).forEach((dup) => dup.remove());
        }
        modalEl.classList.add("wl-page-modal");
        document.body.appendChild(modalEl);
      });
    }

    // 1. Bootstrap Form Validation
    document.querySelectorAll(".needs-validation").forEach((form) => {
      if (form.dataset.wlValidated === "1") return;
      form.dataset.wlValidated = "1";
      form.addEventListener(
        "submit",
        (event) => {
          if (!form.checkValidity()) {
            event.preventDefault();
            event.stopPropagation();
          } else if ((form.method || "get").toUpperCase() !== "GET") {
            pageCache.clear();
            startProgress();
          }
          form.classList.add("was-validated");
        },
        false
      );
    });

    // 2. Display Total Before/After Taxes Toggle
    const taxSwitches = [
      document.getElementById("taxSwitch"),
      document.getElementById("taxSwitchMobile"),
    ].filter(Boolean);

    function applyTaxState(includeTax) {
      taxSwitches.forEach((sw) => {
        sw.checked = includeTax;
      });
      document.querySelectorAll(".wl-price-value").forEach((el) => {
        const base = Number(el.dataset.basePrice || 0);
        const taxed = Number(el.dataset.taxPrice || base);
        const value = includeTax ? taxed : base;
        el.innerHTML = `&#8377;${value.toLocaleString("en-IN")}`;
      });
      document.querySelectorAll(".wl-tax-note").forEach((note) => {
        note.classList.toggle("d-none", !includeTax);
      });
      try {
        localStorage.setItem("wl_include_tax", includeTax ? "1" : "0");
      } catch {}
    }

    if (taxSwitches.length) {
      let savedTax = false;
      try {
        savedTax = localStorage.getItem("wl_include_tax") === "1";
      } catch {}
      if (savedTax) applyTaxState(true);

      taxSwitches.forEach((sw) => {
        sw.addEventListener("change", (e) => applyTaxState(e.target.checked));
      });
    }

    // 3. Sync Guest Wishlist Hearts & Hydrate /wishlists page
    if (!isLoggedIn()) {
      getGuestWishlist().forEach((id) => syncHeartButtons(id, true));
    }

    const wishlistPage = document.getElementById("wishlistPage");
    if (wishlistPage && !isLoggedIn() && Number(wishlistPage.dataset.serverCount || 0) === 0) {
      const guestIds = getGuestWishlist();
      const grid = document.getElementById("guestWishlistGrid");
      const empty = document.getElementById("emptyWishlistState");
      if (guestIds.length && grid) {
        fetch(`/listings/api/batch?ids=${encodeURIComponent(guestIds.join(","))}`)
          .then((r) => r.json())
          .then(({ listings }) => {
            if (!listings || !listings.length) return;
            if (empty) empty.classList.add("d-none");
            grid.innerHTML = listings
              .map((item) => {
                const imgUrl =
                  (item.image && item.image.url) ||
                  "https://images.unsplash.com/photo-1625505826533-5c80aca7d157?auto=format&fit=crop&w=800&q=60";
                const reviews = item.reviews || [];
                const avg = reviews.length
                  ? (reviews.reduce((s, r) => s + (r.rating || 0), 0) / reviews.length).toFixed(1)
                  : "New";
                return `
                  <div class="col">
                    <div class="wl-listing-card h-100">
                      <div class="wl-card-img-wrap">
                        <a href="/listings/${item._id}" class="d-block w-100 h-100">
                          <img src="${imgUrl}" class="wl-card-img" alt="${item.title}" />
                        </a>
                        <button type="button" class="wl-heart-btn saved" data-listing-id="${item._id}" aria-label="Remove from wishlist">
                          <i class="fa-solid fa-heart"></i>
                        </button>
                      </div>
                      <a href="/listings/${item._id}" class="wl-card-link text-decoration-none text-dark d-block mt-2 pt-1">
                        <div class="d-flex justify-content-between align-items-start gap-2">
                          <div class="wl-card-location fw-semibold text-truncate">${item.location || ""}, ${item.country || ""}</div>
                          <div class="wl-card-rating text-nowrap"><i class="fa-solid fa-star"></i> <span>${avg}</span></div>
                        </div>
                        <div class="wl-card-subtitle text-muted text-truncate">${item.title}</div>
                        <div class="wl-card-price mt-1">
                          <span class="fw-semibold">&#8377;${Number(item.price || 0).toLocaleString("en-IN")}</span>
                          <span class="text-dark">night</span>
                        </div>
                      </a>
                    </div>
                  </div>`;
              })
              .join("");
          })
          .catch(() => {});
      }
    }

    // 3b. Live Image Preview on New Listing Form
    const newImgInput = document.getElementById("imageUrl");
    const newImgPreview = document.getElementById("newImagePreview");
    if (newImgInput && newImgPreview) {
      const fallbackUrl =
        "https://images.unsplash.com/photo-1625505826533-5c80aca7d157?auto=format&fit=crop&w=1200&q=80";
      newImgInput.addEventListener("input", () => {
        const val = newImgInput.value.trim();
        newImgPreview.src = val || fallbackUrl;
      });
    }

    // 4. Show Page: Share Button
    const shareBtn = document.getElementById("shareListingBtn");
    if (shareBtn) {
      shareBtn.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(window.location.href);
          showToast("Listing link copied to clipboard!");
        } catch {
          showToast("Share link ready in your address bar");
        }
      });
    }

    // 5. Show Page: Live Availability Calendar & Interactive Booking Calculator
    const calc = document.getElementById("bookingCalculator");
    if (calc) {
      const listingId = calc.dataset.listingId;
      const rate = Number(calc.dataset.nightlyRate || 0);
      let avail = { today: new Date().toISOString().split("T")[0], bookedDates: [], heldDates: [] };
      try {
        avail = JSON.parse(calc.dataset.availability || "{}");
      } catch {}

      const idempEl = document.getElementById("bookingIdempotencyKey");
      if (idempEl && !idempEl.value) {
        idempEl.value =
          typeof crypto !== "undefined" && crypto.randomUUID
            ? crypto.randomUUID()
            : `wl-${Date.now()}-${Math.random().toString(16).slice(2)}`;
      }

      const checkInEl = document.getElementById("checkIn");
      const checkOutEl = document.getElementById("checkOut");
      const nightsEl = document.getElementById("calcNights");
      const baseEl = document.getElementById("calcBase");
      const serviceEl = document.getElementById("calcService");
      const taxesEl = document.getElementById("calcTaxes");
      const totalEl = document.getElementById("calcTotal");
      const conflictAlert = document.getElementById("bookingConflictAlert");
      const reserveBtn = document.getElementById("reserveBtn");
      const calGrid = document.getElementById("wlCalendarGrid");
      const calMonthLabel = document.getElementById("calMonthLabel");
      const calPrevBtn = document.getElementById("calPrevBtn");
      const calNextBtn = document.getElementById("calNextBtn");

      const toYmd = (y, m, d) =>
        `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

      function enumerateLocalNights(startStr, endStr) {
        if (!startStr || !endStr || endStr <= startStr) return [];
        const [sy, sm, sd] = startStr.split("-").map(Number);
        const [ey, em, ed] = endStr.split("-").map(Number);
        const cur = new Date(sy, sm - 1, sd);
        const end = new Date(ey, em - 1, ed);
        const list = [];
        while (cur < end && list.length < 90) {
          list.push(toYmd(cur.getFullYear(), cur.getMonth(), cur.getDate()));
          cur.setDate(cur.getDate() + 1);
        }
        return list;
      }

      function occupiedSet() {
        return new Set([...(avail.bookedDates || []), ...(avail.heldDates || [])]);
      }

      let pickMode = "checkIn"; // toggles between checkIn and checkOut
      const initDate = checkInEl && checkInEl.value ? new Date(checkInEl.value + "T12:00:00") : new Date();
      let viewYear = initDate.getFullYear();
      let viewMonth = initDate.getMonth();

      function renderCalendar() {
        if (!calGrid || !calMonthLabel) return;
        const monthDate = new Date(viewYear, viewMonth, 1);
        calMonthLabel.textContent = monthDate.toLocaleDateString("en-IN", {
          month: "long",
          year: "numeric",
        });

        const firstDay = monthDate.getDay();
        const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
        const todayStr = avail.today || new Date().toISOString().split("T")[0];
        const occ = occupiedSet();
        const selIn = checkInEl ? checkInEl.value : "";
        const selOut = checkOutEl ? checkOutEl.value : "";

        const cells = [];
        for (let i = 0; i < firstDay; i++) {
          cells.push('<span class="wl-cal-day empty"></span>');
        }

        for (let day = 1; day <= daysInMonth; day++) {
          const ymd = toYmd(viewYear, viewMonth, day);
          const isPast = ymd < todayStr;
          const isBooked = occ.has(ymd);
          const isToday = ymd === todayStr;
          const isSelected = ymd === selIn || ymd === selOut;
          const inRange = selIn && selOut && ymd > selIn && ymd < selOut;

          // Exclusive checkout: a booked night can still be selected as checkOut if picking checkOut and prior nights are free
          let canPickAsCheckout = false;
          if (!isPast && isBooked && pickMode === "checkOut" && selIn && ymd > selIn) {
            const nightsBefore = enumerateLocalNights(selIn, ymd);
            if (nightsBefore.length && nightsBefore.every((n) => !occ.has(n))) {
              canPickAsCheckout = true;
            }
          }

          const classes = ["wl-cal-day"];
          if (isPast) classes.push("past");
          else if (isBooked) classes.push("booked");
          if (canPickAsCheckout) classes.push("checkout-allowed");
          if (isToday) classes.push("today");
          if (inRange) classes.push("in-range");
          if (isSelected) classes.push("selected");

          const disabled = isPast || (isBooked && !canPickAsCheckout);
          cells.push(
            `<button type="button" class="${classes.join(" ")}" data-date="${ymd}" ${disabled ? "disabled" : ""} title="${isBooked ? "Occupied night (checkout allowed if prior nights are free)" : ymd}">${day}</button>`
          );
        }

        calGrid.innerHTML = cells.join("");
      }

      function updateBookingCalc() {
        if (!checkInEl || !checkOutEl) return;
        const startStr = checkInEl.value;
        let endStr = checkOutEl.value;

        if (startStr) {
          const [sy, sm, sd] = startStr.split("-").map(Number);
          const nextDay = new Date(sy, sm - 1, sd + 1);
          const minOut = toYmd(nextDay.getFullYear(), nextDay.getMonth(), nextDay.getDate());
          checkOutEl.min = minOut;
          if (!endStr || endStr <= startStr) {
            endStr = minOut;
            checkOutEl.value = minOut;
          }
        }

        const nightsList = enumerateLocalNights(startStr, endStr);
        const nights = nightsList.length > 0 ? nightsList.length : 1;

        const base = rate * nights;
        const service = Math.round(base * 0.12);
        const taxes = Math.round(base * 0.18);
        const total = base + service + taxes;

        if (nightsEl) nightsEl.textContent = String(nights);
        if (baseEl) baseEl.innerHTML = `&#8377;${base.toLocaleString("en-IN")}`;
        if (serviceEl) serviceEl.innerHTML = `&#8377;${service.toLocaleString("en-IN")}`;
        if (taxesEl) taxesEl.innerHTML = `&#8377;${taxes.toLocaleString("en-IN")}`;
        if (totalEl) totalEl.innerHTML = `&#8377;${total.toLocaleString("en-IN")}`;

        const occ = occupiedSet();
        const hasConflict = nightsList.some((d) => occ.has(d));
        if (conflictAlert) {
          conflictAlert.textContent = "Some selected nights are already reserved. Please pick free dates on the calendar.";
          conflictAlert.classList.toggle("d-none", !hasConflict);
        }
        if (reserveBtn) reserveBtn.disabled = hasConflict;
        renderCalendar();
      }

      if (calGrid) {
        calGrid.addEventListener("click", (e) => {
          const btn = e.target.closest(".wl-cal-day[data-date]");
          if (!btn || btn.disabled || !checkInEl || !checkOutEl) return;
          const picked = btn.dataset.date;
          const occ = occupiedSet();

          if (pickMode === "checkIn" || !checkInEl.value || picked <= checkInEl.value) {
            if (occ.has(picked)) return;
            checkInEl.value = picked;
            const [py, pm, pd] = picked.split("-").map(Number);
            const nextDay = new Date(py, pm - 1, pd + 1);
            checkOutEl.value = toYmd(nextDay.getFullYear(), nextDay.getMonth(), nextDay.getDate());
            pickMode = "checkOut";
          } else {
            const nights = enumerateLocalNights(checkInEl.value, picked);
            if (!nights.length || nights.some((n) => occ.has(n))) {
              showToast("Selected range crosses an already booked night");
              return;
            }
            checkOutEl.value = picked;
            pickMode = "checkIn";
          }
          updateBookingCalc();
        });
      }

      if (calPrevBtn) {
        calPrevBtn.addEventListener("click", () => {
          viewMonth -= 1;
          if (viewMonth < 0) {
            viewMonth = 11;
            viewYear -= 1;
          }
          renderCalendar();
        });
      }
      if (calNextBtn) {
        calNextBtn.addEventListener("click", () => {
          viewMonth += 1;
          if (viewMonth > 11) {
            viewMonth = 0;
            viewYear += 1;
          }
          renderCalendar();
        });
      }

      if (checkInEl && checkOutEl) {
        checkInEl.addEventListener("change", updateBookingCalc);
        checkOutEl.addEventListener("change", updateBookingCalc);
        updateBookingCalc();
      }

      // Refresh authoritative availability from backend on SSE, focus, or reconnect
      async function refreshAvailability() {
        if (!listingId || !document.body.contains(calc)) return;
        try {
          const res = await fetch(`/listings/${listingId}/availability`, { cache: "no-store" });
          if (!res.ok) return;
          const fresh = await res.json();
          avail = fresh;
          updateBookingCalc();
        } catch {}
      }

      if (activeEventSource) {
        activeEventSource.close();
        activeEventSource = null;
      }
      if (listingId && typeof EventSource !== "undefined") {
        activeEventSource = new EventSource(`/listings/${listingId}/availability/stream`);
        const onLive = (ev) => {
          try {
            const data = JSON.parse(ev.data);
            avail = data;
            updateBookingCalc();
          } catch {}
        };
        activeEventSource.addEventListener("snapshot", onLive);
        activeEventSource.addEventListener("availability", (ev) => {
          onLive(ev);
          showToast("Calendar availability updated in real time");
        });
      }

      window.addEventListener("focus", refreshAvailability, { passive: true });
    }

    // 6. Show Page: Lazy Interactive Leaflet Map + Grounded Nearby Places Discovery
    const mapEl = document.getElementById("listing-map");
    if (mapEl && !mapEl.dataset.wlMapInit) {
      mapEl.dataset.wlMapInit = "1";
      const listingId = mapEl.dataset.listingId;
      const latAttr = parseFloat(mapEl.dataset.lat);
      const lngAttr = parseFloat(mapEl.dataset.lng);
      const locationText = mapEl.dataset.location || "";
      const titleText = mapEl.dataset.title || "Exact location provided after booking";

      ensureLeaflet()
        .then((L) => {
          if (!document.body.contains(mapEl)) return;
          let mapInstance = null;
          let nearbyLayer = null;
          let allPlaces = [];
          let activeNearbyCat = "All";
          const markerByKey = new Map();

          function renderNearbyPlaces() {
            const listEl = document.getElementById("nearbyPlacesList");
            if (!listEl) return;
            const filtered =
              activeNearbyCat === "All"
                ? allPlaces
                : allPlaces.filter((p) => p.category === activeNearbyCat);

            if (nearbyLayer) nearbyLayer.clearLayers();
            markerByKey.clear();

            if (!filtered.length) {
              listEl.innerHTML =
                '<div class="text-muted small py-3">No grounded places found for this filter nearby.</div>';
              return;
            }

            listEl.innerHTML = filtered
              .map(
                (p, idx) => `
              <div class="wl-nearby-item" data-nearby-idx="${idx}">
                <div class="d-flex justify-content-between align-items-start gap-2">
                  <div class="fw-semibold small text-dark"><i class="${p.icon} me-1 text-danger"></i>${p.name}</div>
                  <span class="badge rounded-pill text-bg-light border flex-shrink-0">${p.distanceLabel}</span>
                </div>
                <div class="text-muted" style="font-size:0.74rem;">${p.category} &middot; ${p.kind}${p.address ? " &middot; " + p.address : ""}</div>
              </div>`
              )
              .join("");

            if (mapInstance && nearbyLayer) {
              filtered.forEach((p, idx) => {
                const m = L.circleMarker([p.lat, p.lng], {
                  radius: 7,
                  color: "#ffffff",
                  weight: 2,
                  fillColor: "#111827",
                  fillOpacity: 0.92,
                })
                  .bindPopup(`<strong>${p.name}</strong><br>${p.category} &middot; ${p.distanceLabel} away`)
                  .addTo(nearbyLayer);
                markerByKey.set(String(idx), m);
              });
            }
          }

          function renderMap(lat, lng) {
            mapInstance = L.map(mapEl, { scrollWheelZoom: false }).setView([lat, lng], 13);
            L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
              maxZoom: 18,
              attribution: "&copy; OpenStreetMap contributors",
            }).addTo(mapInstance);

            L.circle([lat, lng], {
              color: "#ff385c",
              fillColor: "#ff385c",
              fillOpacity: 0.16,
              radius: 1500,
            }).addTo(mapInstance);

            const pinIcon = L.divIcon({
              className: "wl-map-pin",
              html: '<div style="width:42px;height:42px;border-radius:50%;background:#ff385c;color:#fff;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 12px rgba(0,0,0,0.3);border:3px solid #fff;"><i class="fa-solid fa-house"></i></div>',
              iconSize: [42, 42],
              iconAnchor: [21, 21],
            });

            L.marker([lat, lng], { icon: pinIcon })
              .addTo(mapInstance)
              .bindPopup(`<strong>${titleText}</strong><br>${locationText}`);

            nearbyLayer = L.layerGroup().addTo(mapInstance);
          }

          const startPromise =
            !Number.isNaN(latAttr) && !Number.isNaN(lngAttr)
              ? Promise.resolve({ lat: latAttr, lng: lngAttr })
              : locationText
              ? fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(locationText)}`)
                  .then((r) => r.json())
                  .then((res) => (res && res[0] ? { lat: parseFloat(res[0].lat), lng: parseFloat(res[0].lon) } : { lat: 20.5937, lng: 78.9629 }))
                  .catch(() => ({ lat: 20.5937, lng: 78.9629 }))
              : Promise.resolve({ lat: 20.5937, lng: 78.9629 });

          startPromise.then(({ lat, lng }) => {
            if (!document.body.contains(mapEl)) return;
            renderMap(lat, lng);

            if (listingId) {
              fetch(`/listings/${listingId}/nearby`)
                .then((r) => r.json())
                .then((data) => {
                  const srcEl = document.getElementById("nearbySourceLabel");
                  if (srcEl) {
                    srcEl.textContent = data.unavailable ? "Live lookup unavailable" : data.source || "OpenStreetMap";
                  }
                  allPlaces = data.places || [];
                  renderNearbyPlaces();
                })
                .catch(() => {
                  const srcEl = document.getElementById("nearbySourceLabel");
                  if (srcEl) srcEl.textContent = "Unavailable";
                });
            }
          });

          const pillsWrap = document.getElementById("nearbyFilterPills");
          if (pillsWrap) {
            pillsWrap.addEventListener("click", (e) => {
              const btn = e.target.closest("[data-nearby-cat]");
              if (!btn) return;
              activeNearbyCat = btn.dataset.nearbyCat;
              pillsWrap.querySelectorAll("[data-nearby-cat]").forEach((b) => b.classList.toggle("active", b === btn));
              renderNearbyPlaces();
            });
          }

          const listEl = document.getElementById("nearbyPlacesList");
          if (listEl) {
            listEl.addEventListener("click", (e) => {
              const row = e.target.closest("[data-nearby-idx]");
              if (!row || !mapInstance) return;
              const marker = markerByKey.get(row.dataset.nearbyIdx);
              if (marker) {
                mapInstance.setView(marker.getLatLng(), 15, { animate: true });
                marker.openPopup();
              }
            });
          }
        })
        .catch(() => {});
    }
  }

  // Cleanup any open Bootstrap modals/backdrops/collapses/SSE before swapping DOM
  function cleanupOverlays() {
    if (activeEventSource) {
      activeEventSource.close();
      activeEventSource = null;
    }
    document.querySelectorAll(".modal").forEach((m) => {
      if (typeof bootstrap !== "undefined") {
        const inst = bootstrap.Modal.getInstance(m);
        if (inst) {
          try { inst.dispose(); } catch {}
        }
      }
      m.classList.remove("show");
      m.style.display = "none";
    });
    document.querySelectorAll("body > .wl-page-modal").forEach((m) => m.remove());
    document.querySelectorAll(".modal-backdrop").forEach((b) => b.remove());
    document.body.classList.remove("modal-open");
    document.body.style.removeProperty("overflow");
    document.body.style.removeProperty("padding-right");

    const collapseEl = document.getElementById("wlSubnavCollapse");
    if (collapseEl && collapseEl.classList.contains("show") && typeof bootstrap !== "undefined") {
      const inst = bootstrap.Collapse.getInstance(collapseEl);
      if (inst) inst.hide();
    }
  }

  async function fetchPageHtml(url, signal) {
    const cached = pageCache.get(url);
    if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
      return cached.html;
    }
    const res = await fetch(url, {
      method: "GET",
      headers: { "X-Requested-With": "wl-nav" },
      signal,
    });
    const contentType = res.headers.get("content-type") || "";
    if (!contentType.includes("text/html")) {
      throw new Error("Non-HTML response");
    }
    const html = await res.text();
    pageCache.set(url, { html, ts: Date.now() });
    return html;
  }

  async function navigateTo(targetUrl, pushState = true) {
    const urlObj = new URL(targetUrl, window.location.origin);
    const fullUrl = urlObj.pathname + urlObj.search;

    if (activeNavAbort) activeNavAbort.abort();
    activeNavAbort = new AbortController();

    const mainEl = document.getElementById("wl-main");
    startProgress();
    if (mainEl) mainEl.classList.add("wl-loading");

    try {
      const html = await fetchPageHtml(fullUrl, activeNavAbort.signal);
      const parsed = new DOMParser().parseFromString(html, "text/html");
      const newMain = parsed.getElementById("wl-main");
      const newHeader = parsed.querySelector("header.wl-header");
      const curHeader = document.querySelector("header.wl-header");

      if (!newMain || !mainEl) {
        window.location.href = targetUrl;
        return;
      }

      cleanupOverlays();

      document.title = parsed.title || document.title;
      document.body.dataset.loggedIn = parsed.body.dataset.loggedIn || "false";

      if (newHeader && curHeader) {
        curHeader.replaceWith(newHeader);
      }

      mainEl.innerHTML = newMain.innerHTML;
      mainEl.classList.remove("wl-loading", "wl-page-enter");
      void mainEl.offsetWidth; // trigger smooth entrance animation
      mainEl.classList.add("wl-page-enter");

      if (pushState) {
        history.pushState({ wlUrl: fullUrl + urlObj.hash }, "", fullUrl + urlObj.hash);
      }

      initPageFeatures();

      if (urlObj.hash) {
        const target = document.querySelector(urlObj.hash);
        if (target) target.scrollIntoView({ behavior: "smooth" });
      } else {
        window.scrollTo({ top: 0, behavior: "instant" });
      }
    } catch (err) {
      if (err && err.name === "AbortError") return;
      window.location.href = targetUrl;
    } finally {
      finishProgress();
    }
  }

  // Hover prefetch for snappy transitions
  document.addEventListener(
    "pointerenter",
    (e) => {
      if (!e.target || typeof e.target.closest !== "function") return;
      const link = e.target.closest("a[href]");
      if (!link) return;
      if (link.target === "_blank" || link.hasAttribute("download")) return;
      const href = link.getAttribute("href");
      if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:")) return;
      const url = new URL(link.href, window.location.origin);
      if (url.origin !== window.location.origin || url.pathname === "/logout") return;
      const key = url.pathname + url.search;
      const cached = pageCache.get(key);
      if (!cached || Date.now() - cached.ts >= CACHE_TTL_MS) {
        fetchPageHtml(key).catch(() => {});
      }
    },
    true
  );

  // Global Click Delegation (Wishlist Hearts + Smooth Soft Navigation)
  document.addEventListener("click", async (e) => {
    const heartBtn = e.target.closest(".wl-heart-btn, .wl-heart-btn-inline");
    if (heartBtn) {
      e.preventDefault();
      e.stopPropagation();

      const id = heartBtn.dataset.listingId;
      if (!id) return;
      pageCache.clear();

      if (isLoggedIn()) {
        try {
          const res = await fetch(`/listings/${id}/wishlist`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
          });
          const data = await res.json();
          if (res.ok && !data.guest) {
            syncHeartButtons(id, data.wishlisted);
            showToast(data.wishlisted ? "Saved to your wishlist" : "Removed from wishlist");
          }
        } catch {
          showToast("Could not update wishlist");
        }
      } else {
        const list = getGuestWishlist();
        const idx = list.indexOf(id);
        const saved = idx === -1;
        if (saved) list.push(id);
        else list.splice(idx, 1);
        setGuestWishlist(list);
        syncHeartButtons(id, saved);
        showToast(saved ? "Saved to your wishlist" : "Removed from wishlist");

        const wishlistPage = document.getElementById("wishlistPage");
        if (wishlistPage && !saved) {
          const col = heartBtn.closest(".col");
          if (col) col.remove();
          const grid = document.getElementById("guestWishlistGrid");
          const empty = document.getElementById("emptyWishlistState");
          if (grid && empty && grid.children.length === 0) {
            empty.classList.remove("d-none");
          }
        }
      }
      return;
    }

    // Soft navigation for internal links
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = e.target.closest("a[href]");
    if (!link) return;
    if (link.target === "_blank" || link.hasAttribute("download") || link.dataset.noSoftNav === "1") return;
    const rawHref = link.getAttribute("href");
    if (!rawHref || rawHref.startsWith("#") || rawHref.startsWith("mailto:") || rawHref.startsWith("tel:")) return;

    const url = new URL(link.href, window.location.origin);
    if (url.origin !== window.location.origin || url.pathname === "/logout") return;
    if (url.pathname === window.location.pathname && url.search === window.location.search && url.hash) return;

    e.preventDefault();
    navigateTo(url.href, true);
  });

  // Smooth GET form navigation (Search pill & Filters modal) + progress on POST forms
  document.addEventListener("submit", (e) => {
    const form = e.target;
    if (!form || form.tagName !== "FORM") return;
    if (form.dataset.noSoftNav === "1") return;
    const method = (form.getAttribute("method") || "GET").toUpperCase();
    if (method === "GET") {
      e.preventDefault();
      const action = form.getAttribute("action") || window.location.pathname;
      const params = new URLSearchParams(new FormData(form));
      // Strip empty parameters for cleaner URLs
      for (const [k, v] of [...params.entries()]) {
        if (!String(v).trim()) params.delete(k);
      }
      const query = params.toString();
      navigateTo(action + (query ? `?${query}` : ""), true);
    } else {
      pageCache.clear();
      if (!form.classList.contains("needs-validation") || form.checkValidity()) {
        startProgress();
      }
    }
  });

  window.addEventListener("popstate", () => {
    navigateTo(window.location.href, false);
  });

  initPageFeatures();

  // Floating AI Travel Concierge Widget (persists across soft navigation)
  const chatFab = document.getElementById("wlChatbotFab");
  const chatDrawer = document.getElementById("wlChatbotDrawer");
  const chatClose = document.getElementById("wlChatbotClose");
  const chatForm = document.getElementById("wlChatbotForm");
  const chatInput = document.getElementById("wlChatbotInput");
  const chatMessages = document.getElementById("wlChatbotMessages");
  const chatProvider = document.getElementById("wlChatbotProvider");
  const chatHistory = [];

  function escapeChatHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatInlineChatMd(escapedLine) {
    return escapedLine
      .replace(/&lt;br\s*\/?&gt;/gi, "<br>")
      .replace(/\[([^\]]+)\]\((\/[^\s)]+)\)/g, '<a href="$2" class="wl-chat-inline-link">$1</a>')
      .replace(/(^|[\s(])(\/listings\/[a-fA-F0-9]{24})(?=$|[\s).,;])/g, '$1<a href="$2" class="wl-chat-inline-link">$2</a>')
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/`([^`]+)`/g, '<code class="px-1 bg-light rounded">$1</code>');
  }

  function formatBotReplyHtml(rawText) {
    const escaped = escapeChatHtml(rawText).replace(/\r\n/g, "\n");
    const lines = escaped.split("\n");
    const blocks = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i].trim();
      if (!line) {
        i++;
        continue;
      }

      // Horizontal divider
      if (/^-{3,}$/.test(line)) {
        blocks.push('<hr class="wl-chat-divider" />');
        i++;
        continue;
      }

      // Markdown heading (# / ## / ###)
      const hMatch = line.match(/^#{1,4}\s+(.+)$/);
      if (hMatch) {
        blocks.push(`<div class="wl-chat-heading">${formatInlineChatMd(hMatch[1])}</div>`);
        i++;
        continue;
      }

      // Markdown pipe table block
      if (line.includes("|") && i + 1 < lines.length && /^\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1].trim())) {
        const parseRow = (rowStr) =>
          rowStr
            .trim()
            .replace(/^\|/, "")
            .replace(/\|$/, "")
            .split("|")
            .map((c) => formatInlineChatMd(c.trim()));

        const headers = parseRow(line);
        i += 2; // skip header + separator
        const bodyRows = [];
        while (i < lines.length && lines[i].trim().includes("|")) {
          bodyRows.push(parseRow(lines[i]));
          i++;
        }
        const ths = headers.map((h) => `<th>${h}</th>`).join("");
        const trs = bodyRows
          .map((cols) => `<tr>${cols.map((c) => `<td>${c}</td>`).join("")}</tr>`)
          .join("");
        blocks.push(`<div class="wl-chat-table-wrap"><table class="wl-chat-table"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></div>`);
        continue;
      }

      // Unordered list (- , * , • )
      if (/^(?:-|\*|•)\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^(?:-|\*|•)\s+/.test(lines[i].trim())) {
          items.push(`<li>${formatInlineChatMd(lines[i].trim().replace(/^(?:-|\*|•)\s+/, ""))}</li>`);
          i++;
        }
        blocks.push(`<ul class="wl-chat-list">${items.join("")}</ul>`);
        continue;
      }

      // Ordered list (1. , 2. )
      if (/^\d+\.\s+/.test(line)) {
        const items = [];
        while (i < lines.length) {
          const cur = lines[i].trim();
          if (/^\d+\.\s+/.test(cur)) {
            items.push(`<li>${formatInlineChatMd(cur.replace(/^\d+\.\s+/, ""))}</li>`);
            i++;
          } else if (cur && !/^(?:#{1,4}\s|-{3,}$|\|)/.test(cur) && lines[i].startsWith("  ")) {
            // Indented continuation line inside numbered item
            if (items.length) {
              items[items.length - 1] = items[items.length - 1].replace(
                /<\/li>$/,
                `<br><span class="text-muted">${formatInlineChatMd(cur)}</span></li>`
              );
            }
            i++;
          } else {
            break;
          }
        }
        blocks.push(`<ol class="wl-chat-list">${items.join("")}</ol>`);
        continue;
      }

      // Standard paragraph (collect consecutive plain lines)
      const pLines = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^(?:#{1,4}\s|-{3,}$|(?:-|\*|•)\s+|\d+\.\s+)/.test(lines[i].trim()) &&
        !(lines[i].includes("|") && i + 1 < lines.length && /^\|?[\s:|-]+\|/.test(lines[i + 1].trim()))
      ) {
        pLines.push(formatInlineChatMd(lines[i].trim()));
        i++;
      }
      if (pLines.length) {
        blocks.push(`<p>${pLines.join("<br>")}</p>`);
      }
    }

    return `<div class="wl-chat-body">${blocks.join("")}</div>`;
  }

  function appendChatBubble(role, text, extraData = null, isError = false) {
    if (!chatMessages) return null;
    const div = document.createElement("div");
    div.className = `wl-chat-msg ${role === "user" ? "user" : isError ? "error" : "bot"}`;
    let html = role === "user" ? `<div>${escapeChatHtml(text)}</div>` : formatBotReplyHtml(text);

    if (extraData && role === "bot" && !isError) {
      // Weather & Attraction pills
      const pills = [];
      if (extraData.weather?.current) {
        const day0 = extraData.weather.daily?.[0];
        const rainText = day0 ? ` · ${day0.precipPct}% rain` : "";
        pills.push(
          `<span class="wl-chat-context-pill"><i class="fa-solid fa-cloud-sun me-1"></i>${escapeChatHtml(
            `${extraData.weather.destination ? extraData.weather.destination + ": " : ""}${extraData.weather.current.tempC}°C ${extraData.weather.current.condition}${rainText}`
          )}</span>`
        );
      }
      (extraData.places || []).slice(0, 3).forEach((p) => {
        pills.push(
          `<span class="wl-chat-context-pill"><i class="fa-solid fa-location-dot me-1"></i>${escapeChatHtml(
            `${p.name} (${p.distanceLabel})`
          )}</span>`
        );
      });
      if (extraData.savedPlan?.url) {
        pills.push(
          `<a href="${escapeChatHtml(extraData.savedPlan.url)}" class="wl-chat-context-pill text-success fw-semibold"><i class="fa-solid fa-route me-1"></i>Open Saved Itinerary</a>`
        );
      }
      if (extraData.itineraryUpdated && extraData.actionSummary) {
        pills.push(
          `<span class="wl-chat-context-pill text-success fw-semibold"><i class="fa-solid fa-check me-1"></i>${escapeChatHtml(
            extraData.actionSummary
          )}</span>`
        );
      }
      if (extraData.requiresAuthForSave) {
        pills.push(
          `<a href="/login?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}" class="wl-chat-context-pill fw-semibold text-danger"><i class="fa-solid fa-lock me-1"></i>Log in to save</a>`
        );
      }
      if (pills.length) {
        html += `<div class="wl-chat-context-pills">${pills.join("")}</div>`;
      }

      // Real DB-Backed Stay Cards
      if (Array.isArray(extraData.stays) && extraData.stays.length) {
        const stayCards = extraData.stays
          .slice(0, 6)
          .map((s) => {
            const img = escapeChatHtml(
              s.imageUrl || "https://images.unsplash.com/photo-1625505826533-5c80aca7d157?auto=format&fit=crop&w=600&q=60"
            );
            const ratingStr = s.avgRating ? `★ ${s.avgRating}` : "★ New";
            const quoteStr = s.quote
              ? ` · Total &#8377;${Number(s.quote.totalPrice || 0).toLocaleString("en-IN")} (${s.quote.nights}n incl. tax)`
              : "";
            const availBadge =
              s.availableForDates === true
                ? `<span class="text-success fw-semibold"> · Available</span>`
                : "";
            return `
              <a href="/listings/${escapeChatHtml(s._id)}" class="wl-chat-stay-card">
                <img src="${img}" alt="${escapeChatHtml(s.title)}" class="wl-chat-stay-thumb" />
                <div class="min-w-0 flex-grow-1">
                  <div class="fw-semibold text-truncate" style="font-size:0.78rem;">${escapeChatHtml(s.title)}</div>
                  <div class="text-muted text-truncate" style="font-size:0.7rem;">
                    ${escapeChatHtml(s.location)}${s.country ? `, ${escapeChatHtml(s.country)}` : ""} &middot; ${ratingStr}
                  </div>
                  <div style="font-size:0.72rem;">
                    <strong>&#8377;${Number(s.price || 0).toLocaleString("en-IN")}</strong>/night${availBadge}${quoteStr}
                  </div>
                </div>
              </a>`;
          })
          .join("");
        html += `<div class="wl-chat-stays-grid">${stayCards}</div>`;
      }

      // Expense Estimate Card
      if (extraData.expensesEstimate) {
        const ex = extraData.expensesEstimate;
        html += `
          <div class="wl-chat-expense-box">
            <div class="d-flex justify-content-between"><span>Stay (${ex.nights}n incl. 12% fee + 18% GST)</span><strong>&#8377;${Number(ex.stayTotal || 0).toLocaleString("en-IN")}</strong></div>
            <div class="d-flex justify-content-between text-muted"><span>Est. Food, Transport &amp; Activities</span><span>&#8377;${Number((ex.foodEstimate || 0) + (ex.transportEstimate || 0) + (ex.activitiesEstimate || 0)).toLocaleString("en-IN")}</span></div>
            <div class="d-flex justify-content-between border-top mt-1 pt-1 fw-bold"><span>Estimated Total</span><span>&#8377;${Number(ex.estimatedTotal || 0).toLocaleString("en-IN")}</span></div>
          </div>`;
      }
    }

    div.innerHTML = html;
    chatMessages.appendChild(div);
    chatMessages.scrollTop = chatMessages.scrollHeight;
    return div;
  }

  let chatInFlight = false;
  async function sendTravelChat(promptText) {
    if (chatInFlight) return;
    const trimmed = String(promptText || "").trim();
    if (!trimmed) return;
    chatInFlight = true;

    appendChatBubble("user", trimmed);
    chatHistory.push({ role: "user", text: trimmed });
    if (chatInput) chatInput.value = "";
    const loadingBubble = appendChatBubble("bot", "Checking live Wanderlust listings, weather & places...");

    const activePlanEl = document.querySelector("[data-active-plan-id]");
    const bookingCalcEl = document.getElementById("bookingCalculator");

    const payload = {
      message: trimmed,
      history: chatHistory.slice(-8),
      planId: activePlanEl ? activePlanEl.dataset.activePlanId : null,
      listingId: bookingCalcEl ? bookingCalcEl.dataset.listingId : null,
    };

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (loadingBubble) loadingBubble.remove();

      if (!res.ok) {
        appendChatBubble("bot", data.error || "Unable to complete Groq AI request.", null, true);
        if (chatProvider && data.code) {
          chatProvider.textContent =
            data.code === "GROQ_NOT_CONFIGURED"
              ? "Config needed: Set GROQ_API_KEY"
              : `Groq status: ${data.code}`;
        }
        return;
      }

      if (chatProvider && data.model) {
        chatProvider.textContent = `Groq (${data.model}) · Live Stays, OSM & Weather`;
      }
      appendChatBubble("bot", data.reply, data, false);
      chatHistory.push({ role: "assistant", text: data.reply });

      if (data.itineraryUpdated && activePlanEl) {
        setTimeout(() => navigateTo(window.location.href, false), 700);
      }
    } catch {
      if (loadingBubble) loadingBubble.remove();
      appendChatBubble("bot", "Network error while contacting Travel Concierge.", null, true);
    } finally {
      chatInFlight = false;
    }
  }

  if (chatFab && chatDrawer) {
    chatFab.addEventListener("click", () => {
      const opening = chatDrawer.classList.contains("d-none");
      chatDrawer.classList.toggle("d-none");
      if (opening && chatInput) chatInput.focus();
    });
    if (chatClose) {
      chatClose.addEventListener("click", () => chatDrawer.classList.add("d-none"));
    }
    document.querySelectorAll("#wlChatbotChips [data-chat-prompt]").forEach((btn) => {
      btn.addEventListener("click", () => sendTravelChat(btn.dataset.chatPrompt));
    });
    if (chatForm) {
      chatForm.addEventListener("submit", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (chatInput) sendTravelChat(chatInput.value);
      });
    }
  }

  window.__wlReady = true;

  // Optional instant section focus for deep links & screenshot verification
  const focusParam = new URLSearchParams(window.location.search).get("focus");
  if (focusParam) {
    const focusMap = { location: "#location-section", reviews: "#reviews-section" };
    const sel = focusMap[focusParam] || `#${focusParam}`;
    const targetEl = document.querySelector(sel);
    if (targetEl) {
      const mainEl = document.getElementById("wl-main");
      if (mainEl) mainEl.classList.remove("wl-page-enter");
      requestAnimationFrame(() => {
        const y = targetEl.getBoundingClientRect().top + window.scrollY - 128;
        window.scrollTo({ top: Math.max(0, y), behavior: "instant" });
      });
    }
  }
})();
