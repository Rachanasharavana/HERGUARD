/* HERGUARD - real GPS, local contacts, SOS message preparation */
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

function readStore(key, fallback){try{return JSON.parse(localStorage.getItem(key)) ?? fallback}catch{return fallback}}
function writeStore(key, value){localStorage.setItem(key, JSON.stringify(value))}
function toast(message){const el=document.getElementById("toast");el.textContent=message;el.classList.add("show");clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove("show"),2800)}
function normalizePhone(value){return value.replace(/[^\d+]/g,"").replace(/^00/,"+")}
function validPhone(value){const digits=value.replace(/\D/g,"");return digits.length>=8&&digits.length<=15}
function initMap(){
  if(!window.L){document.getElementById("map").innerHTML='<div class="empty-state">Map library could not load. Check your internet connection.</div>';return}
  map=L.map("map").setView([20.5937,78.9629],5);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:'&copy; OpenStreetMap contributors'}).addTo(map);
}
function setGpsStatus(text,active=false){document.getElementById("gpsStatus").textContent=text;document.getElementById("gpsDot").classList.toggle("active",active)}
function updatePosition(position){
  const {latitude,longitude,accuracy}=position.coords;
  currentPosition={latitude,longitude,accuracy,timestamp:position.timestamp||Date.now()};
  document.getElementById("latitude").textContent=latitude.toFixed(6);
  document.getElementById("longitude").textContent=longitude.toFixed(6);
  document.getElementById("accuracy").textContent=`± ${Math.round(accuracy)} metres`;
  const link=`https://www.google.com/maps?q=${latitude},${longitude}`;
  const mapsLink=document.getElementById("mapsLink");mapsLink.href=link;mapsLink.classList.remove("disabled");
  setGpsStatus(`GPS active • accuracy ±${Math.round(accuracy)} m`,true);
  if(map){const point=[latitude,longitude];map.setView(point,16);if(marker)marker.setLatLng(point);else marker=L.marker(point).addTo(map);if(accuracyCircle)accuracyCircle.setLatLng(point).setRadius(accuracy);else accuracyCircle=L.circle(point,{radius:accuracy,color:"#e53945",fillOpacity:.08}).addTo(map)}
}
function locationError(error){let message="Location unavailable";if(error.code===1)message="Location permission denied";if(error.code===2)message="GPS position unavailable";if(error.code===3)message="GPS request timed out";setGpsStatus(message,false);toast(message+". Enable location and try again.")}
function requestLocation(){
  if(!("geolocation" in navigator)){toast("This browser does not support GPS location.");return}
  if(!window.isSecureContext){toast("GPS requires HTTPS. Open the GitHub Pages website.");return}
  setGpsStatus("Getting your real GPS location…");
  navigator.geolocation.getCurrentPosition(updatePosition,locationError,{enableHighAccuracy:true,timeout:15000,maximumAge:0});
}
function startLocationWatch(){
  if(!navigator.geolocation||!window.isSecureContext)return;
  if(watchId!==null)navigator.geolocation.clearWatch(watchId);
  watchId=navigator.geolocation.watchPosition(updatePosition,locationError,{enableHighAccuracy:true,maximumAge:5000,timeout:20000});
}
function renderContacts(){
  const list=document.getElementById("contactList");document.getElementById("contactCount").textContent=`${contacts.length} saved`;
  if(!contacts.length){list.innerHTML='<div class="empty-state">No contacts added yet. Add someone you trust.</div>';return}
  list.innerHTML=contacts.map(c=>`<div class="contact-item"><div class="avatar">${escapeHtml(c.name.trim().charAt(0).toUpperCase())}</div><div class="contact-info"><b>${escapeHtml(c.name)}</b><small>${escapeHtml(c.phone)}</small></div><button class="remove-btn" data-remove="${c.id}" aria-label="Remove ${escapeHtml(c.name)}">Remove</button></div>`).join("");
  list.querySelectorAll("[data-remove]").forEach(btn=>btn.addEventListener("click",()=>{contacts=contacts.filter(c=>c.id!==btn.dataset.remove);writeStore(STORAGE_CONTACTS,contacts);renderContacts();toast("Contact removed.")}));
}
function escapeHtml(value){return String(value).replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]))}
document.getElementById("contactForm").addEventListener("submit",e=>{
  e.preventDefault();const name=document.getElementById("contactName").value.trim();const phone=normalizePhone(document.getElementById("contactPhone").value.trim());
  if(!name||!validPhone(phone)){toast("Enter a name and a valid phone number.");return}
  if(contacts.some(c=>c.phone===phone)){toast("This number is already saved.");return}
  contacts.push({id:crypto.randomUUID?crypto.randomUUID():String(Date.now()),name,phone});writeStore(STORAGE_CONTACTS,contacts);e.target.reset();renderContacts();toast("Emergency contact saved on this device.");
});
function buildMessage(){
  const now=new Date().toLocaleString();
  if(currentPosition){const {latitude,longitude,accuracy}=currentPosition;return `EMERGENCY ALERT from HERGUARD. I may need help. My latest GPS location: https://www.google.com/maps?q=${latitude},${longitude} (accuracy approx. ${Math.round(accuracy)} metres). Location time: ${new Date(currentPosition.timestamp).toLocaleString()}. Alert prepared: ${now}. Please contact me and help if needed.`}
  return `EMERGENCY ALERT from HERGUARD. I may need help. My GPS location is currently unavailable. Please call me immediately. Alert prepared: ${now}.`;
}
function activateSOS(){
  if(!contacts.length){toast("Please add at least one trusted contact first.");document.getElementById("contacts").scrollIntoView({behavior:"smooth"});return}
  if(!currentPosition){requestLocation()}
  pendingMessage=buildMessage();
  document.getElementById("alertLocation").textContent=currentPosition?`GPS captured: ${currentPosition.latitude.toFixed(6)}, ${currentPosition.longitude.toFixed(6)} • Google Maps link included.`:"No real GPS fix is available yet. The alert will clearly say location unavailable; no coordinates will be invented.";
  document.getElementById("modalMessage").textContent=`Alert prepared for ${contacts.length} saved contact(s). Choose SMS or WhatsApp below.`;
  document.getElementById("sosModal").classList.add("show");document.getElementById("sosModal").setAttribute("aria-hidden","false");
  historyItems.unshift({time:new Date().toISOString(),location:currentPosition?`${currentPosition.latitude.toFixed(5)}, ${currentPosition.longitude.toFixed(5)}`:"GPS unavailable",contacts:contacts.length});
  historyItems=historyItems.slice(0,20);writeStore(STORAGE_HISTORY,historyItems);renderHistory();
}
function closeModal(){document.getElementById("sosModal").classList.remove("show");document.getElementById("sosModal").setAttribute("aria-hidden","true")}
document.getElementById("sosButton").addEventListener("click",activateSOS);
document.getElementById("closeModal").addEventListener("click",closeModal);
document.getElementById("sosModal").addEventListener("click",e=>{if(e.target.id==="sosModal")closeModal()});
document.getElementById("smsAllBtn").addEventListener("click",()=>{
  if(!contacts.length)return;
  const numbers=contacts.map(c=>c.phone).join(",");
  const body=encodeURIComponent(pendingMessage||buildMessage());
  const separator=/iPhone|iPad|iPod/i.test(navigator.userAgent)?"&":"?";
  window.location.href=`sms:${numbers}${separator}body=${body}`;
  toast("SMS app opened. Review recipients and tap Send.");
});
document.getElementById("whatsappBtn").addEventListener("click",()=>{
  const message=encodeURIComponent(pendingMessage||buildMessage());
  // WhatsApp does not support sending one message silently to multiple contacts from a website.
  window.open(`https://wa.me/?text=${message}`,"_blank","noopener");
  toast("WhatsApp share opened. Choose the trusted contact(s) and send.");
});
function renderHistory(){
  const el=document.getElementById("historyList");
  if(!historyItems.length){el.innerHTML='<div class="empty-state">No SOS alerts prepared on this device.</div>';return}
  el.innerHTML=historyItems.map(item=>`<div class="history-item"><span><b>SOS alert prepared</b><br><small>${new Date(item.time).toLocaleString()} • ${item.contacts} contact(s)</small></span><span>${escapeHtml(item.location)}</span></div>`).join("");
}
document.getElementById("clearHistoryBtn").addEventListener("click",()=>{historyItems=[];writeStore(STORAGE_HISTORY,historyItems);renderHistory();toast("History cleared.")});
document.getElementById("enableLocationBtn").addEventListener("click",()=>{requestLocation();startLocationWatch();document.getElementById("location").scrollIntoView({behavior:"smooth"})});
document.getElementById("refreshLocationBtn").addEventListener("click",requestLocation);
document.getElementById("menuBtn").addEventListener("click",()=>document.getElementById("contacts").scrollIntoView({behavior:"smooth"}));
document.querySelectorAll(".bottom-nav a").forEach(a=>a.addEventListener("click",()=>{document.querySelectorAll(".bottom-nav a").forEach(x=>x.classList.remove("active"));a.classList.add("active")}));
initMap();renderContacts();renderHistory();
// Try a fresh GPS fix only after the user has previously granted permission; browser may still prompt.
if(navigator.permissions&&navigator.permissions.query){navigator.permissions.query({name:"geolocation"}).then(p=>{if(p.state==="granted")startLocationWatch()}).catch(()=>{});}

/* ==================================
   HERGUARD - NEARBY POLICE FINDER
================================== */

let policeMap = null;
let policeMarkers = null;
let policeSearchRunning = false;
let lastPoliceSearch = 0;

function initPoliceMap() {
    if (!window.L) return;

    policeMap = L.map("policeMap").setView(
        [20.5937, 78.9629], 5
    );

    L.tileLayer(
        "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
        {
            maxZoom: 19,
            attribution: "&copy; OpenStreetMap contributors"
        }
    ).addTo(policeMap);

    policeMarkers = L.layerGroup().addTo(policeMap);
}

function distanceBetween(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const rad = x => x * Math.PI / 180;

    const dLat = rad(lat2 - lat1);
    const dLon = rad(lon2 - lon1);

    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(rad(lat1)) *
        Math.cos(rad(lat2)) *
        Math.sin(dLon / 2) ** 2;

    return 2 * R * Math.asin(Math.sqrt(a));
}

function safeText(value) {
    return String(value || "").replace(
        /[&<>"']/g,
        c => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        }[c])
    );
}

async function findNearbyPolice() {
    if (!currentPosition) {
        toast("Please enable GPS location first.");
        requestLocation();
        return;
    }

    if (policeSearchRunning) return;

    policeSearchRunning = true;

    const status = document.getElementById("policeStatus");
    const results = document.getElementById("policeResults");

    status.textContent = "Searching for nearby police stations...";
    results.innerHTML =
        '<div class="empty-state">Searching real map data...</div>';

    const { latitude, longitude } = currentPosition;

    const query = `
        [out:json][timeout:25];
        (
          node["amenity"="police"](around:5000,${latitude},${longitude});
          way["amenity"="police"](around:5000,${latitude},${longitude});
          relation["amenity"="police"](around:5000,${latitude},${longitude});
        );
        out center tags;
    `;

    try {
      async function findNearbyPolice() {
    if (!currentPosition) {
        toast("Please enable GPS location first.");
        requestLocation();
        return;
    }

    if (policeSearchRunning) return;

    policeSearchRunning = true;

    const status = document.getElementById("policeStatus");
    const results = document.getElementById("policeResults");

    status.textContent = "Searching nearby police stations...";
    results.innerHTML = "Please wait...";

    const { latitude, longitude } = currentPosition;

    const query = `
        [out:json][timeout:20];
        (
          node["amenity"="police"](around:5000,${latitude},${longitude});
          way["amenity"="police"](around:5000,${latitude},${longitude});
          relation["amenity"="police"](around:5000,${latitude},${longitude});
        );
        out center tags;
    `;

    const servers = [
        "https://overpass-api.de/api/interpreter",
        "https://overpass.kumi.systems/api/interpreter"
    ];

    try {
        let data = null;
        let lastError = null;

        for (const server of servers) {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 25000);

            try {
                const response = await fetch(server, {
                    method: "POST",
                    headers: {
                        "Content-Type":
                            "application/x-www-form-urlencoded"
                    },
                    body: "data=" + encodeURIComponent(query),
                    signal: controller.signal
                });

                if (!response.ok) {
                    throw new Error("Server returned " + response.status);
                }

                data = await response.json();

                if (data.remark) {
                    throw new Error(data.remark);
                }

                break;

            } catch (error) {
                lastError = error;
                data = null;
            } finally {
                clearTimeout(timer);
            }
        }

        if (!data) {
            throw lastError || new Error("All map servers unavailable");
        }

        const stations = data.elements.map(item => {
            const lat = item.lat ?? item.center?.lat;
            const lon = item.lon ?? item.center?.lon;

            if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
                return null;
            }

            return {
                name: item.tags?.name || "Unnamed Police Station",
                phone: item.tags?.phone ||
                       item.tags?.["contact:phone"] || "",
                lat,
                lon,
                distance: distanceBetween(
                    latitude, longitude, lat, lon
                )
            };
        }).filter(Boolean);

        stations.sort((a, b) => a.distance - b.distance);

        policeMarkers.clearLayers();

        L.marker([latitude, longitude])
            .bindPopup("Your current location")
            .addTo(policeMarkers);

        stations.forEach(station => {
            L.marker([station.lat, station.lon])
                .bindPopup(safeText(station.name))
                .addTo(policeMarkers);
        });

        policeMap.setView([latitude, longitude], 13);

        if (!stations.length) {
            status.textContent = "No mapped police stations found within 5 km.";
            results.innerHTML = "Try searching again later.";
            return;
        }

        status.textContent =
            stations.length + " nearby police station(s) found.";

        results.innerHTML = stations.map(station => {
            const maps =
                `https://www.google.com/maps/dir/?api=1&destination=${station.lat},${station.lon}`;

            const phone = station.phone
                ? `<a class="police-call" href="tel:${encodeURIComponent(station.phone)}">Call Station</a>`
                : `<span class="police-no-phone">Phone unavailable</span>`;

            return `
                <div class="police-card">
                    <h3>🚔 ${safeText(station.name)}</h3>
                    <p>${station.distance.toFixed(2)} km away</p>
                    ${phone}
                    <a class="police-directions"
                       href="${maps}"
                       target="_blank"
                       rel="noopener">Get Directions ↗</a>
                </div>
            `;
        }).join("");

    } catch (error) {
        console.error("Police finder error:", error);
        status.textContent = "Police station search is temporarily unavailable.";
        results.innerHTML =
            "Please wait a little and try again. Your GPS map is still available.";

    } finally {
        policeSearchRunning = false;
    }
      }
        
        const data = await response.json();

        const stations = data.elements.map(item => {
            const lat = item.lat ?? item.center?.lat;
            const lon = item.lon ?? item.center?.lon;

            if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
                return null;
            }

            return {
                name: item.tags?.name || "Unnamed Police Station",
                phone: item.tags?.phone ||
                       item.tags?.["contact:phone"] || "",
                lat,
                lon,
                distance: distanceBetween(
                    latitude, longitude, lat, lon
                )
            };
        }).filter(Boolean);

        stations.sort((a, b) => a.distance - b.distance);

        policeMarkers.clearLayers();

        const userMarker = L.marker(
            [latitude, longitude]
        ).bindPopup("Your current location");

        userMarker.addTo(policeMarkers);

        stations.forEach(station => {
            L.marker([station.lat, station.lon])
                .bindPopup(
                    `<b>${safeText(station.name)}</b>
                    <br>${station.distance.toFixed(2)} km away`
                )
                .addTo(policeMarkers);
        });

        policeMap.setView([latitude, longitude], 13);

        if (!stations.length) {
            status.textContent =
                "No mapped police stations found within 5 km.";

            results.innerHTML =
                '<div class="empty-state">No results found. Try refreshing or expanding your search later.</div>';

            return;
        }

        status.textContent =
            `${stations.length} mapped police station(s) found within 5 km.`;

        results.innerHTML = stations.map(station => {
            const maps =
                `https://www.google.com/maps/dir/?api=1&destination=${station.lat},${station.lon}`;

            const phoneButton = station.phone
                ? `<a class="police-call" href="tel:${encodeURIComponent(station.phone)}">Call Station</a>`
                : `<span class="police-no-phone">Phone unavailable</span>`;

            return `
                <div class="police-card">
                    <div>
                        <h3>🚔 ${safeText(station.name)}</h3>
                        <p>${station.distance.toFixed(2)} km away</p>
                        ${phoneButton}
                        <a class="police-directions"
                           href="${maps}"
                           target="_blank"
                           rel="noopener">
                           Get Directions ↗
                        </a>
                    </div>
                </div>
            `;
        }).join("");

        lastPoliceSearch = Date.now();

    } catch (error) {
        status.textContent =
            "Unable to retrieve police station data.";

        results.innerHTML =
            '<div class="empty-state">Please check your internet connection and try again.</div>';

        console.error("Police finder:", error);

    } finally {
        policeSearchRunning = false;
    }
}

document.getElementById("findPoliceBtn")
    .addEventListener("click", findNearbyPolice);

initPoliceMap();
