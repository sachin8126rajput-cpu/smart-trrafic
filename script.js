/* =====================================================
   SMART TRAFFIC MANAGEMENT SYSTEM - DASHBOARD LOGIC
   NOTE: Data is simulated. Replace simulateTick() with a
   real API / sensor feed (fetch/WebSocket) for production.
   ===================================================== */

document.addEventListener("DOMContentLoaded", function () {

    /* ---------- CONFIG ---------- */
    const CENTER = [27.4924, 77.6737];
    const CAPACITY = 220;                 // max vehicles per junction
    let settings = { refresh: 3000, green: 25, sound: false };
    const YELLOW = 4;

    const junctions = [
        { id: 1, name: "Holi Gate Chauraha",     lat: 27.4952, lng: 77.6790 },
        { id: 2, name: "Bhuteshwar Crossing",    lat: 27.4880, lng: 77.6690 },
        { id: 3, name: "Highway Chauraha",       lat: 27.5010, lng: 77.6650 },
        { id: 4, name: "Krishna Nagar Junction", lat: 27.4840, lng: 77.6800 },
        { id: 5, name: "Railway Station Road",   lat: 27.4730, lng: 77.6745 },
        { id: 6, name: "Govardhan Chauraha",     lat: 27.4960, lng: 77.6560 }
    ];
    const EMERGENCY_ROUTE = [3, 2, 1];    // junction ids on the green corridor

    const cameras = [
        { name: "CAM-01 Holi Gate",  img: "https://images.unsplash.com/photo-1494412651409-8963ce7935a7?w=1200&q=70" },
        { name: "CAM-02 Highway",    img: "https://images.unsplash.com/photo-1502877338535-766e1452684a?w=1200&q=70" },
        { name: "CAM-03 City Road",  img: "https://images.unsplash.com/photo-1449824913935-59a10b8d2000?w=1200&q=70" }
    ];

    /* ---------- STATE ---------- */
    junctions.forEach(function (j, i) {
        j.vehicles = rand(40, 190);
        j.state = ["green", "red", "red", "green", "red", "green"][i];
        j.timer = rand(5, settings.green);
        j.emergency = false;
    });

    let alerts = [];
    let alertSeq = 0;
    let emergencyUntil = 0;
    let totalHistory = [];
    let timeLabels = [];
    let prevTotal = 0;
    let tickHandle = null;

    /* ---------- HELPERS ---------- */
    function rand(a, b) { return Math.floor(Math.random() * (b - a + 1)) + a; }
    function $(id) { return document.getElementById(id); }
    function pad(n) { return String(n).padStart(2, "0"); }
    function timeNow() {
        var d = new Date();
        return pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
    }
    function level(j) {
        var d = j.vehicles / CAPACITY;
        if (d < 0.4) return "low";
        if (d < 0.7) return "mod";
        return "high";
    }
    var LEVEL_TEXT = { low: "Low", mod: "Moderate", high: "Heavy" };
    var LEVEL_COLOR = { low: "#22c55e", mod: "#f59e0b", high: "#ef4444" };

    function toast(msg) {
        var t = document.createElement("div");
        t.className = "toast";
        t.textContent = msg;
        document.body.appendChild(t);
        setTimeout(function () { t.remove(); }, 2800);
    }

    function beep() {
        if (!settings.sound) return;
        try {
            var ctx = new (window.AudioContext || window.webkitAudioContext)();
            var o = ctx.createOscillator();
            o.frequency.value = 880;
            o.connect(ctx.destination);
            o.start();
            setTimeout(function () { o.stop(); ctx.close(); }, 180);
        } catch (e) { /* audio not available */ }
    }

    /* ---------- MAP ---------- */
    var map = L.map("map").setView(CENTER, 14);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: "© OpenStreetMap contributors"
    }).addTo(map);

    junctions.forEach(function (j) {
        j.circle = L.circle([j.lat, j.lng], { radius: 220, weight: 1, fillOpacity: 0.25 }).addTo(map);
        j.marker = L.marker([j.lat, j.lng], {
            icon: L.divIcon({ className: "", html: "<div class='j-marker'>" + j.id + "</div>", iconSize: [30, 30] })
        }).addTo(map);
    });
    // Emergency route line
    var routeLine = L.polyline(
        EMERGENCY_ROUTE.map(function (id) { var j = junctions.find(function (x) { return x.id === id; }); return [j.lat, j.lng]; }),
        { color: "#ef4444", weight: 5, dashArray: "10 8", opacity: 0 }
    ).addTo(map);

    function refreshMap() {
        junctions.forEach(function (j) {
            var lv = level(j);
            var color = j.emergency ? "#ef4444" : LEVEL_COLOR[lv];
            j.circle.setStyle({ color: color, fillColor: color });
            var el = j.marker.getElement();
            if (el) {
                var m = el.querySelector(".j-marker");
                m.style.background = color;
                m.classList.toggle("emg", j.emergency);
            }
            j.marker.bindPopup(
                "<b>" + j.name + "</b><br>Vehicles: " + j.vehicles +
                "<br>Congestion: " + LEVEL_TEXT[lv] +
                "<br>Signal: " + j.state.toUpperCase() + " (" + j.timer + "s)"
            );
        });
    }

    /* ---------- CHARTS ---------- */
    Chart.defaults.color = "#8da2c8";
    Chart.defaults.borderColor = "rgba(141,162,200,.15)";

    var lineChart = new Chart($("lineChart"), {
        type: "line",
        data: { labels: timeLabels, datasets: [{
            label: "Total vehicles", data: totalHistory,
            borderColor: "#38bdf8", backgroundColor: "rgba(56,189,248,.15)",
            fill: true, tension: .35, pointRadius: 2
        }] },
        options: { responsive: true, maintainAspectRatio: false, animation: false,
            plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } }
    });

    var barChart = new Chart($("barChart"), {
        type: "bar",
        data: { labels: ["Cars", "Bikes", "Autos", "Buses", "Trucks"], datasets: [{
            label: "Vehicles", data: [0, 0, 0, 0, 0],
            backgroundColor: ["#3b82f6", "#22c55e", "#f59e0b", "#a855f7", "#ef4444"], borderRadius: 6
        }] },
        options: { responsive: true, maintainAspectRatio: false,
            plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } }
    });

    var doughnutChart = new Chart($("doughnutChart"), {
        type: "doughnut",
        data: { labels: ["Low", "Moderate", "Heavy"], datasets: [{
            data: [0, 0, 0], backgroundColor: ["#22c55e", "#f59e0b", "#ef4444"], borderWidth: 0
        }] },
        options: { responsive: true, maintainAspectRatio: false, cutout: "65%",
            plugins: { legend: { position: "bottom" } } }
    });

    /* ---------- ALERTS ---------- */
    var ALERT_POOL = [
        { t: "Accident reported near {j}", s: "critical" },
        { t: "Heavy congestion at {j}", s: "warn" },
        { t: "Signal malfunction at {j}", s: "critical" },
        { t: "Road work in progress near {j}", s: "info" },
        { t: "Illegal parking blocking lane at {j}", s: "warn" },
        { t: "Water logging reported near {j}", s: "warn" }
    ];

    function addAlert(text, severity) {
        alerts.unshift({ id: ++alertSeq, text: text, severity: severity, time: timeNow(), resolved: false });
        if (alerts.length > 12) alerts.pop();
        if (severity === "critical") beep();
        renderAlerts();
    }

    function renderAlerts() {
        var ul = $("alertList");
        ul.innerHTML = "";
        if (!alerts.length) {
            ul.innerHTML = "<li class='alert-empty' style='border:none;background:none'>No alerts 🎉</li>";
        }
        alerts.forEach(function (a) {
            var li = document.createElement("li");
            li.className = a.resolved ? "resolved" : a.severity;
            li.innerHTML = "<div class='a-body'>" + a.text + "<span class='a-time'>" + a.time + "</span></div>";
            if (!a.resolved) {
                var b = document.createElement("button");
                b.textContent = "Resolve";
                b.onclick = function () { a.resolved = true; renderAlerts(); };
                li.appendChild(b);
            }
            ul.appendChild(li);
        });
        $("alertCount").textContent = pad(alerts.filter(function (a) { return !a.resolved; }).length);
    }

    $("btnClearAlerts").onclick = function () {
        alerts = alerts.filter(function (a) { return !a.resolved; });
        renderAlerts();
    };

    /* ---------- SIGNAL LOGIC ---------- */
    function greenFor(j) {
        // Adaptive: busier junction gets longer green
        if (!$("adaptiveToggle").checked) return settings.green;
        var extra = Math.round((j.vehicles / CAPACITY) * 20);
        return Math.min(90, settings.green + extra);
    }

    function signalSecond() {
        var emgActive = Date.now() < emergencyUntil;
        if (!emgActive && emergencyUntil) endEmergency();

        junctions.forEach(function (j) {
            if (j.emergency) { j.state = "green"; j.timer = Math.max(0, Math.ceil((emergencyUntil - Date.now()) / 1000)); return; }
            j.timer--;
            if (j.timer <= 0) {
                if (j.state === "green")       { j.state = "yellow"; j.timer = YELLOW; }
                else if (j.state === "yellow") { j.state = "red";    j.timer = settings.green + 5; }
                else                           { j.state = "green";  j.timer = greenFor(j); }
            }
        });
        renderSignals();
    }

    function signalHTML(state) {
        return "<div class='traffic-signal'>" +
            "<span class='light r " + (state === "red" ? "active" : "") + "'></span>" +
            "<span class='light y " + (state === "yellow" ? "active" : "") + "'></span>" +
            "<span class='light g " + (state === "green" ? "active" : "") + "'></span></div>";
    }

    function renderSignals() {
        var tb = $("signalTable");
        tb.innerHTML = junctions.map(function (j) {
            var lv = level(j), pct = Math.min(100, Math.round(j.vehicles / CAPACITY * 100));
            var badge = j.emergency
                ? "<span class='badge emg'>EMERGENCY</span>"
                : "<span class='badge " + lv + "'>" + LEVEL_TEXT[lv] + "</span>";
            return "<tr>" +
                "<td><b>" + j.id + ".</b> " + j.name + "</td>" +
                "<td>" + signalHTML(j.state) + "</td>" +
                "<td>" + j.timer + " s</td>" +
                "<td>" + j.vehicles + "</td>" +
                "<td><div class='bar-bg'><div class='bar-fill' style='width:" + pct + "%;background:" + LEVEL_COLOR[lv] + "'></div></div> " + pct + "%</td>" +
                "<td>" + badge + "</td></tr>";
        }).join("");
    }

    /* ---------- EMERGENCY ---------- */
    window.activateEmergency = function () {
        emergencyUntil = Date.now() + 30000;
        junctions.forEach(function (j) { j.emergency = EMERGENCY_ROUTE.indexOf(j.id) !== -1; });
        routeLine.setStyle({ opacity: 0.9 });
        $("emergencyBanner").hidden = false;
        $("emergencyText").textContent = "Emergency corridor active: Junctions " + EMERGENCY_ROUTE.join(" → ") + " are GREEN for 30 s";
        $("systemStatus").classList.add("emergency");
        $("systemStatus").innerHTML = "<span class='dot'></span> Emergency Mode";
        addAlert("Emergency corridor activated (Junctions " + EMERGENCY_ROUTE.join(" → ") + ")", "critical");
        renderSignals(); refreshMap();
    };

    function endEmergency() {
        emergencyUntil = 0;
        junctions.forEach(function (j) { if (j.emergency) { j.emergency = false; j.state = "yellow"; j.timer = YELLOW; } });
        routeLine.setStyle({ opacity: 0 });
        $("emergencyBanner").hidden = true;
        $("systemStatus").classList.remove("emergency");
        $("systemStatus").innerHTML = "<span class='dot'></span> System Active";
        toast("Emergency corridor ended. Normal operation resumed.");
        refreshMap();
    }
    $("btnEndEmergency").onclick = endEmergency;

    /* ---------- DATA SIMULATION ---------- */
    function hourFactor() {
        // Rush hour bias: 8-11 and 17-20
        var h = new Date().getHours();
        if ((h >= 8 && h <= 11) || (h >= 17 && h <= 20)) return 1.25;
        if (h >= 23 || h <= 5) return 0.4;
        return 1;
    }

    function simulateTick() {
        var f = hourFactor();
        junctions.forEach(function (j) {
            var delta = rand(-18, 20);
            if (j.state === "red") delta += 6;       // queue builds on red
            if (j.state === "green") delta -= 8;     // queue clears on green
            if (j.emergency) delta -= 10;
            j.vehicles = Math.max(10, Math.min(CAPACITY, Math.round(j.vehicles + delta * f)));
        });

        var total = junctions.reduce(function (s, j) { return s + j.vehicles; }, 0);
        var avgDensity = total / (CAPACITY * junctions.length);
        var speed = Math.max(8, Math.round(55 - avgDensity * 42 + rand(-2, 2)));

        // KPIs
        $("vehicleCount").textContent = total;
        var diff = total - prevTotal;
        $("vehicleTrend").textContent = prevTotal ? ((diff >= 0 ? "▲ " : "▼ ") + Math.abs(diff) + " since last update") : "Collecting data...";
        prevTotal = total;
        $("avgSpeed").textContent = speed;
        $("camVehicles").textContent = rand(8, 40);

        var status, cls;
        if (avgDensity < 0.4) { status = "Light Traffic"; cls = "green"; }
        else if (avgDensity < 0.65) { status = "Moderate Traffic"; cls = "orange"; }
        else { status = "Heavy Traffic"; cls = "red"; }
        $("trafficStatus").textContent = status;
        $("statusCard").className = "card " + cls;
        $("congestionIndex").textContent = "Congestion index: " + Math.round(avgDensity * 100) + "/100";

        // Gauge
        var pct = Math.round(avgDensity * 100);
        var g = $("gauge");
        g.style.setProperty("--pct", pct);
        g.style.setProperty("--col", pct < 40 ? "#22c55e" : pct < 65 ? "#f59e0b" : "#ef4444");
        $("densityPct").textContent = pct + "%";
        $("gaugeNote").textContent = pct < 40 ? "Roads are flowing freely" : pct < 65 ? "Traffic building up" : "Roads near capacity";

        // Charts
        timeLabels.push(timeNow()); totalHistory.push(total);
        if (timeLabels.length > 15) { timeLabels.shift(); totalHistory.shift(); }
        lineChart.update();

        var share = [0.42, 0.28, 0.14, 0.08, 0.08];
        barChart.data.datasets[0].data = share.map(function (s) { return Math.round(total * s); });
        barChart.update();

        var counts = { low: 0, mod: 0, high: 0 };
        junctions.forEach(function (j) { counts[level(j)]++; });
        doughnutChart.data.datasets[0].data = [counts.low, counts.mod, counts.high];
        doughnutChart.update();

        // Random alerts based on situation
        junctions.forEach(function (j) {
            if (level(j) === "high" && Math.random() < 0.15 && !alerts.some(function (a) { return !a.resolved && a.text.indexOf(j.name) !== -1; })) {
                addAlert("Heavy congestion at " + j.name, "warn");
            }
        });
        if (Math.random() < 0.08) {
            var p = ALERT_POOL[rand(0, ALERT_POOL.length - 1)];
            addAlert(p.t.replace("{j}", junctions[rand(0, junctions.length - 1)].name), p.s);
        }

        renderSignals();
        refreshMap();
    }

    function startLoop() {
        if (tickHandle) clearInterval(tickHandle);
        tickHandle = setInterval(simulateTick, settings.refresh);
    }

    /* ---------- CAMERA ---------- */
    var sel = $("cameraSelect");
    cameras.forEach(function (c, i) {
        var o = document.createElement("option");
        o.value = i; o.textContent = c.name;
        sel.appendChild(o);
    });
    sel.onchange = function () {
        var c = cameras[sel.value];
        $("liveFeed").src = c.img;
        $("camName").textContent = c.name.split(" ")[0];
    };
    $("liveFeed").onerror = function () { this.style.background = "#222"; this.alt = "Camera feed unavailable"; };

    /* ---------- CLOCK ---------- */
    function updateClock() {
        var d = new Date();
        $("clock").textContent = d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) + "  " + timeNow();
        $("timestamp").textContent = d.toLocaleString("en-IN");
    }
    setInterval(updateClock, 1000);
    updateClock();

    /* ---------- REPORT (CSV) ---------- */
    $("btnReports").onclick = function () {
        var rows = [["Junction", "Latitude", "Longitude", "Vehicles", "Density %", "Congestion", "Signal", "Time left (s)"]];
        junctions.forEach(function (j) {
            rows.push([j.name, j.lat, j.lng, j.vehicles, Math.round(j.vehicles / CAPACITY * 100), LEVEL_TEXT[level(j)], j.state, j.timer]);
        });
        rows.push([]);
        rows.push(["Alerts"]);
        rows.push(["Time", "Severity", "Message", "Resolved"]);
        alerts.forEach(function (a) { rows.push([a.time, a.severity, a.text, a.resolved ? "Yes" : "No"]); });

        var csv = rows.map(function (r) {
            return r.map(function (c) { return '"' + String(c).replace(/"/g, '""') + '"'; }).join(",");
        }).join("\n");
        var blob = new Blob([csv], { type: "text/csv" });
        var a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "traffic-report-" + new Date().toISOString().slice(0, 10) + ".csv";
        a.click();
        URL.revokeObjectURL(a.href);
        toast("Report downloaded");
    };

    /* ---------- SETTINGS ---------- */
    var modal = $("settingsModal");
    $("btnSettings").onclick = function () { modal.hidden = false; };
    $("btnCloseSettings").onclick = function () { modal.hidden = true; };
    modal.addEventListener("click", function (e) { if (e.target === modal) modal.hidden = true; });
    $("btnSaveSettings").onclick = function () {
        settings.refresh = parseInt($("refreshSelect").value, 10);
        settings.green = Math.max(10, Math.min(90, parseInt($("greenTime").value, 10) || 25));
        settings.sound = $("soundToggle").checked;
        startLoop();
        modal.hidden = true;
        toast("Settings saved");
    };

    /* ---------- INIT ---------- */
    renderAlerts();
    addAlert("System started. All sensors online.", "info");
    simulateTick();
    startLoop();
    setInterval(signalSecond, 1000);
});