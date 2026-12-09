/* ==========================================
   HERGUARD - COMPLETE APPLICATION
   SOS + GPS + CONTACTS + ALERT HISTORY
   + POLICE STATIONS WITHIN 10 KM
========================================== */

"use strict";

const STORAGE_CONTACTS = "herguard_contacts_v1";
const STORAGE_HISTORY = "herguard_history_v1";

let contacts = readStore(STORAGE_CONTACTS, []);
let historyItems = readStore(STORAGE_HISTORY, []);

let currentPosition = null;

let map = null;
let marker = null;
let accuracyCircle = null;
let watchId = null;

let pendingMessage = "";

let policeMap = null;
let policeMarkers = null;
let policeSearchRunning = false;
let policeUserMarker = null;

const POLICE_RADIUS_METRES = 25000;

/* ==========================================
   1. STORAGE AND GENERAL FUNCTIONS
========================================== */

function readStore(key, fallback) {
    try {
        const value = JSON.parse(localStorage.getItem(key));
        return value ?? fallback;
    } catch (error) {
        console.warn("Could not read local storage:", key, error);
        return fallback;
    }
}

function writeStore(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch (error) {
        console.warn("Could not save local storage:", key, error);
        toast("Could not save data on this device.");
    }
}

function byId(id) {
    return document.getElementById(id);
}

function toast(message) {
    const el = byId("toast");
    if (!el) {
        console.log(message);
        return;
    }

    el.textContent = message;
    el.classList.add("show");

    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => {
        el.classList.remove("show");
    }, 2800);
}

function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, ch => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    }[ch]));
}

function normalizePhone(value) {
    return String(value || "").replace(/[^\d+]/g, "").replace(/^00/, "+");
}

function validPhone(value) {
    const digits = String(value || "").replace(/\D/g, "");
    return digits.length >= 8 && digits.length <= 15;
}

/* ==========================================
   2. MAIN LOCATION MAP
========================================== */

function initMap() {
    const mapElement = byId("map");
    if (!mapElement) return;

    if (!window.L) {
        mapElement.textContent =
            "Map library could not load. Check your internet connection.";
        return;
    }

    if (map) return;

    map = L.map("map").setView([20.5937, 78.9629], 5);

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: "&copy; OpenStreetMap contributors"
    }).addTo(map);
}

function setGpsStatus(text, active = false) {
    const status = byId("gpsStatus");
    const dot = byId("gpsDot");

    if (status) status.textContent = text;
    if (dot) dot.classList.toggle("active", active);
}

function updatePosition(position) {
    const { latitude, longitude, accuracy } = position.coords;

    currentPosition = {
        latitude,
        longitude,
        accuracy,
        timestamp: position.timestamp || Date.now()
    };

    const latEl = byId("latitude");
    const lonEl = byId("longitude");
    const accuracyEl = byId("accuracy");
    const mapsLink = byId("mapsLink");

    if (latEl) latEl.textContent = latitude.toFixed(6);
    if (lonEl) lonEl.textContent = longitude.toFixed(6);
    if (accuracyEl) accuracyEl.textContent = `± ${Math.round(accuracy)} metres`;

    if (mapsLink) {
        mapsLink.href = `https://www.google.com/maps?q=${latitude},${longitude}`;
        mapsLink.classList.remove("disabled");
    }

    setGpsStatus(`GPS active • accuracy ±${Math.round(accuracy)} m`, true);

    const point = [latitude, longitude];

    if (map && window.L) {
        if (marker) {
            marker.setLatLng(point);
        } else {
            marker = L.marker(point).addTo(map);
        }

        if (accuracyCircle) {
            accuracyCircle.setLatLng(point).setRadius(accuracy);
        } else {
            accuracyCircle = L.circle(point, {
                radius: accuracy,
                color: "#e53945",
                fillOpacity: 0.08
            }).addTo(map);
        }

        if (!map.hasUserInteracted) {
            map.setView(point, 16);
        }
    }

    if (policeMap && window.L) {
        if (policeUserMarker) {
            policeUserMarker.setLatLng(point);
        } else if (policeMarkers) {
            policeUserMarker = L.marker(point)
                .bindPopup("Your current location")
                .addTo(policeMap);
        }
    }
}

function locationError(error) {
    let message = "Location unavailable";

    if (error && error.code === 1) message = "Location permission denied";
    if (error && error.code === 2) message = "GPS position unavailable";
    if (error && error.code === 3) message = "GPS request timed out";

    setGpsStatus(message, false);
    toast(message + ". Enable location and try again.");
}

function requestLocation() {
    if (!("geolocation" in navigator)) {
        toast("This browser does not support GPS location.");
        return;
    }

    if (!window.isSecureContext) {
        toast("GPS requires HTTPS. Open the GitHub Pages website.");
        return;
    }

    setGpsStatus("Getting your real GPS location…");

    navigator.geolocation.getCurrentPosition(
        updatePosition,
        locationError,
        {
            enableHighAccuracy: true,
            timeout: 15000,
            maximumAge: 0
        }
    );
}

function startLocationWatch() {
    if (!navigator.geolocation || !window.isSecureContext) return;

    if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
    }

    watchId = navigator.geolocation.watchPosition(
        updatePosition,
        locationError,
        {
            enableHighAccuracy: true,
            maximumAge: 5000,
            timeout: 20000
        }
    );
}

/* ==========================================
   3. EMERGENCY CONTACTS
========================================== */

function renderContacts() {
    const list = byId("contactList");
    const count = byId("contactCount");
    if (!list) return;

    if (count) count.textContent = `${contacts.length} saved`;

    if (!contacts.length) {
        list.innerHTML =
            '<div class="empty-state">No contacts added yet. Add someone you trust.</div>';
        return;
    }

    list.innerHTML = contacts.map(c => `
        <div class="contact-item">
            <div class="avatar">${escapeHtml(String(c.name || "?").trim().charAt(0).toUpperCase())}</div>
            <div class="contact-info">
                <b>${escapeHtml(c.name)}</b>
                <small>${escapeHtml(c.phone)}</small>
            </div>
            <button class="remove-btn" data-remove="${escapeHtml(c.id)}"
                aria-label="Remove ${escapeHtml(c.name)}">Remove</button>
        </div>
    `).join("");

    list.querySelectorAll("[data-remove]").forEach(btn => {
        btn.addEventListener("click", () => {
            contacts = contacts.filter(c => c.id !== btn.dataset.remove);
            writeStore(STORAGE_CONTACTS, contacts);
            renderContacts();
            toast("Contact removed.");
        });
    });
}

const contactForm = byId("contactForm");
if (contactForm) {
    contactForm.addEventListener("submit", event => {
        event.preventDefault();

        const name = (byId("contactName")?.value || "").trim();
        const phone = normalizePhone(byId("contactPhone")?.value || "");

        if (!name || !validPhone(phone)) {
            toast("Enter a name and a valid phone number.");
            return;
        }

        if (contacts.some(c => c.phone === phone)) {
            toast("This number is already saved.");
            return;
        }

        contacts.push({
            id: (window.crypto && crypto.randomUUID)
                ? crypto.randomUUID()
                : `${Date.now()}-${Math.random().toString(16).slice(2)}`,
            name,
            phone
        });

        writeStore(STORAGE_CONTACTS, contacts);
        contactForm.reset();
        renderContacts();
        toast("Emergency contact saved on this device.");
    });
}

/* ==========================================
   4. SOS EMERGENCY ALERT
========================================== */

function buildMessage() {
    const now = new Date().toLocaleString();

    if (currentPosition) {
        const { latitude, longitude, accuracy, timestamp } = currentPosition;

        return `EMERGENCY ALERT from HERGUARD. I may need help. My latest GPS location: https://www.google.com/maps?q=${latitude},${longitude} (accuracy approx. ${Math.round(accuracy)} metres). Location time: ${new Date(timestamp).toLocaleString()}. Alert prepared: ${now}. Please contact me and help if needed.`;
    }

    return `EMERGENCY ALERT from HERGUARD. I may need help. My GPS location is currently unavailable. Please call me immediately. Alert prepared: ${now}.`;
}

function activateSOS() {
    if (!contacts.length) {
        toast("Please add at least one trusted contact first.");
        byId("contacts")?.scrollIntoView({ behavior: "smooth" });
        return;
    }

    if (!currentPosition) requestLocation();

    pendingMessage = buildMessage();

    const alertLocation = byId("alertLocation");
    const modalMessage = byId("modalMessage");
    const modal = byId("sosModal");

    if (alertLocation) {
        alertLocation.textContent = currentPosition
            ? `GPS captured: ${currentPosition.latitude.toFixed(6)}, ${currentPosition.longitude.toFixed(6)} • Google Maps link included.`
            : "No real GPS fix is available yet. Location unavailable; no coordinates invented.";
    }

    if (modalMessage) {
        modalMessage.textContent =
            `Alert prepared for ${contacts.length} saved contact(s). Choose SMS or WhatsApp below.`;
    }

    if (modal) {
        modal.classList.add("show");
        modal.setAttribute("aria-hidden", "false");
    }

    historyItems.unshift({
        time: new Date().toISOString(),
        location: currentPosition
            ? `${currentPosition.latitude.toFixed(5)}, ${currentPosition.longitude.toFixed(5)}`
            : "GPS unavailable",
        contacts: contacts.length
    });

    historyItems = historyItems.slice(0, 20);
    writeStore(STORAGE_HISTORY, historyItems);
    renderHistory();
}

function closeModal() {
    const modal = byId("sosModal");
    if (!modal) return;

    modal.classList.remove("show");
    modal.setAttribute("aria-hidden", "true");
}

byId("sosButton")?.addEventListener("click", activateSOS);
byId("closeModal")?.addEventListener("click", closeModal);

byId("sosModal")?.addEventListener("click", event => {
    if (event.target && event.target.id === "sosModal") closeModal();
});

/* ==========================================
   5. SMS SHARING
========================================== */

byId("smsAllBtn")?.addEventListener("click", () => {
    if (!contacts.length) {
        toast("Add an emergency contact first.");
        return;
    }

    const numbers = contacts.map(c => c.phone).join(",");
    const body = encodeURIComponent(pendingMessage || buildMessage());
    const separator = /iPhone|iPad|iPod/i.test(navigator.userAgent) ? "&" : "?";

    window.location.href = `sms:${numbers}${separator}body=${body}`;
    toast("SMS app opened. Review recipients and tap Send.");
});

/* ==========================================
   6. WHATSAPP SHARING
========================================== */

byId("whatsappBtn")?.addEventListener("click", () => {
    const message = encodeURIComponent(pendingMessage || buildMessage());

    window.open(
        `https://wa.me/?text=${message}`,
        "_blank",
        "noopener"
    );

    toast("WhatsApp opened. Choose your trusted contact and send.");
});

/* ==========================================
   7. ALERT HISTORY
========================================== */

function renderHistory() {
    const el = byId("historyList");
    if (!el) return;

    if (!historyItems.length) {
        el.innerHTML =
            '<div class="empty-state">No SOS alerts prepared on this device.</div>';
        return;
    }

    el.innerHTML = historyItems.map(item => `
        <div class="history-item">
            <span>
                <b>SOS alert prepared</b><br>
                <small>
                    ${escapeHtml(new Date(item.time).toLocaleString())}
                    • ${Number(item.contacts) || 0} contact(s)
                </small>
            </span>
            <span>${escapeHtml(item.location)}</span>
        </div>
    `).join("");
}

byId("clearHistoryBtn")?.addEventListener("click", () => {
    historyItems = [];
    writeStore(STORAGE_HISTORY, historyItems);
    renderHistory();
    toast("History cleared.");
});

/* ==========================================
   8. NAVIGATION AND GPS BUTTONS
========================================== */

byId("enableLocationBtn")?.addEventListener("click", () => {
    requestLocation();
    startLocationWatch();
    byId("location")?.scrollIntoView({ behavior: "smooth" });
});

byId("refreshLocationBtn")?.addEventListener("click", requestLocation);

byId("menuBtn")?.addEventListener("click", () => {
    byId("contacts")?.scrollIntoView({ behavior: "smooth" });
});

document.querySelectorAll(".bottom-nav a").forEach(a => {
    a.addEventListener("click", () => {
        document.querySelectorAll(".bottom-nav a")
            .forEach(x => x.classList.remove("active"));
        a.classList.add("active");
    });
});

/* ==========================================
   9. POLICE STATION MAP
========================================== */

function initPoliceMap() {
    const mapElement = byId("policeMap");
    if (!mapElement || !window.L || policeMap) return;

    policeMap = L.map("policeMap").setView([20.5937, 78.9629], 5);

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: "&copy; OpenStreetMap contributors"
    }).addTo(policeMap);

    policeMarkers = L.layerGroup().addTo(policeMap);
}

/* ==========================================
   10. DISTANCE CALCULATION
========================================== */

function distanceBetween(lat1, lon1, lat2, lon2) {
    const earthRadiusKm = 6371;
    const radians = value => value * Math.PI / 180;

    const dLat = radians(lat2 - lat1);
    const dLon = radians(lon2 - lon1);

    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(radians(lat1)) *
        Math.cos(radians(lat2)) *
        Math.sin(dLon / 2) ** 2;

    return 2 * earthRadiusKm * Math.asin(Math.sqrt(a));
}

/* ==========================================
   11. POLICE STATION SEARCH - 25 KM
========================================== */

async function findNearbyPolice() {
    if (!currentPosition) {
        toast("Please enable GPS location first.");
        requestLocation();
        return;
    }

    if (policeSearchRunning) return;

    if (!policeMap || !policeMarkers) {
        initPoliceMap();
    }

    if (!policeMap || !policeMarkers) {
        toast("Police map could not load. Check your internet connection.");
        return;
    }

    policeSearchRunning = true;

    const status = byId("policeStatus");
    const results = byId("policeResults");

    if (status) status.textContent = "Searching mapped police facilities within 25 km...";
    if (results) {
        results.innerHTML =
            '<div class="empty-state">Searching nearby police stations...</div>';
    }

    const { latitude, longitude } = currentPosition;

    const query = `
        [out:json][timeout:30];
        (
          nwr["amenity"="police"](around:${POLICE_RADIUS_METRES},${latitude},${longitude});
          nwr["police"~"^(station|checkpoint|office|outpost|substation|precinct|patrol)$"](around:${POLICE_RADIUS_METRES},${latitude},${longitude});
          nwr["building"="police"](around:${POLICE_RADIUS_METRES},${latitude},${longitude});
        );
        out center tags;
    `;

    /* Public OpenStreetMap Overpass instances. Availability varies. */
    const servers = [
        "https://ovp.dresel.systems/api-as/interpreter",
        "https://overpass.private.coffee/api/interpreter",
        "https://overpass-api.de/api/interpreter"
    ];

    try {
        let data = null;
        let lastError = null;

        for (const server of servers) {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 18000);

            try {
                const url = `${server}?data=${encodeURIComponent(query)}`;

                const response = await fetch(url, {
                    method: "GET",
                    signal: controller.signal,
                    headers: { "Accept": "application/json" }
                });

                if (!response.ok) {
                    throw new Error(`${server} returned HTTP ${response.status}`);
                }

                const result = await response.json();

                if (!result || !Array.isArray(result.elements)) {
                    throw new Error("Invalid police map response.");
                }

                data = result;
                break;
            } catch (error) {
                lastError = error;
                console.warn("Police data server failed:", server, error);
            } finally {
                clearTimeout(timer);
            }
        }

        if (!data) {
            throw lastError || new Error("All police data servers failed.");
        }

        const uniqueStations = new Map();

        data.elements.forEach(item => {
            const lat = item.lat ?? item.center?.lat;
            const lon = item.lon ?? item.center?.lon;

            if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;

            const distance = distanceBetween(latitude, longitude, lat, lon);
            if (distance > 25) return;

            const tags = item.tags || {};
            const id = `${item.type || "item"}-${item.id}`;

            uniqueStations.set(id, {
                name: tags.name || tags["name:en"] || "Unnamed Police Facility",
                phone: tags.phone || tags["contact:phone"] || "",
                lat,
                lon,
                distance,
                facilityType: tags.police || tags.amenity || "police facility"
            });
        });

        const stations = Array.from(uniqueStations.values())
            .sort((a, b) => a.distance - b.distance);

        policeMarkers.clearLayers();

        const userPoint = [latitude, longitude];

        policeUserMarker = L.marker(userPoint)
            .bindPopup("Your current GPS location")
            .addTo(policeMarkers);

        stations.forEach(station => {
            L.marker([station.lat, station.lon])
                .bindPopup(
                    `<b>${escapeHtml(station.name)}</b><br>${station.distance.toFixed(2)} km away`
                )
                .addTo(policeMarkers);
        });

        if (stations.length) {
            const points = [
                userPoint,
                ...stations.map(station => [station.lat, station.lon])
            ];

            policeMap.fitBounds(points, {
                padding: [25, 25],
                maxZoom: 15
            });
        } else {
            policeMap.setView(userPoint, 13);
        }

        if (!stations.length) {
            if (status) {
                status.textContent = "No mapped police facilities found within 25 km.";
            }
            if (results) {
                results.innerHTML =
                    '<div class="empty-state">No police facilities were found in the available OpenStreetMap data within 25 km. This does not mean no police station exists nearby.</div>';
            }
            return;
        }

        if (status) {
            status.textContent =
                `${stations.length} mapped police facility/facilities found within 25 km.`;
        }

        if (results) {
            results.innerHTML = stations.map(station => {
                const directions =
                    `https://www.google.com/maps/dir/?api=1&destination=${station.lat},${station.lon}`;

                const phoneControl = station.phone
                    ? `<a class="police-call" href="tel:${encodeURIComponent(station.phone)}">Call Station</a>`
                    : `<span class="police-no-phone">Phone unavailable</span>`;

                return `
                    <div class="police-card">
                        <h3>🚔 ${escapeHtml(station.name)}</h3>
                        <p>${station.distance.toFixed(2)} km away</p>
                        <small>${escapeHtml(station.facilityType)}</small>
                        <div class="police-actions">
                            ${phoneControl}
                            <a class="police-directions"
                               href="${directions}"
                               target="_blank"
                               rel="noopener noreferrer">
                               Get Directions ↗
                            </a>
                        </div>
                    </div>
                `;
            }).join("");
        }
    } catch (error) {
        console.error("Police Finder Error:", error);

        if (status) {
            status.textContent = "Police station search temporarily unavailable.";
        }
        if (results) {
            results.innerHTML =
                '<div class="empty-state">Could not connect to the public police map data service. Check your connection and try again later.</div>';
        }
    } finally {
        policeSearchRunning = false;
    }
}

/* ==========================================
   12. POLICE FINDER BUTTON
========================================== */

byId("findPoliceBtn")?.addEventListener("click", findNearbyPolice);

/* ==========================================
   13. INITIALIZE HERGUARD
========================================== */

initMap();
initPoliceMap();
renderContacts();
renderHistory();

/* Track the user's location if permission was previously granted. */
if (navigator.permissions && navigator.permissions.query) {
    navigator.permissions.query({ name: "geolocation" })
        .then(permission => {
            if (permission.state === "granted") {
                startLocationWatch();
            }
        })
        .catch(() => {
            /* Permission query is not supported by every browser. */
        });
}
