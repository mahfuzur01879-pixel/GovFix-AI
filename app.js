"use strict";

/* =========================================
   GovFix AI - Data & Configuration
========================================= */


const firebaseConfig = {apiKey:"AIzaSyC53AKGT-cELB1iiLqe7Fh0zVsGJ7gFtG0",authDomain:"govfix-ai.firebaseapp.com",projectId:"govfix-ai",storageBucket:"govfix-ai.firebasestorage.app",messagingSenderId:"845996077870",appId:"1:845996077870:web:a9e50e067a1c08dd0a40bf"};
// Explicit local-only emulator mode; never switches the hosted website to test services.
const localEmulator = ["localhost", "127.0.0.1"].includes(location.hostname)
    && new URLSearchParams(location.search).get("emulator") === "1";
// Production rollout switch: keep false until billing and real SMS tests are approved.
const PRODUCTION_PHONE_ENABLED = false;
const phoneAuthEnabled = localEmulator || PRODUCTION_PHONE_ENABLED;
let authReady = false;
let authBusy = false;
firebase.initializeApp(localEmulator ? {
    apiKey: "demo-local-key", authDomain: "demo-govfix-ai.firebaseapp.com", projectId: "demo-govfix-ai"
} : firebaseConfig);
const auth = firebase.auth(), db = firebase.firestore();
if (localEmulator) {
    auth.useEmulator("http://127.0.0.1:9099");
    db.useEmulator("127.0.0.1", 8080);
}
const ADMIN_UID = "hnfSEzgScYPJMCb6eNNkE71Yr6s1";
let adminSessionAllowed = false;
const isAdmin = () => auth.currentUser?.uid === ADMIN_UID && adminSessionAllowed;
const allowedRoles = () => auth.currentUser ? roles.filter(r => isAdmin() || ['citizen','public'].includes(r[0])) : [];
let publicReports = [], privateReports = [], unsub = [], authEpoch = 0;
let phoneFlow = null;
const phoneDeadlines = new Map();
const PHONE_COOLDOWN = 60000;
function normalizeBDPhone(value) {
    const latin = String(value ?? "").replace(/[০-৯]/g, c => String("০১২৩৪৫৬৭৮৯".indexOf(c)));
    const compact = latin.trim().replace(/[\s()-]/g, "");
    const number = /^01[0-9]{9}$/.test(compact) ? "+88" + compact
        : /^8801[0-9]{9}$/.test(compact) ? "+" + compact : compact;
    return /^\+8801[0-9]{9}$/.test(number) ? number : null;
}
function canSubmitReport(user) {
    return !!user && (user.emailVerified === true || (!user.email && !!normalizeBDPhone(user.phoneNumber)));
}
function normalize(doc) { const d=doc.data(); return {...d,id:doc.id,createdAt:d.createdAt?.toDate?.().toISOString() || '',date:d.createdAt?.toDate?.().toISOString().slice(0,10) || '',priority:d.priority || cats[d.category]?.priority || 'Low',assigned:d.assigned || '',location:d.location || '',description:d.description || ''}; }
function refreshReports(){ reports = role === 'public' ? publicReports : role === 'citizen' ? privateReports.filter(r=>r.ownerUid===auth.currentUser?.uid) : isAdmin() ? privateReports : []; }
function listen(){ const epoch=++authEpoch; unsub.forEach(f=>f()); unsub=[]; privateReports=[]; publicReports=[]; logs=[]; role=isAdmin() ? 'admin' : 'citizen'; view='home'; filter='All'; search=''; selected=undefined; closeModal(); refreshReports(); render();
 const watch=(q,fn)=>unsub.push(q.onSnapshot(s=>{if(epoch!==authEpoch)return;fn(s);refreshReports();render();},e=>toast('Database: '+e.message)));
 if (!auth.currentUser) return;
 watch(db.collection('publicReports'),s=>publicReports=s.docs.filter(d=>/^[A-Za-z0-9_-]+$/.test(d.id)).map(normalize));
 if(auth.currentUser){const q=db.collection('privateReports');watch(isAdmin()?q:q.where('ownerUid','==',auth.currentUser.uid),s=>privateReports=s.docs.filter(d=>/^[A-Za-z0-9_-]+$/.test(d.id)).map(normalize));}
 if(isAdmin())watch(db.collection('logs').orderBy('createdAt','desc').limit(50),s=>logs=s.docs.map(d=>d.data()));
}
function publicData(r){return {category:r.category,status:r.status,createdAt:r.createdAt,priority:r.priority || cats[r.category].priority};}

async function saveAdmin(r) {

    if (!isAdmin()) {
        throw Error("Admin only");
    }

    const ref = db.collection("privateReports").doc(r.id);

    const { id, date, createdAt, ...data } = r;

    const resolvedAt = r.status === "Resolved"
        ? (r.resolvedAt || new Date().toISOString())
        : "";

    const batch = db.batch();

    batch.update(ref, {
        ...data,
        resolvedAt: resolvedAt
    });

    batch.update(
        db.collection("publicReports").doc(id),
        {
            status: r.status,
            priority: r.priority
        }
    );

    await batch.commit();

}

async function deleteReport(id){if(!isAdmin()||!confirm('Delete report?'))return;try{const b=db.batch();b.delete(db.collection('privateReports').doc(id));b.delete(db.collection('publicReports').doc(id));await b.commit();closeModal();toast('Deleted');}catch(e){toast(e.message);}}

const $ = id => document.getElementById(id);

const roles = [
    ["citizen", "⌂", "Citizen Portal"],
    ["officer", "▦", "Government Officer"],
    ["field", "⚒", "Field Officer"],
    ["admin", "◈", "Central Admin"],
    ["public", "◎", "Public Transparency"]
];

const cats = [
    {
        name: "রাস্তা ভাঙা",
        en: "Road damage",
        icon: "🛣️",
        dept: "Roads",
        priority: "High"
    },
    {
        name: "বর্জ্য সমস্যা",
        en: "Waste",
        icon: "🗑️",
        dept: "Waste",
        priority: "Medium"
    },
    {
        name: "জলাবদ্ধতা",
        en: "Waterlogging",
        icon: "💧",
        dept: "Drainage",
        priority: "High"
    },
    {
        name: "স্ট্রিট লাইট",
        en: "Street light",
        icon: "💡",
        dept: "Lighting",
        priority: "Low"
    }
];

const statuses = [
    "Pending",
    "Assigned",
    "In progress",
    "Awaiting verification",
    "Resolved"
];

const bnStatus = {
    "Pending": "অপেক্ষমাণ",
    "Assigned": "বরাদ্দ হয়েছে",
    "In progress": "কাজ চলছে",
    "Awaiting verification": "যাচাই চলছে",
    "Resolved": "সমাধান হয়েছে"
};

const defaults = [
    {
        id: "GF-2027-0012",
        category: 0,
        description: "সড়কের মাঝখানে বড় গর্ত।",
        location: "ধানমন্ডি, ওয়ার্ড ১৫",
        priority: "High",
        status: "In progress",
        date: "2027-01-03",
        owner: "Demo Citizen",
        assigned: "Team A",
        feedback: ""
    },
    {
        id: "GF-2027-0013",
        category: 1,
        description: "রাস্তার পাশে বর্জ্য জমে আছে।",
        location: "মিরপুর, ওয়ার্ড ০৫",
        priority: "Medium",
        status: "Assigned",
        date: "2027-01-04",
        owner: "Demo Citizen",
        assigned: "Team B",
        feedback: ""
    },
    {
        id: "GF-2027-0014",
        category: 3,
        description: "বাতি জ্বলছে না।",
        location: "উত্তরা, ওয়ার্ড ০১",
        priority: "Low",
        status: "Resolved",
        date: "2027-01-04",
        owner: "Demo Citizen",
        assigned: "Team C",
        feedback: ""
    },
    {
        id: "GF-2027-0015",
        category: 2,
        description: "বৃষ্টির পর পানি জমে আছে।",
        location: "মোহাম্মদপুর, ওয়ার্ড ৩১",
        priority: "High",
        status: "Pending",
        date: "2027-01-05",
        owner: "Demo Citizen",
        assigned: "",
        feedback: ""
    }
];

/* =========================================
   Local Storage
========================================= */

function load(key, defaultValue) {
    try {
        return JSON.parse(
            localStorage.getItem("govfix." + key)
        ) ?? defaultValue;
    } catch {
        return defaultValue;
    }
}

let reports = [];
let logs = [];

let pref = load("preferences", {
    dark: false,
    reduced: false,
    name: "Demo Citizen"
});

let role = "citizen";
let view = "home";
let selected = reports[0]?.id;
let filter = "All";
let search = "";
let toastTimer;
let photo = "";
let voiceSession = null;

function safe(value) {
    return String(value ?? "").replace(
        /[&<>"']/g,
        char => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        }[char])
    );
}

function persist(){try{localStorage.setItem('govfix.preferences',JSON.stringify(pref));return true;}catch{return false;}}
function audit(message){if(isAdmin())db.collection('logs').add({message,time:new Date().toLocaleString(),createdAt:firebase.firestore.FieldValue.serverTimestamp()}).catch(e=>toast(e.message));}

/* =========================================
   Toast & Modal
========================================= */

function toast(message) {

    $("toast").textContent = message;
    $("toast").classList.add("show");

    clearTimeout(toastTimer);

    toastTimer = setTimeout(() => {
        $("toast").classList.remove("show");
    }, 3200);
}

function modal(title, body) {
    disposePhoneFlow();

    $("modalTitle").textContent = title;
    $("modalbody").innerHTML = body;
    $("modalback").classList.add("show");

    setTimeout(() => {
        $("modalbody")
            .querySelector("input,button,select,textarea")
            ?.focus();
    }, 50);
}

function closeModal() {
    if (phoneFlow?.confirming && !auth.currentUser) return;
    disposePhoneFlow();

    $("modalback").classList.remove("show");
    $("modalbody").innerHTML = "";
}

$("modalback").addEventListener("click", event => {

    if (event.target === $("modalback")) {
        closeModal();
    }

});

document.addEventListener("keydown", event => {

    if (event.key === "Escape") {
        closeModal();
    }

});

/* =========================================
   Theme & Navigation
========================================= */

function applyTheme() {

    document.body.classList.toggle(
        "dark", pref.dark
    );

    document.body.classList.toggle(
        "reduced", pref.reduced
    );

    $("theme").textContent = pref.dark ? "☀" : "☾";
}

$("theme").onclick = () => {

    pref.dark = !pref.dark;
    applyTheme();
    persist();

};

function switchRole(newRole) {

    if(!allowedRoles().some(r=>r[0]===newRole)){profile();return;}
    role = newRole;
    refreshReports();
    view = "home";
    filter = "All";
    search = "";

    render();
}

function setView(newView) {

    view = newView;
    render();

}

function header(title, sub, action = "") {

    return `
        <div class="heading">

            <div>

                <div class="eyebrow">
                    ${safe(roles.find(r => r[0] === role)[2])}
                </div>

                <h1>${title}</h1>
                <p>${sub}</p>

            </div>

            ${action}

        </div>
    `;
}

/* =========================================
   Status Badges & Dashboard Metrics
========================================= */

function badge(value, bn = false) {

    let cls = value.toLowerCase().replaceAll(" ", "-");

    if (
        value === "In progress" ||
        value === "Awaiting verification"
    ) {
        cls = "progress";
    }

    return `
        <span class="badge ${cls}">
            ${safe(bn ? bnStatus[value] || value : value)}
        </span>
    `;
}

function metric(label, value, icon, accent, detail) {

    return `
        <div class="card metric"
             style="--accent:${accent}">

            <div class="mi">${icon}</div>

            <p>${label}</p>

            <strong>${value}</strong>

            <small>${detail}</small>

        </div>
    `;
}

function counts() {

    return {

        total: reports.length,

        pending: reports.filter(
            r => r.status === "Pending"
        ).length,

        resolved: reports.filter(
            r => r.status === "Resolved"
        ).length,

        high: reports.filter(
            r => r.priority === "High" &&
                 r.status !== "Resolved"
        ).length

    };
}

function metrics() {

    const c = counts();

    return `
        <div class="grid metrics">

            ${metric(
                "Total Reports", c.total,
                "▤", "#08796c", "All demo cases"
            )}

            ${metric(
                "Pending", c.pending,
                "◷", "#d97706", "Awaiting assignment"
            )}

            ${metric(
                "Resolved", c.resolved,
                "✓", "#059669", "Verified closures"
            )}

            ${metric(
                "High Priority", c.high,
                "!", "#dc2626", "Open urgent cases"
            )}

        </div>
    `;
}

/* =========================================
   GIS Illustrative Map
========================================= */

function mapCard(title = "GIS incident map") {

    return `
        <div class="card">

            <div class="cardtop">
                <h2>${title}</h2>

                <span class="pill">
                    Illustrative map
                </span>
            </div>

            <div class="mapwrap">

                <canvas
                    id="mapCanvas"
                    aria-label="Illustrative incident map, not a real geographic map">
                </canvas>

                <span class="maptag">
                    Dhaka area · Demo
                </span>

                <div class="maplegend">

                    <span class="legendcolor"
                          style="background:#dc2626"></span>
                    High &nbsp;

                    <span class="legendcolor"
                          style="background:#f59e0b"></span>
                    Open &nbsp;

                    <span class="legendcolor"
                          style="background:#059669"></span>
                    Resolved

                </div>

            </div>

        </div>
    `;
}

function drawMap() {

    const el = $("mapCanvas");

    if (!el) return;

    const w = el.clientWidth;
    const h = el.clientHeight;
    const dpr = devicePixelRatio || 1;

    el.width = w * dpr;
    el.height = h * dpr;

    const c = el.getContext("2d");

    c.scale(dpr, dpr);

    c.fillStyle = "#e7eadf";
    c.fillRect(0, 0, w, h);

    // Illustrative green areas

    c.fillStyle = "#d3e5cb";

    for (let i = 0; i < 13; i++) {

        let x = (i * 103 + 31) % w;
        let y = (i * 61 + 29) % h;

        c.fillRect(
            x, y,
            35 + (i % 3) * 18,
            25 + (i % 2) * 26
        );
    }

    // Illustrative waterway

    c.strokeStyle = "#c4dfe7";
    c.lineWidth = 24;

    c.beginPath();
    c.moveTo(w * 0.9, -20);

    c.bezierCurveTo(
        w * 0.6, h * 0.3,
        w * 0.98, h * 0.55,
        w * 0.77, h + 20
    );

    c.stroke();
    c.lineCap = "round";

    // Illustrative street network

    for (let i = 0; i < 9; i++) {

        const x = i * w / 8;

        c.strokeStyle = "#fff";
        c.lineWidth = i % 3 === 0 ? 9 : 4;

        c.beginPath();
        c.moveTo(x - 55, 0);
        c.lineTo(x + 40, h);
        c.stroke();

    }

    for (let i = 0; i < 7; i++) {

        const y = i * h / 6;

        c.strokeStyle = "#fff";
        c.lineWidth = i % 3 === 0 ? 9 : 4;

        c.beginPath();
        c.moveTo(0, y + 12);
        c.lineTo(w, y - 25);
        c.stroke();

    }

    c.strokeStyle = "#f6d9a0";
    c.lineWidth = 4;

    c.beginPath();
    c.moveTo(0, h * 0.76);

    c.bezierCurveTo(
        w * 0.25, h * 0.38,
        w * 0.6, h * 0.85,
        w, h * 0.24
    );

    c.stroke();

    // Demo area labels

    c.font = "12px sans-serif";
    c.fillStyle = "#6f7f74";

    [
        ["Mirpur", 0.16, 0.26],
        ["Uttara", 0.52, 0.15],
        ["Dhanmondi", 0.26, 0.73],
        ["Mohammadpur", 0.15, 0.51]

    ].forEach(([text, x, y]) => {

        c.fillText(text, w * x, h * y);

    });

    // Illustrative issue markers

    reports.slice(0, 24).forEach((r, i) => {

        const x = w * (
            0.15 + ((i * 17 + 11) % 65) / 100
        );

        const y = h * (
            0.15 + ((i * 23 + 8) % 65) / 100
        );

        const color =
            r.status === "Resolved"
            ? "#059669"
            : r.priority === "High"
            ? "#dc2626"
            : "#f59e0b";

        const gradient = c.createRadialGradient(
            x, y, 3, x, y, 27
        );

        gradient.addColorStop(0, color + "88");
        gradient.addColorStop(1, color + "00");

        c.fillStyle = gradient;
        c.fillRect(x - 27, y - 27, 54, 54);

        c.fillStyle = color;
        c.strokeStyle = "#fff";
        c.lineWidth = 2;

        c.beginPath();
        c.arc(x, y, 6, 0, Math.PI * 2);
        c.fill();
        c.stroke();

    });
}

let resizeTimer;

window.addEventListener("resize", () => {

    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(drawMap, 80);

});

/* =========================================
   Problem Analytics
========================================= */

function chart() {

    const values = cats.map(
        (_, i) => reports.filter(
            r => r.category === i
        ).length
    );

    const max = Math.max(...values, 1);

    return `
        <div class="card">

            <div class="cardtop">
                <h2>Problem Analytics</h2>
                <small>All cases</small>
            </div>

            <div class="bars">

                ${values.map(value => `
                    <div class="barcol">

                        <b>${value}</b>

                        <div class="bar"
                             style="height:${Math.max(
                                2,
                                value / max * 78
                             )}%">
                        </div>

                    </div>
                `).join("")}

            </div>

            <div class="barlabels">

                ${cats.map(cat => `
                    <span>${cat.en}</span>
                `).join("")}

            </div>

        </div>
    `;
}

/* =========================================
   Report List & Tracking
========================================= */

function listRows(rows, bn = false) {

    if (!rows.length) {

        return `
            <div class="empty">
                No reports found.
            </div>
        `;
    }

    return rows.map(r => `

        <div class="reportrow">

            <div class="cat-icon">
                ${cats[r.category].icon}
            </div>

            <div class="info">

                <strong>
                    ${safe(
                        bn
                        ? cats[r.category].name
                        : cats[r.category].en
                    )}
                </strong>

                <small>
                    ${safe(r.id)} · ${safe(r.location)}
                </small>

            </div>

            ${badge(r.status, bn)}

            <button class="linkbtn"
                    onclick="detail('${r.id}')">
                ${bn ? "দেখুন" : "View"}
            </button>

        </div>

    `).join("");
}

function timeline(r, bn = false) {

    let index = statuses.indexOf(r.status);

    if (r.status === "Resolved") {
        index = 4;
    }

    return `
        <div class="timeline">

            ${statuses.map((status, i) => `

                <div class="step
                    ${i <= index ? "done" : ""}">

                    <div class="stepmark">

                        ${i <= index ? "✓" : i + 1}

                    </div>

                    <div>

                        <strong>
                            ${safe(
                                bn
                                ? bnStatus[status]
                                : status
                            )}
                        </strong>

                        ${i === index
                            ? "<br><small>Current status</small>"
                            : ""}

                    </div>

                </div>

            `).join("")}

        </div>
    `;
}

/* =========================================
   1. CITIZEN PORTAL
========================================= */

function citizen() {

    if (view === "map") {

        return header(
            "এলাকার সমস্যা",
            "নমুনা অবস্থান ও রিপোর্ট"
        ) + mapCard("সমস্যার মানচিত্র") + `
            <div class="footnote">
                এটি বাস্তব GPS/GIS মানচিত্র নয়।
            </div>
        `;
    }

    if (view === "reports") {

        return header(
            "আমার রিপোর্ট",
            "রিপোর্টের অবস্থা অনুসরণ করুন",
            `<button class="btn" onclick="newReport()">
                + নতুন রিপোর্ট
            </button>`
        ) + `
            <div class="card">
                ${listRows(reports, true)}
            </div>
        `;
    }

    const r = reports.find(
        r => r.id === selected
    ) || reports[0];

    return `
        <div class="hero">

            <div>

                <div style="
                    font-size:12px;
                    font-weight:700;
                    color:#b4e6d9
                ">
                    নাগরিক সেবা প্ল্যাটফর্ম
                </div>

                <h1>
                    আপনার এলাকার
                    <br>
                    সমস্যা জানান
                </h1>

                <p>
                    ছবি তুলুন অথবা বাংলায় বলুন।
                    <br>
                    আপনার রিপোর্ট থেকে শুরু হোক পরিবর্তন।
                </p>

                <button
                    class="btn"
                    onclick="newReport()">

                    ＋ নতুন রিপোর্ট করুন

                </button>

            </div>

            <div class="heroart" aria-hidden="true">
                📍
            </div>

        </div>

        <div class="cardtop">
            <h2>সমস্যার ধরন</h2>
        </div>

        <div class="grid categories">

            ${cats.map((cat, i) => `

                <button class="card category"
                        onclick="newReport(${i})">

                    <div class="cat-icon">
                        ${cat.icon}
                    </div>

                    <div>
                        <strong>${cat.name}</strong>
                        <small>${cat.en}</small>
                    </div>

                </button>

            `).join("")}

        </div>

        <div class="grid citizenlayout">

            <div class="card">

                <div class="cardtop">

                    <h2>আমার রিপোর্ট</h2>

                    <button class="linkbtn"
                            onclick="setView('reports')">
                        সব দেখুন
                    </button>

                </div>

                ${listRows(reports.slice(0, 4), true)}

            </div>

            <div class="card">

                <div class="cardtop">

                    <h2>রিপোর্টের অগ্রগতি</h2>

                    <small>
                        ${safe(r?.id || "")}
                    </small>

                </div>

                ${r
                    ? `<strong>
                        ${safe(cats[r.category].name)}
                       </strong>
                       ${timeline(r, true)}`
                    : "<p>No reports yet</p>"}

            </div>

        </div>
    `;
}

/* =========================================
   2. GOVERNMENT OFFICER DASHBOARD
========================================= */

function table(rows) {

    return `
        <div class="tablewrap">

            <table>

                <thead>

                    <tr>
                        <th>Report / Problem</th>
                        <th>Location</th>
                        <th>Priority</th>
                        <th>Status</th>
                        <th>Action</th>
                    </tr>

                </thead>

                <tbody>

                    ${rows.map(r => `

                        <tr>

                            <td>
                                <b>
                                    ${safe(
                                        cats[r.category].en
                                    )}
                                </b>

                                <br>

                                <small>
                                    ${safe(r.id)}
                                </small>
                            </td>

                            <td>
                                ${safe(r.location)}
                            </td>

                            <td>
                                ${badge(r.priority)}
                            </td>

                            <td>
                                ${badge(r.status)}
                            </td>

                            <td>

                                <button
                                    class="btn alt small"
                                    onclick="detail('${r.id}')">

                                    Review

                                </button>

                            </td>

                        </tr>

                    `).join("")}

                    ${rows.length ? "" : `
                        <tr>
                            <td colspan="5" class="empty">
                                No matching cases
                            </td>
                        </tr>
                    `}

                </tbody>

            </table>

        </div>
    `;
}

function filteredReports() {

    return reports.filter(r =>

        (filter === "All" || r.status === filter)

        &&

        (
            r.id + " " +
            cats[r.category].en + " " +
            r.location
        ).toLowerCase().includes(
            search.toLowerCase()
        )
    );
}

function officer() {

    const rows = filteredReports();

    return header(
        "Operations Overview",
        "ওয়ার্ডভিত্তিক সমস্যা ব্যবস্থাপনা",
        `<button class="btn alt"
                 onclick="exportCases()">
            ↓ Export CSV
        </button>`
    ) + metrics() + `

        <div class="grid twocol">

            ${mapCard()}
            ${chart()}

        </div>

        <div class="card">

            <div class="cardtop">

                <h2>Case Management</h2>

                <div class="filters">

                    <input
                        class="field search"
                        id="caseSearch"
                        placeholder="Search cases"
                        value="${safe(search)}"
                        oninput="updateSearch(this.value)">

                    <select
                        class="field"
                        style="width:auto"
                        onchange="filter=this.value;render()">

                        ${["All", ...statuses].map(s => `

                            <option
                                ${s === filter
                                ? "selected"
                                : ""}>

                                ${s}

                            </option>

                        `).join("")}

                    </select>

                </div>

            </div>

            <div id="caseTable">
                ${table(rows)}
            </div>

        </div>
    `;
}

function updateSearch(value) {

    search = value;

    $("caseTable").innerHTML =
        table(filteredReports());

}

/* =========================================
   3. FIELD OFFICER APP
========================================= */

function field() {

    const tasks = reports.filter(r =>

        [
            "Assigned",
            "In progress",
            "Awaiting verification"
        ].includes(r.status)

    );

    return header(
        "Field Operations",
        "বরাদ্দকৃত কাজ ও সমাধানের প্রমাণ"
    ) + `

        <div class="grid metrics">

            ${metric(
                "Assigned",
                tasks.filter(
                    r => r.status === "Assigned"
                ).length,
                "▤", "#08796c", "Ready to start"
            )}

            ${metric(
                "In progress",
                tasks.filter(
                    r => r.status === "In progress"
                ).length,
                "⚒", "#d97706", "Active work"
            )}

            ${metric(
                "Review",
                tasks.filter(
                    r => r.status === "Awaiting verification"
                ).length,
                "◷", "#2563eb", "Awaiting officer"
            )}

            ${metric(
                "Resolved",
                counts().resolved,
                "✓", "#059669", "Verified tasks"
            )}

        </div>

        <div class="grid tasklist">

            ${tasks.length ? tasks.map(r => `

                <article class="card task">

                    <div class="taskheader">

                        <div class="cat-icon">
                            ${cats[r.category].icon}
                        </div>

                        <div>

                            <h3>
                                ${safe(cats[r.category].en)}
                            </h3>

                            <small>
                                ${safe(r.id)}
                            </small>

                        </div>

                        ${badge(r.priority)}

                    </div>

                    <p>

                        📍 ${safe(r.location)}

                        <br>

                        Team:
                        ${safe(r.assigned || "Unassigned")}

                        <br>

                        Due:
                        ${safe(r.due || "Not set")}

                    </p>

                    ${badge(r.status)}

                    <div class="progressline">

                        <div style="width:${
                            [0, 25, 60, 85, 100][
                                statuses.indexOf(r.status)
                            ]
                        }%"></div>

                    </div>

                    <div class="taskactions">

                        <button
                            class="btn"
                            onclick="detail('${r.id}')">

                            Update task

                        </button>

                        <button
                            class="btn alt"
                            onclick="navigateCase('${r.id}')">

                            📍 Navigation

                        </button>

                    </div>

                </article>

            `).join("") : `
                <div class="card empty">
                    No assigned tasks.
                </div>
            `}

        </div>

        <p class="footnote">

            Offline prototype: Updates are stored
            on this browser. No server synchronization.

        </p>
    `;
}

/* =========================================
   4. CENTRAL ADMIN PANEL
========================================= */

function deptStats() {

    return cats.map((cat, i) => {

        const rows = reports.filter(
            r => r.category === i
        );

        const resolved = rows.filter(
            r => r.status === "Resolved"
        ).length;

        const percent = rows.length
            ? Math.round(resolved / rows.length * 100)
            : 0;

        return `
            <div class="dept">

                <div>

                    <b>${cat.dept}</b>

                    <span>
                        ${resolved}/${rows.length}
                        resolved · ${percent}%
                    </span>

                </div>

                <div class="progressline">

                    <div style="width:${percent}%"></div>

                </div>

            </div>
        `;

    }).join("");
}

function admin() {

    const modules = [

        [
            "User & Role Management",
            "Demo role switching",
            "rolesInfo"
        ],

        [
            "AI Model Monitoring",
            "No AI service connected",
            "aiInfo"
        ],

        [
            "PQC Security Monitoring",
            "No cryptographic service connected",
            "pqcInfo"
        ],

        [
            "SLA & Escalation",
            "Inspect due dates",
            "slaInfo"
        ]

    ];

    return header(
        "Central Command",
        "National oversight & operational monitoring",
        `<button class="btn alt"
                 onclick="exportCases()">
            ↓ Export cases
        </button>`
    ) + metrics() + `

        <div class="grid twocol">

            ${mapCard("GIS Heatmap")}

            <div class="card">

                <div class="cardtop">

                    <h2>Department Performance</h2>

                    <small>Demo dataset</small>

                </div>

                ${deptStats()}

            </div>

        </div>

        <div class="grid twocol">

            <div class="card">

                <div class="cardtop">
                    <h2>System Administration</h2>
                </div>

                <div class="settingslist">

                    ${modules.map(x => `

                        <div class="setting">

                            <div>
                                <p>${x[0]}</p>
                                <small>${x[1]}</small>
                            </div>

                            <button
                                class="btn alt small"
                                onclick="${x[2]}()">

                                View

                            </button>

                        </div>

                    `).join("")}

                </div>

            </div>

            <div class="card">

                <div class="cardtop">

                    <h2>Audit Logs</h2>

                    <small>Browser-only</small>

                </div>

                ${logs.length
                    ? logs.slice(0, 7).map(l => `

                        <div class="setting">
                            <div>
                                <p>${safe(l.message)}</p>
                                <small>${safe(l.time)}</small>
                            </div>
                        </div>

                    `).join("")
                    : `<div class="empty">
                        No actions recorded yet.
                       </div>`}

            </div>

        </div>
    `;
}

/* =========================================
   5. PUBLIC TRANSPARENCY DASHBOARD
========================================= */

function publicView() {

    const c = counts();

    const percentage = c.total
        ? Math.round(c.resolved / c.total * 100)
        : 0;

    const done = reports.filter(r =>
    r.status === "Resolved" &&
    r.resolvedAt &&
    r.createdAt &&
    Number.isFinite(Date.parse(r.resolvedAt)) &&
    Number.isFinite(Date.parse(r.createdAt)) &&
    Date.parse(r.resolvedAt) >= Date.parse(r.createdAt)
    );

    const avg = done.length
        ? (
            done.reduce(
                (total, r) =>
                    total + (
                        new Date(r.resolvedAt) -
                        new Date(r.createdAt)
                    ) / 3600000,
                0
            ) / done.length
        ).toFixed(1) + "h"
        : "N/A";

    return header(
        "Public Transparency",
        "নাগরিক সমস্যার সামগ্রিক অগ্রগতি — ব্যক্তিগত তথ্য ছাড়া"
    ) + `

        <div class="grid metrics">

            ${metric(
                "মোট রিপোর্ট", c.total,
                "▤", "#08796c", "Live records"
            )}

            ${metric(
                "সমাধান হয়েছে", c.resolved,
                "✓", "#059669",
                percentage + "% resolution rate"
            )}

            ${metric(
                "প্রক্রিয়াধীন", c.total - c.resolved,
                "◷", "#d97706", "Open cases"
            )}

            ${metric(
                "গড় সমাধানের সময়", avg,
                "◴", "#2563eb", "Cases with timestamps"
            )}

        </div>

        <div class="grid twocol">

            ${chart()}

            <div class="card">

                <div class="cardtop">
                    <h2>দপ্তরভিত্তিক কার্যকারিতা</h2>
                </div>

                ${deptStats()}

            </div>

        </div>

        <div class="card"><h2>Public reports</h2>${reports.map(r=>`<div class="reportrow"><div class="info"><strong>${safe(cats[r.category]?.name)}</strong><small>${safe(r.date)}</small></div>${badge(r.status,true)}</div>`).join('')}</div>
        <p class="footnote">

            Public view excludes names, precise locations and evidence.

        </p>
    `;
}

/* =========================================
   Dashboard Rendering System
========================================= */

function render() {
    if (!authReady || !auth.currentUser) {
        document.body.classList.add("auth-screen");
        $("nav").innerHTML = "";
        $("mobileRole").innerHTML = "";
        $("mobilebar").innerHTML = "";
        $("crumb").textContent = "Account Access";
        if (!authReady) {
            $("app").innerHTML = '<div class="auth-loading" role="status"><div class="auth-loading-dot"></div>অ্যাকাউন্ট যাচাই করা হচ্ছে…</div>';
        } else {
            renderAuthHome();
        }
        return;
    }
    document.body.classList.remove("auth-screen");

    if(!allowedRoles().some(r=>r[0]===role))role="citizen";
    refreshReports();

    const info = roles.find(r => r[0] === role);

    $("crumb").textContent = info[2];

    $("nav").innerHTML = allowedRoles().map(
        ([id, icon, label]) => `

        <button class="navbtn
            ${role === id ? "active" : ""}"

            onclick="switchRole('${id}')">

            <i>${icon}</i>
            ${label}

        </button>

    `).join("");

    $("mobileRole").innerHTML = allowedRoles().map(
        ([id, icon, label]) => `

        <option value="${id}"
            ${id === role ? "selected" : ""}>

            ${label}

        </option>

    `).join("");

    $("mobileRole").onchange = event =>
        switchRole(event.target.value);

    if (role === "citizen") {

        const links = [
            ["home", "⌂", "হোম"],
            ["map", "◎", "ম্যাপ"],
            ["reports", "▤", "রিপোর্ট"],
            ["profile", "◉", "প্রোফাইল"]
        ];

        $("mobilebar").innerHTML = links.map(
            ([v, icon, label]) => `

            <button
                class="${v === view ? "active" : ""}"
                onclick="${
                    v === "profile"
                    ? "profile()"
                    : "setView('" + v + "')"
                }">

                <span>${icon}</span>
                ${label}

            </button>

        `).join("");

    } else {

        const labels = {
            citizen: "Citizen",
            officer: "Officer",
            field: "Field",
            admin: "Admin",
            public: "Public"
        };

        $("mobilebar").innerHTML = allowedRoles().map(
            ([id, icon, label]) => `

            <button
                class="${role === id ? "active" : ""}"
                onclick="switchRole('${id}')">

                <span>${icon}</span>
                ${labels[id]}

            </button>

        `).join("");

    }

    const pages = {

        citizen,
        officer,
        field,
        admin,
        public: publicView

    };

    $("app").innerHTML = pages[role]() + `

        <div class="footnote">

            GovFix AI · UI/UX prototype ·
            Firebase reports · No government service connection

        </div>
    `;

    drawMap();
}

/* =========================================
   Citizen Report Submission
========================================= */

function newReport(category = 0) {
    if(!auth.currentUser){profile();return;}
    if(!canSubmitReport(auth.currentUser)){toast("Verify your email or sign in with a verified phone before submitting a report.");profile();return;}

    photo = "";

    modal("নতুন রিপোর্ট করুন", `

        <form id="reportForm">

            <div class="fieldgroup">

                <label for="category">
                    সমস্যার ধরন
                </label>

                <select class="field" id="category">

                    ${cats.map((cat, i) => `

                        <option value="${i}"
                            ${i === category ? "selected" : ""}>

                            ${cat.name}

                        </option>

                    `).join("")}

                </select>

            </div>

            <div class="fieldgroup">

                <label for="description">
                    সমস্যার বিবরণ
                </label>

                <textarea
                    class="field"
                    id="description"
                    required
                    placeholder="আপনার সমস্যাটি বাংলায় লিখুন...">
                </textarea>

                <div class="row">

                    <button
                        type="button"
                        class="btn alt small"
                        onclick="voice()">

                        🎙 বাংলায় বলুন

                    </button>

                    <button
                        type="button"
                        class="btn alt small"
                        onclick="detect()">

                        ✦ AI category demo

                    </button>

                </div>

                <div class="scan" id="scan"></div>

                <small id="aiResult">
                    ডেমো: লেখার কীওয়ার্ড থেকে ধরন অনুমান করা হয়।
                    ছবি বিশ্লেষণ সক্রিয় নয়।
                </small>

            </div>

            <div class="fieldgroup">

                <label for="photoInput">
                    ছবি সংযুক্ত করুন (ঐচ্ছিক)
                </label>

                <input
                    type="file"
                    class="field"
                    id="photoInput"
                    accept="image/*"
                    capture="environment">

                <img
                    class="preview"
                    id="photoPreview"
                    alt="Report photo preview">

            </div>

            <div class="fieldgroup">

                <label for="location">
                    সমস্যার অবস্থান
                </label>

                <input
                    class="field"
                    id="location"
                    required
                    placeholder="এলাকা, ওয়ার্ড, ঠিকানা">

                <button
                    type="button"
                    class="btn alt small"
                    onclick="locate()">

                    📍 আমার GPS অবস্থান

                </button>

                <small id="locInfo">

                    শুধু অনুমতি দিলে বর্তমান
                    স্থানাঙ্ক নেওয়া হবে।

                </small>

            </div>

            <button
                class="btn"
                style="width:100%"
                type="submit">

                রিপোর্ট জমা দিন

            </button>

        </form>
    `);

    $("photoInput").onchange = async event => {

        try {

            photo = await imageData(
                event.target.files[0]
            );

            if (photo) {
                $("photoPreview").src = photo;
            } else {
                $("photoPreview").removeAttribute("src");
            }

        } catch (error) {

            toast(error.message);

        }
    };

    $("reportForm").onsubmit = async event => {
      event.preventDefault(); const user=auth.currentUser; if(!user){profile();return;}
      if(!canSubmitReport(user)){toast("Verify your account first.");profile();return;}
      const category=Number($("category").value), description=$("description").value.trim(), location=$("location").value.trim();
      if(!description||description.length>3000||!location||location.length>300||photo.length>400000){toast('Check description, location and photo size.');return;}
      const button=event.target.querySelector('[type=submit]');button.disabled=true;
      try{const ref=db.collection('privateReports').doc(); const r={ownerUid:user.uid,category,description,location,status:'Pending',priority:cats[category].priority,photo,createdAt:firebase.firestore.FieldValue.serverTimestamp()};const batch=db.batch();batch.set(ref,r);batch.set(db.collection('publicReports').doc(ref.id),publicData(r));await batch.commit();selected=ref.id;closeModal();toast('রিপোর্ট জমা হয়েছে: '+ref.id);}catch(e){toast(e.message);button.disabled=false;}
    };

}

/* =========================================
   Image Upload & Compression
========================================= */

function imageData(file) {

    return new Promise((resolve, reject) => {

        if (!file) return resolve("");

        if (!file.type.startsWith("image/")) {

            return reject(
                new Error("Please select an image.")
            );

        }

        if (file.size > 15 * 1024 * 1024) {

            return reject(
                new Error(
                    "Choose an image smaller than 15 MB."
                )
            );

        }

        const reader = new FileReader();

        reader.onerror = () =>
            reject(new Error("Could not read image."));

        reader.onload = () => {

            const img = new Image();

            img.onerror = () =>
                reject(new Error("Unsupported image."));

            img.onload = () => {

                const scale = Math.min(
                    1,
                    900 / Math.max(
                        img.width, img.height
                    )
                );

                const canvas =
                    document.createElement("canvas");

                canvas.width = Math.max(
                    1, img.width * scale
                );

                canvas.height = Math.max(
                    1, img.height * scale
                );

                canvas.getContext("2d").drawImage(
                    img,
                    0,
                    0,
                    canvas.width,
                    canvas.height
                );

                resolve(
                    canvas.toDataURL("image/jpeg", 0.7)
                );

            };

            img.src = reader.result;

        };

        reader.readAsDataURL(file);

    });
}

/* =========================================
   AI Category Detection - Keyword Demo
========================================= */

function detect() {

    const input =
        $("description").value.toLowerCase();

    if (!input.trim()) {

        toast("আগে সমস্যার বিবরণ লিখুন।");
        return;

    }

    const scan = $("scan");

    scan.classList.add("scanning");

    setTimeout(() => {

        if (!$("scan")) return;

        scan.classList.remove("scanning");

        const keywords = [

            /রাস্তা|গর্ত|road|pothole/,

            /বর্জ্য|ময়লা|ময়লা|waste|garbage/,

            /পানি|জলাবদ্ধ|flood|water/,

            /লাইট|বাতি|light/

        ];

        const index = keywords.findIndex(
            word => word.test(input)
        );

        if (index >= 0) {

            $("category").value = index;

            $("aiResult").textContent =
                "ডেমো অনুমান: " +
                cats[index].name +
                " — জমা দেওয়ার আগে যাচাই করুন।";

        } else {

            $("aiResult").textContent =
                "ধরন বোঝা যায়নি। নিজে নির্বাচন করুন।";

        }

    }, 650);
}

/* =========================================
   Bengali Voice Reporting
========================================= */

function voice() {

    const Speech =
        window.SpeechRecognition ||
        window.webkitSpeechRecognition;

    if (!Speech) {

        toast(
            "এই ব্রাউজারে voice recognition নেই। বাংলায় লিখুন।"
        );

        return;

    }

    try {

        voiceSession = new Speech();

        voiceSession.lang = "bn-BD";
        voiceSession.interimResults = false;

        voiceSession.onresult = event => {

            if ($("description")) {

                $("description").value +=

                    ($("description").value ? " " : "") +

                    event.results[0][0].transcript;

            }

        };

        voiceSession.onerror = () =>
            toast(
                "Voice recognition unavailable. Please type."
            );

        voiceSession.start();

        toast("বাংলায় বলুন…");

    } catch {

        toast("Microphone could not start.");

    }
}

/* =========================================
   GPS Location & Navigation
========================================= */

function locate() {

    if (!navigator.geolocation) {

        toast(
            "GPS unavailable. Enter location manually."
        );

        return;

    }

    $("locInfo").textContent =
        "অবস্থান খোঁজা হচ্ছে…";

    navigator.geolocation.getCurrentPosition(

        position => {

            if (!$("location")) return;

            $("location").value =
                position.coords.latitude.toFixed(5) +
                ", " +
                position.coords.longitude.toFixed(5);

            $("locInfo").textContent =
                "GPS coordinate added. Accuracy: " +
                Math.round(position.coords.accuracy) +
                " m.";

        },

        () => {

            if ($("locInfo")) {

                $("locInfo").textContent =
                    "GPS অনুমতি বা অবস্থান পাওয়া যায়নি; ঠিকানা লিখুন।";

            }

        },

        {
            timeout: 10000
        }

    );
}

function navigateCase(id) {

    const r = reports.find(x => x.id === id);

    if (r) {

        const url =
            "https://www.google.com/maps/search/" +
            "?api=1&query=" +
            encodeURIComponent(r.location);

        window.open(
            url,
            "_blank",
            "noopener,noreferrer"
        );

    }
}

/* =========================================
   Report Status Management
========================================= */

async function statusChange(r,newStatus){if(!isAdmin())return;try{r.status=newStatus;if(newStatus==='Resolved')r.resolvedAt=new Date().toISOString();await saveAdmin(r);audit(newStatus+': '+r.id);closeModal();toast(newStatus);}catch(e){toast(e.message);}}

/* =========================================
   Case Details, Assignment & Work Completion
========================================= */

function detail(id) {

    const r = reports.find(x => x.id === id);

    if (!r) return;

    selected = id;

    const bn = role === "citizen";

    let body = `

        <div class="row">

            <div class="cat-icon">
                ${cats[r.category].icon}
            </div>

            <div>

                <strong>
                    ${safe(
                        bn
                        ? cats[r.category].name
                        : cats[r.category].en
                    )}
                </strong>

                <br>

                <small>${safe(r.id)}</small>

            </div>

            ${badge(r.priority)}
            ${badge(r.status, bn)}

        </div>

        <div class="fieldgroup">

            <label>
                ${bn ? "বিবরণ" : "Description"}
            </label>

            <p>${safe(r.description)}</p>

            <small>
                📍 ${safe(r.location)}
            </small>

            <small>

                Department: ${safe(cats[r.category].dept)}
                · Team: ${safe(r.assigned || "Unassigned")}

            </small>

        </div>

        ${r.photo ? `
            <img
                class="preview"
                src="${safe(r.photo)}"
                alt="Citizen report evidence">
        ` : ""}

        ${timeline(r, bn)}
    `;

    // Before & After evidence

    if (r.before || r.after) {

        body += `
            <div class="split">

                ${r.before ? `
                    <div>

                        <small>Before</small>

                        <img
                            class="preview"
                            src="${safe(r.before)}"
                            alt="Before work">

                    </div>
                ` : ""}

                ${r.after ? `
                    <div>

                        <small>After</small>

                        <img
                            class="preview"
                            src="${safe(r.after)}"
                            alt="After work">

                    </div>
                ` : ""}

            </div>
        `;
    }

    // Government officer actions

    if (isAdmin() && (role === "officer" || role === "admin")) {

        if (
            r.status === "Pending" ||
            r.status === "Assigned"
        ) {

            body += `

                <form id="assignForm">

                    <div class="split">

                        <div class="fieldgroup">

                            <label>Assign field team</label>

                            <select class="field" id="team">

                                <option>Team A</option>
                                <option>Team B</option>
                                <option>Team C</option>
                                <option>Team D</option>

                            </select>

                        </div>

                        <div class="fieldgroup">

                            <label>Due date</label>

                            <input
                                class="field"
                                type="date"
                                id="due"
                                required>

                        </div>

                    </div>

                    <button class="btn" type="submit">
                        Assign case
                    </button>

                </form>
            `;
        }

        if (r.status === "Awaiting verification") {

            body += `

                <div class="row">

                    <button id="verify" class="btn">

                        ✓ Verify & resolve

                    </button>

                    <button id="reject" class="btn alt">

                        Return to field team

                    </button>

                </div>
            `;
        }

    }

    // Field officer actions

    if (role === "field") {

        if (r.status === "Assigned") {

            body += `
                <button class="btn" id="startWork">
                    Start work
                </button>
            `;
        }

        if (r.status === "In progress") {

            body += `

                <form id="completeForm">

                    <div class="split">

                        <div class="fieldgroup">

                            <label>Before photo</label>

                            <input
                                type="file"
                                class="field"
                                id="before"
                                accept="image/*"
                                required>

                        </div>

                        <div class="fieldgroup">

                            <label>After photo</label>

                            <input
                                type="file"
                                class="field"
                                id="after"
                                accept="image/*"
                                required>

                        </div>

                    </div>

                    <div class="fieldgroup">

                        <label>Work notes</label>

                        <textarea
                            class="field"
                            id="workNotes"
                            placeholder="Describe completed work"
                            required></textarea>

                    </div>

                    <button
                        class="btn"
                        id="finish"
                        type="submit">

                        Submit completion request

                    </button>

                </form>
            `;
        }

    }

    // Citizen feedback

    if (false) {

        body += `

            <form id="feedbackForm">

                <div class="fieldgroup">

                    <label>আপনার মতামত</label>

                    <select class="field" id="rating">

                        <option>5 — খুব সন্তুষ্ট</option>
                        <option>4 — সন্তুষ্ট</option>
                        <option>3 — মোটামুটি</option>
                        <option>2 — অসন্তুষ্ট</option>
                        <option>1 — খুব অসন্তুষ্ট</option>

                    </select>

                    <textarea
                        class="field"
                        id="feedback"
                        placeholder="মন্তব্য (ঐচ্ছিক)">${safe(
                            r.feedback || ""
                        )}</textarea>

                </div>

                <button class="btn" type="submit">

                    মতামত জমা দিন

                </button>

            </form>
        `;
    }

    if (r.workNotes) {

        body += `
            <div class="notice">
                Work notes: ${safe(r.workNotes)}
            </div>
        `;
    }

    if (r.feedback) {

        body += `
            <p class="notice">
                Citizen feedback: ${safe(r.feedback)}
            </p>
        `;
    }

    modal(
        bn ? "রিপোর্টের বিস্তারিত" : "Case details",
        body
    );

    if(isAdmin()) { const panel=document.createElement('div');panel.innerHTML=`<form id="adminEdit"><label>Description</label><textarea class="field" id="editDesc">${safe(r.description)}</textarea><label>Location</label><input class="field" id="editLoc" value="${safe(r.location)}"><label>Status</label><select class="field" id="editStatus">${statuses.map(v=>`<option ${v===r.status?'selected':''}>${v}</option>`).join('')}</select><label>Priority</label><select class="field" id="editPriority">${['Low','Medium','High'].map(v=>`<option ${v===r.priority?'selected':''}>${v}</option>`).join('')}</select><button class="btn" type="submit">Save changes</button><button class="btn alt" type="button" id="deleteCase">Delete</button></form>`; $('modalbody').append(panel); $('adminEdit').onsubmit=e=>{e.preventDefault();r.description=$('editDesc').value;r.location=$('editLoc').value;r.priority=$('editPriority').value;statusChange(r,$('editStatus').value);};$('deleteCase').onclick=()=>deleteReport(id); }
    // Handle case assignment

    if ($("assignForm")) {

        $("team").value = r.assigned || "Team A";

        const d = new Date();
        d.setDate(d.getDate() + 3);

        $("due").value =
            r.due || d.toISOString().slice(0, 10);

        $("assignForm").onsubmit = event => {

            event.preventDefault();

            r.assigned = $("team").value;
            r.due = $("due").value;

            statusChange(r, "Assigned");

        };

    }

    // Handle case verification

    if ($("verify")) {

        $("verify").onclick = () =>
            statusChange(r, "Resolved");

    }

    if ($("reject")) {

        $("reject").onclick = () =>
            statusChange(r, "In progress");

    }

    if ($("startWork")) {

        $("startWork").onclick = () =>
            statusChange(r, "In progress");

    }

    // Handle work completion

    if ($("completeForm")) {

        $("completeForm").onsubmit = async event => {

            event.preventDefault();

            $("finish").disabled = true;

            try {

                const before = await imageData(
                    $("before").files[0]
                );

                const after = await imageData(
                    $("after").files[0]
                );

                if (!before || !after) {

                    throw new Error(
                        "Both photos required."
                    );

                }

                r.before = before;
                r.after = after;

                r.workNotes = $("workNotes").value;

                statusChange(
                    r,
                    "Awaiting verification"
                );

            } catch (error) {

                toast(error.message);

                if ($("finish")) {

                    $("finish").disabled = false;

                }
            }
        };

    }

    // Handle citizen feedback

    if ($("feedbackForm")) {

        $("feedbackForm").onsubmit = event => {

            event.preventDefault();

            r.feedback =
                $("rating").value +
                ": " +
                $("feedback").value;

            audit("Feedback submitted: " + id);

            closeModal();
            render();

            toast(
                "আপনার মতামতের জন্য ধন্যবাদ।"
            );

        };
    }
}

/* =========================================
   CSV Report Export
========================================= */

function exportCases() {
    if(!isAdmin())return;

    const rows = [

        [
            "ID",
            "Category",
            "Location",
            "Priority",
            "Status",
            "Team",
            "Due"
        ],

        ...reports.map(r => [

            r.id,
            cats[r.category].en,
            r.location,
            r.priority,
            r.status,
            r.assigned,
            r.due || ""

        ])

    ];

    const csv = rows.map(row =>

        row.map(value => {

            let text = String(value ?? "");

            // Reduce spreadsheet formula injection risk

            if (/^[=+@\-\t\r]/.test(text)) {

                text = "'" + text;

            }

            return '"' +
                text.replaceAll('"', '""') +
                '"';

        }).join(",")

    ).join("\r\n");

    const a = document.createElement("a");

    const url = URL.createObjectURL(

        new Blob(
            ["\uFEFF", csv],
            { type: "text/csv;charset=utf-8" }
        )

    );

    a.href = url;
    a.download = "GovFix_Demo_Reports.csv";

    a.click();

    setTimeout(() => {
        URL.revokeObjectURL(url);
    }, 1000);

    toast("CSV export generated.");
}

/* =========================================
   Notifications & Demo User Profile
========================================= */

function notifications() {

    modal(
        "Notifications",

        logs.length

        ? logs.slice(0, 10).map(l => `

            <div class="setting">

                <div>
                    <p>${safe(l.message)}</p>
                    <small>${safe(l.time)}</small>
                </div>

            </div>

        `).join("")

        : `<p class="empty">
            No new notifications.
           </p>`

    );
}

// Email delivery: one active request per user, with a persistent local cooldown.
const verificationRequests = new Map();
const verificationDeadlines = new Map();
const verificationFeedback = new Map();
const VERIFY_COOLDOWN = 60000;

function verificationRemaining(uid) {
    let stored = 0;
    try { stored = Number(localStorage.getItem("govfix.verifyUntil." + uid)) || 0; }
    catch (_) {}
    return Math.max(0, Math.ceil((Math.max(stored, verificationDeadlines.get(uid) || 0) - Date.now()) / 1000));
}

function setVerificationCooldown(uid) {
    const until = Date.now() + VERIFY_COOLDOWN;
    verificationDeadlines.set(uid, until);
    try { localStorage.setItem("govfix.verifyUntil." + uid, String(until)); }
    catch (_) {}
}

function verificationError(error) {
    switch (error?.code) {
        case "auth/too-many-requests": return "Too many requests. Please wait before trying again.";
        case "auth/network-request-failed": return "Network problem. Check your connection and try again.";
        case "auth/user-token-expired":
        case "auth/user-disabled":
        case "auth/requires-recent-login": return "Please sign in again before requesting verification.";
        default: return "Email request failed. Please try again later.";
    }
}

function requestVerification(user) {
    const uid = user.uid;
    if (auth.currentUser?.uid !== uid || !user.email || user.emailVerified) return Promise.resolve(false);
    if (verificationRequests.has(uid)) return verificationRequests.get(uid);
    if (verificationRemaining(uid)) return Promise.resolve(false);

    // Lock immediately, including while Firebase is processing the request.
    setVerificationCooldown(uid);
    verificationFeedback.set(uid, { state: "sending", text: "Sending verification email..." });
    const request = (async () => {
        try {
            await user.sendEmailVerification();
            verificationFeedback.set(uid, { state: "sent", text: "Email request successful. Check Inbox, Spam or Promotions." });
            return true;
        } catch (error) {
            verificationFeedback.set(uid, { state: "error", text: verificationError(error) });
            if (error?.code === "auth/too-many-requests") setVerificationCooldown(uid);
            console.warn("Email verification request failed:", error?.code);
            return false;
        }
    })();
    verificationRequests.set(uid, request);
    request.finally(() => { verificationRequests.delete(uid); });
    return request;
}

function profile() {
    const user = auth.currentUser;
    if (!user) { openAuthForm(); return; }
    modal("My Account", `
        <div class="notice">${isAdmin() ? "Administrator" : "Citizen"}</div>
        <p class="verify-account"><strong>Name:</strong> ${safe(user.displayName || "User")}</p>
        ${user.email ? `<p class="verify-account"><strong>Email:</strong> ${safe(user.email)}</p>` : ""}
        ${user.phoneNumber ? `<p class="verify-account"><strong>Phone:</strong> ${safe(user.phoneNumber)}</p>
        <section class="verify-panel">
            <div class="verify-heading"><span class="verify-icon" aria-hidden="true">✓</span><div><strong>Phone status</strong><div class="verify-state verified">Verified</div></div></div>
            <p>${user.email ? "Phone is linked. Email verification remains available." : "Your phone is verified. You can submit reports."}</p>
        </section>` : ""}
        ${user.email ? `<section class="verify-panel">
            <div class="verify-heading">
                <span class="verify-icon" aria-hidden="true">${user.emailVerified ? "✓" : "✉"}</span>
                <div><strong>Email status</strong>
                <div class="verify-state ${user.emailVerified ? "verified" : "unverified"}">${user.emailVerified ? "Verified" : "Not verified"}</div></div>
            </div>
            ${user.emailVerified ? '<p>Your email is verified. You can submit reports.</p>' : `
                <p>Verify your email before submitting new reports. Check Inbox, Spam and Promotions for the link.</p>
                <p id="verificationFeedback" class="verify-feedback" role="status" aria-live="polite"></p>
                <div class="verify-actions">
                    <button class="btn alt" id="resendVerification" type="button">Resend verification email</button>
                    <button class="btn" id="refreshVerification" type="button">I have verified — Refresh</button>
                </div>
            `}
        </section>` : ""}
        <button class="btn alt" id="logoutBtn" type="button">Logout</button>
    `);

    const resend = $("resendVerification");
    const feedback = $("verificationFeedback");
    if (resend && feedback) {
        const sync = () => {
            if (!resend.isConnected || auth.currentUser?.uid !== user.uid) return false;
            const pending = verificationRequests.has(user.uid);
            const seconds = verificationRemaining(user.uid);
            const info = verificationFeedback.get(user.uid);
            resend.disabled = pending || seconds > 0 || user.emailVerified;
            resend.textContent = pending ? "Sending email..." : seconds > 0
                ? "Resend in " + Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0")
                : "Resend verification email";
            resend.classList.toggle("verify-sending", pending);
            resend.setAttribute("aria-busy", String(pending));
            const message = info?.text || "Open the verification link, then refresh your status here.";
            if (feedback.textContent !== message) feedback.textContent = message;
            feedback.dataset.state = info?.state || "idle";
            return true;
        };
        sync();
        const timer = setInterval(() => { if (!sync()) clearInterval(timer); }, 250);
        resend.onclick = async () => {
            const request = requestVerification(user);
            sync();
            await request;
            sync();
        };
    }

    if ($("refreshVerification")) $("refreshVerification").onclick = async event => {
        const button = event.currentTarget;
        button.disabled = true;
        button.textContent = "Checking verification...";
        try {
            await user.reload();
            if (auth.currentUser?.uid !== user.uid) return;
            await user.getIdToken(true);
            if (auth.currentUser?.uid !== user.uid) return;
            if (button.isConnected) profile();
            toast(user.emailVerified ? "Email verified successfully" : "Email not verified yet. Open the link first.");
        } catch (error) { toast(verificationError(error)); }
        finally { if (button.isConnected) { button.disabled = false; button.textContent = "I have verified — Refresh"; } }
    };

    $("logoutBtn").onclick = async () => {
        try { await auth.signOut(); toast("Successfully logged out"); }
        catch (error) { toast(error.message); }
    };
}

/* Unified account access — one screen, two modes, two methods */
function renderAuthHome() {
    if ($("authPanel")) return;
    $("app").innerHTML = `
        <div class="auth-shell">
            <aside class="auth-intro">
                <div class="auth-brand"><span class="auth-mark" aria-hidden="true">GF</span><span><strong>GovFix AI</strong><small>Citizen Service Platform</small></span></div>
                <div class="auth-intro-content">
                    <div class="auth-intro-line"></div>
                    <h1>নাগরিক সেবায়<br>এক নতুন সংযোগ।</h1>
                    <p>সমস্যা জানান, অগ্রগতি অনুসরণ করুন এবং সমাধানের তথ্য এক জায়গায় পান।</p>
                    <ul class="auth-benefits">
                        <li><span aria-hidden="true">↗</span><div><strong>সমস্যা জানান</strong><small>রাস্তা, বর্জ্য, জলাবদ্ধতা ও স্ট্রিট লাইট</small></div></li>
                        <li><span aria-hidden="true">◎</span><div><strong>রিপোর্ট ট্র্যাক করুন</strong><small>নিজের রিপোর্টের বর্তমান অবস্থা দেখুন</small></div></li>
                        <li><span aria-hidden="true">✓</span><div><strong>সুরক্ষিত অ্যাকাউন্ট</strong><small>যাচাইকৃত অ্যাকাউন্ট ও ব্যক্তিগত রিপোর্ট</small></div></li>
                    </ul>
                </div>
                <p class="auth-intro-footer">GovFix AI · Prototype · সরকারি সেবার সঙ্গে সরাসরি সংযুক্ত নয়</p>
            </aside>
            <section class="auth-main" aria-label="Account access">
                <header class="auth-header">
                    <div class="auth-mobile-brand"><span class="auth-mark" aria-hidden="true">GF</span><strong>GovFix AI</strong></div>
                    <button class="auth-theme" id="authTheme" type="button" aria-label="Toggle dark mode" title="Light / Dark mode">☾</button>
                </header>
                <div class="auth-card">
                    <div id="authPanel"></div>
                </div>
                <footer class="auth-footer">GovFix AI <span>•</span> নাগরিক সেবা প্ল্যাটফর্ম</footer>
            </section>
        </div>`;
    $("authTheme").onclick = () => {
        pref.dark = !pref.dark;
        applyTheme();
        persist();
        $("authTheme").textContent = pref.dark ? "☀" : "☾";
        $("authTheme").setAttribute("aria-pressed", String(pref.dark));
    };
    $("authTheme").textContent = pref.dark ? "☀" : "☾";
    $("authTheme").setAttribute("aria-pressed", String(pref.dark));
    openAuthForm("login");
}

function authSurface(mode, method, body) {
    disposePhoneFlow();
    if (!$("authPanel")) return false;
    const registration = mode === "register";
    $("authPanel").innerHTML = `
        <div class="auth-heading">
            <h2>${registration ? "নতুন অ্যাকাউন্ট তৈরি করুন" : "স্বাগতম"}</h2>
            <p>${registration ? "নাগরিক সেবা পেতে আপনার অ্যাকাউন্ট তৈরি করুন।" : "GovFix AI অ্যাকাউন্টে লগইন করুন।"}</p>
        </div>
        <div class="auth-modes" role="group" aria-label="Account action">
            <button type="button" data-auth-tab class="${!registration ? "selected" : ""}" aria-pressed="${!registration}" onclick="${method === "phone" ? "openPhoneAuth" : "openAuthForm"}('login')">লগইন</button>
            <button type="button" data-auth-tab class="${registration ? "selected" : ""}" aria-pressed="${registration}" onclick="${method === "phone" ? "openPhoneAuth" : "openAuthForm"}('register')">রেজিস্ট্রেশন</button>
        </div>
        <div class="auth-methods" role="group" aria-label="Authentication method">
            <button id="authEmailMethod" data-auth-tab class="${method === "email" ? "selected" : ""}" type="button" aria-pressed="${method === "email"}" onclick="openAuthForm('${mode}')"><span aria-hidden="true">✉</span> Email</button>
            <button id="authPhoneMethod" data-auth-tab ${phoneAuthEnabled ? "" : "disabled"} class="${method === "phone" ? "selected" : ""}" type="button" aria-pressed="${method === "phone"}" onclick="openPhoneAuth('${mode}')"><span aria-hidden="true">☎</span> Phone OTP</button>
        </div>
        ${!phoneAuthEnabled ? '<p class="auth-unavailable">মোবাইল OTP সেবা পরবর্তীতে চালু হবে। এখন Email ব্যবহার করুন।</p>' : ""}
        ${body}
        <p class="auth-admin-note">Admin ও Citizen একই লগইন ব্যবহার করেন। অ্যাকাউন্টের অনুমতি অনুযায়ী পোর্টাল খুলবে।</p>`;
    return true;
}

function syncAuthTabs() {
    const busy = authBusy || !!phoneFlow?.sending || !!phoneFlow?.confirming;
    document.querySelectorAll("[data-auth-tab]").forEach(button => {
        button.disabled = busy || (button.id === "authPhoneMethod" && !phoneAuthEnabled);
    });
}

function setAuthFeedback(message) {
    const element = $("authFeedback");
    if (element) element.textContent = message;
}

function authFormError(error) {
    switch (error?.code) {
        case "auth/invalid-credential":
        case "auth/wrong-password":
        case "auth/user-not-found":
        case "auth/invalid-login-credentials": return "ইমেইল বা পাসওয়ার্ড সঠিক নয়।";
        case "auth/email-already-in-use": return "এই ইমেইলে অ্যাকাউন্ট রয়েছে। লগইন করুন।";
        case "auth/weak-password":
        case "auth/password-does-not-meet-requirements": return "পাসওয়ার্ডটি নিরাপত্তা নীতির শর্ত পূরণ করছে না।";
        case "auth/invalid-email": return "সঠিক ইমেইল ঠিকানা দিন।";
        case "auth/user-disabled": return "অ্যাকাউন্টটি নিষ্ক্রিয়।";
        case "auth/too-many-requests": return "অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।";
        case "auth/network-request-failed": return "ইন্টারনেট সংযোগ পরীক্ষা করুন।";
        default: return "অ্যাকাউন্ট যাচাই করা যায়নি। আবার চেষ্টা করুন।";
    }
}

// The meter is guidance only. Firebase enforces the actual project password policy.
function passwordScore(value) {
    if (!value) return 0;
    if (value.length < 12) return 1;
    return Math.min(4, 1 + Number(/[a-z]/.test(value) && /[A-Z]/.test(value))
        + Number(/[0-9]/.test(value)) + Number(/[^A-Za-z0-9]/.test(value)));
}

function setupPasswordControls(registration) {
    document.querySelectorAll("[data-password-toggle]").forEach(button => {
        button.onclick = () => {
            const input = $(button.dataset.passwordToggle);
            const reveal = input.type === "password";
            input.type = reveal ? "text" : "password";
            button.textContent = reveal ? "Hide" : "Show";
            button.setAttribute("aria-pressed", String(reveal));
            button.setAttribute("aria-label", reveal ? "Hide password" : "Show password");
        };
    });
    if (!registration) return;
    const input = $("authPassword");
    const confirm = $("confirmPassword");
    const update = () => {
        const score = passwordScore(input.value);
        $("passwordMeter").dataset.score = String(score);
        $("passwordHint").textContent = ["কমপক্ষে ১২ অক্ষর ব্যবহার করুন।", "আরও দীর্ঘ ও বৈচিত্র্যময় পাসওয়ার্ড দিন।", "পাসওয়ার্ড আরও শক্তিশালী করুন।", "ভালো পাসওয়ার্ড", "শক্তিশালী পাসওয়ার্ড"][score];
        confirm.setCustomValidity(confirm.value && confirm.value !== input.value ? "দুটি পাসওয়ার্ড মিলছে না।" : "");
    };
    input.oninput = update;
    confirm.oninput = update;
    update();
}

// Step 2.7.3: practical ASCII email format validation, not account verification.
function validateResetEmail(value) {
    const email = String(value ?? "").trim();
    if (!email) return {email, valid: false, message: "ইমেইল ঠিকানা লিখুন।"};
    const parts = email.split("@");
    const [local, domain] = parts;
    const valid = email.length <= 254 && parts.length === 2 && local.length <= 64
        && /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(local)
        && !local.startsWith(".") && !local.endsWith(".") && !local.includes("..")
        && domain.includes(".") && domain.split(".").every(label =>
            /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(label));
    return {email, valid, message: valid ? "ইমেইলের ফরম্যাট সঠিক।" : "সঠিক ইমেইল ঠিকানা লিখুন।"};
}

// Step 2.7.4: Firebase reset integration; production rollout remains disabled.
const PRODUCTION_RESET_ENABLED = false;
const RESET_GENERIC_MESSAGE = "এই ইমেইলে অ্যাকাউন্ট থাকলে পাসওয়ার্ড রিসেটের নির্দেশনা পাঠানো হবে। ইনবক্স ও স্প্যাম ফোল্ডার দেখুন।";
async function requestPasswordReset(email, authClient) {
    try {
        await authClient.sendPasswordResetEmail(email);
        return {ok: true, message: RESET_GENERIC_MESSAGE};
    } catch (error) {
        switch (error?.code) {
            case "auth/user-not-found":
                return {ok: true, message: RESET_GENERIC_MESSAGE};
            case "auth/too-many-requests":
                return {ok: false, message: "অনেকবার চেষ্টা করা হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।"};
            case "auth/network-request-failed":
                return {ok: false, message: "ইন্টারনেট সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।"};
            default:
                return {ok: false, message: "অনুরোধ সম্পন্ন করা যায়নি। পরে আবার চেষ্টা করুন।"};
        }
    }
}

// Step 2.7.7: Password Reset Cooldown System
const RESET_COOLDOWN_MS = 60000;

let resetCooldownDeadline = 0;

function resetCooldownStorageKey() {
    return localEmulator
        ? "govfix.resetUntil.emulator"
        : "govfix.resetUntil.production";
}

function getResetCooldownDeadline() {
    let stored = 0;

    try {
        const value = Number(
            localStorage.getItem(resetCooldownStorageKey())
        );

        stored = Number.isFinite(value) && value > 0
            ? value
            : 0;
    } catch {
        // Use the in-memory cooldown if storage is unavailable.
    }

    return Math.max(resetCooldownDeadline, stored);
}

function getResetCooldownRemaining() {
    return Math.max(
        0,
        Math.ceil(
            (getResetCooldownDeadline() - Date.now()) / 1000
        )
    );
}

function startResetCooldown() {
    const until = Math.max(
        getResetCooldownDeadline(),
        Date.now() + RESET_COOLDOWN_MS
    );

    resetCooldownDeadline = until;

    try {
        localStorage.setItem(
            resetCooldownStorageKey(),
            String(until)
        );
    } catch {
        // In-memory cooldown remains active.
    }

    return until;
}

function openForgotPassword(email = "") {
    if (
        auth.currentUser ||
        authBusy ||
        phoneFlow?.sending ||
        phoneFlow?.confirming ||
        !$("authPanel")
    ) return;

    disposePhoneFlow();

    $("authPanel").innerHTML = `
        <div class="auth-heading">
            <h2>পাসওয়ার্ড পুনরুদ্ধার</h2>
            <p>আপনার অ্যাকাউন্টের নিবন্ধিত ইমেইল ঠিকানা লিখুন।</p>
        </div>

        <form id="forgotPasswordForm" novalidate>
            <div class="fieldgroup">
                <label for="resetEmail">ইমেইল ঠিকানা</label>
                <input class="field"
                       id="resetEmail"
                       type="email"
                       autocomplete="email"
                       placeholder="name@example.com"
                       aria-describedby="resetValidation resetPreviewNote"
                       required>

                <p id="resetValidation"
                   class="reset-validation"
                   aria-live="polite"></p>
            </div>

            <p class="auth-hint" id="resetPreviewNote">${
                localEmulator || PRODUCTION_RESET_ENABLED
                ? "রিসেট লিংক পেতে ইমেইল ঠিকানা লিখুন।"
                : "পরীক্ষামূলক সংস্করণ — লাইভ রিসেট ইমেইল এখনো চালু হয়নি।"
            }</p>

            <p id="resetResult"
               class="reset-result"
               role="status"
               aria-live="polite"></p>

            <button class="btn auth-submit"
                    id="resetSubmit"
                    type="submit"
                    disabled
                    aria-describedby="resetPreviewNote">
                রিসেট লিংক পাঠান
            </button>

            <button class="linkbtn auth-reset-back"
                    id="resetBack"
                    type="button">
                ← লগইনে ফিরে যান
            </button>
        </form>`;

    const input = $("resetEmail");
    const button = $("resetSubmit");
    const feedback = $("resetValidation");
    const form = $("forgotPasswordForm");
    const resultBox = $("resetResult");
    const back = $("resetBack");

    let pending = false;

    input.value = String(email).trim();

    const syncControls = () => {
        const remaining = getResetCooldownRemaining();
        const result = validateResetEmail(input.value);
        const enabled = localEmulator || PRODUCTION_RESET_ENABLED;

        button.disabled =
            pending ||
            authBusy ||
            !!auth.currentUser ||
            remaining > 0 ||
            !result.valid ||
            !enabled;

        const label = pending
            ? "অনুরোধ পাঠানো হচ্ছে…"
            : enabled && remaining > 0
                ? `আবার পাঠাতে ${remaining} সেকেন্ড অপেক্ষা করুন`
                : "রিসেট লিংক পাঠান";

        if (button.textContent !== label) {
            button.textContent = label;
        }
    };

    const update = () => {
        const result = validateResetEmail(input.value);

        feedback.textContent = result.message;
        feedback.dataset.state = result.valid
            ? "valid"
            : result.email ? "invalid" : "empty";

        input.setAttribute(
            "aria-invalid",
            String(!!result.email && !result.valid)
        );

        syncControls();
        return result;
    };

    input.oninput = () => {
        resultBox.textContent = "";
        update();
    };

    input.onblur = () => {
        input.value = input.value.trim();
        update();
    };

    form.onsubmit = async event => {
        event.preventDefault();

        if (
            pending ||
            authBusy ||
            auth.currentUser ||
            getResetCooldownRemaining() > 0 ||
            !(localEmulator || PRODUCTION_RESET_ENABLED)
        ) {
            syncControls();
            return;
        }

        input.value = input.value.trim();

        const result = update();

        if (!result.valid) return;

        pending = true;
        authBusy = true;

        startResetCooldown();

        input.disabled = true;
        back.disabled = true;

        form.setAttribute("aria-busy", "true");

        resultBox.textContent = "";

        syncControls();

        try {
            const response = await requestPasswordReset(
                result.email,
                auth
            );

            if (form.isConnected) {
                resultBox.dataset.state = response.ok
                    ? "success"
                    : "error";

                resultBox.textContent = response.message;
            }
        } finally {
            startResetCooldown();

            pending = false;
            authBusy = false;

            if (form.isConnected) {
                input.disabled = false;
                back.disabled = false;

                form.setAttribute("aria-busy", "false");

                update();
            }
        }
    };

    back.onclick = () => {
        if (pending) return;

        const previousEmail = input.value.trim();

        clearInterval(timer);

        openAuthForm("login");

        if ($("authEmail")) {
            $("authEmail").value = previousEmail;
        }
    };

    const timer = setInterval(() => {
        if (!form.isConnected) {
            clearInterval(timer);
            return;
        }

        syncControls();
    }, 250);

    update();

    input.focus();
}
function openAuthForm(mode = "login") {
    if (auth.currentUser) { profile(); return; }
    if (authBusy || phoneFlow?.sending || phoneFlow?.confirming) return;
    mode = mode === "register" ? "register" : "login";
    const registration = mode === "register";
    if (!authSurface(mode, "email", `
        <form id="authForm">
            ${registration ? `<div class="fieldgroup">
                <label for="fullName">পুরো নাম</label>
                <input class="field" id="fullName" autocomplete="name" placeholder="আপনার নাম" maxlength="100" required>
            </div>` : ""}
            <div class="fieldgroup">
                <label for="authEmail">ইমেইল ঠিকানা</label>
                <input class="field" id="authEmail" type="email" autocomplete="email" placeholder="name@example.com" required>
            </div>
            <div class="fieldgroup">
                <label for="authPassword">পাসওয়ার্ড</label>
                <div class="auth-password-wrap"><input class="field" id="authPassword" type="password" autocomplete="${registration ? "new-password" : "current-password"}" ${registration ? 'minlength="12" aria-describedby="passwordHint"' : ''} placeholder="আপনার পাসওয়ার্ড" required><button type="button" data-password-toggle="authPassword" aria-label="Show password" aria-pressed="false">Show</button></div>
                ${registration ? '<div class="auth-meter" id="passwordMeter" data-score="0" aria-hidden="true"><span></span><span></span><span></span><span></span></div><p id="passwordHint" class="auth-hint" aria-live="polite"></p>' : ""}
            </div>
            ${registration ? `<div class="fieldgroup">
                <label for="confirmPassword">পাসওয়ার্ড নিশ্চিত করুন</label>
                <div class="auth-password-wrap"><input class="field" id="confirmPassword" type="password" autocomplete="new-password" placeholder="আবার পাসওয়ার্ড লিখুন" minlength="12" required><button type="button" data-password-toggle="confirmPassword" aria-label="Show password" aria-pressed="false">Show</button></div>
            </div>` : ""}
            ${!registration ? '<div class="auth-forgot-row"><button id="authForgot" class="linkbtn auth-forgot" type="button">পাসওয়ার্ড ভুলে গেছেন?</button></div>' : ""}
            <p id="authFeedback" class="auth-feedback" role="alert" aria-live="polite"></p>
            <button class="btn auth-submit" id="authSubmit" type="submit">${registration ? "অ্যাকাউন্ট তৈরি করুন" : "লগইন করুন"}</button>
        </form>
    `)) return;
    setupPasswordControls(registration);
    if (!registration) $("authForgot").onclick = () => openForgotPassword($("authEmail").value);
    $("authForm").onsubmit = async event => {
        event.preventDefault();
        if (authBusy || auth.currentUser) return;
        const email = $("authEmail").value.trim();
        const password = $("authPassword").value;
        const name = registration ? $("fullName").value.trim() : "";
        const button = $("authSubmit");
        if (registration && !name) { setAuthFeedback("পুরো নাম লিখুন।"); return; }
        if (registration && password !== $("confirmPassword").value) { setAuthFeedback("দুটি পাসওয়ার্ড মিলছে না।"); return; }
        authBusy = true;
        syncAuthTabs();
        setAuthFeedback("");
        button.disabled = true;
        button.textContent = "অপেক্ষা করুন…";
        button.setAttribute("aria-busy", "true");
        try {
            if (registration) {
                const result = await auth.createUserWithEmailAndPassword(email, password);
                // Begin email submission immediately, not after the profile update.
                const delivery = requestVerification(result.user);
                const nameUpdate = result.user.updateProfile({displayName: name})
                    .catch(error => { console.warn("Profile update failed", error.code); });
                const [sent] = await Promise.all([delivery, nameUpdate]);
                if (auth.currentUser?.uid === result.user.uid) {
                    profile();
                    toast(sent ? "Account created. Check Inbox or Spam for verification." :
                        "Account created. Check My Account to retry email verification.");
                }
                return;
            } else {
                const result = await auth.signInWithEmailAndPassword(email, password);
                if (!canSubmitReport(result.user)) { profile(); toast("Please verify your email before submitting reports."); return; }
            }
            toast(registration ? "Registration successful" : isAdmin() ? "Welcome, Administrator" : "Welcome, Citizen");
        } catch (error) { setAuthFeedback(authFormError(error)); }
        finally {
            authBusy = false;
            syncAuthTabs();
            if (button.isConnected) {
                button.disabled = false;
                button.removeAttribute("aria-busy");
                button.textContent = registration ? "অ্যাকাউন্ট তৈরি করুন" : "লগইন করুন";
            }
        }
    };
}

/* =========================================
   Citizen Phone Authentication — Firebase OTP
========================================= */

function disposePhoneFlow() {
    const state = phoneFlow;
    phoneFlow = null;
    if (!state) return;
    clearInterval(state.timer);
    try { state.verifier?.clear(); } catch (_) {}
    state.verifier = null;
    state.confirmation = null;
}

function phoneError(error) {
    switch (error?.code) {
        case "auth/invalid-phone-number": return "সঠিক বাংলাদেশি মোবাইল নম্বর দিন।";
        case "auth/invalid-verification-code": return "OTP ভুল হয়েছে। আবার চেষ্টা করুন।";
        case "auth/code-expired":
        case "auth/session-expired": return "OTP-এর মেয়াদ শেষ। নতুন OTP নিন।";
        case "auth/too-many-requests":
        case "auth/quota-exceeded": return "অনেক অনুরোধ হয়েছে বা SMS সীমা শেষ। পরে চেষ্টা করুন।";
        case "auth/billing-not-enabled": return "SMS পাঠাতে Firebase Billing সক্রিয় থাকতে হবে।";
        case "auth/captcha-check-failed":
        case "auth/missing-app-credential": return "reCAPTCHA যাচাই ব্যর্থ। আবার চেষ্টা করুন।";
        case "auth/unauthorized-domain":
        case "auth/app-not-authorized": return "এই ডোমেইন Phone Sign-in-এর জন্য অনুমোদিত নয়।";
        case "auth/operation-not-allowed": return "Phone Authentication অনুমোদিত নয়।";
        case "auth/network-request-failed": return "ইন্টারনেট সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।";
        case "auth/user-disabled": return "এই অ্যাকাউন্ট নিষ্ক্রিয় করা হয়েছে।";
        default: return "Phone verification ব্যর্থ হয়েছে। পরে আবার চেষ্টা করুন।";
    }
}

function openPhoneAuth(mode = "login") {
    if (auth.currentUser) { profile(); return; }
    if (!phoneAuthEnabled) { toast("Phone OTP এখন সক্রিয় নয়। Email ব্যবহার করুন।"); return; }
    if (authBusy || phoneFlow?.sending || phoneFlow?.confirming) return;
    mode = mode === "register" ? "register" : "login";
    if (!authSurface(mode, "phone", `
        <form id="phoneSendForm">
            <p class="phone-info">SMS OTP দিয়ে সাইন ইন করুন। নতুন নম্বর হলে Citizen অ্যাকাউন্ট তৈরি হবে।</p>
            <div class="fieldgroup">
                <label for="phoneNumber">মোবাইল নম্বর</label>
                <input class="field" id="phoneNumber" type="tel" inputmode="tel" autocomplete="tel" placeholder="01XXXXXXXXX" maxlength="24" required>
            </div>
            ${mode === "register" ? `<div class="fieldgroup"><label for="phoneName">পুরো নাম (ঐচ্ছিক)</label><input class="field" id="phoneName" autocomplete="name" maxlength="100"></div>` : ""}
            <label class="phone-consent"><input id="phoneConsent" type="checkbox" required><span>OTP যাচাইয়ের জন্য আমার নম্বর Firebase/Google-এর কাছে পাঠাতে সম্মত।</span></label>
            <div id="phoneCaptcha" class="phone-captcha"></div>
            <button class="btn phone-full-width" id="phoneSend" type="submit">OTP পাঠান</button>
        </form>
        <form id="phoneVerifyForm" hidden>
            <div class="fieldgroup">
                <label for="phoneOtp">৬ সংখ্যার OTP</label>
                <input class="field phone-otp" id="phoneOtp" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9০-৯]{6}" required>
            </div>
            <button class="btn phone-full-width" id="phoneVerify" type="submit">OTP যাচাই করুন</button>
            <button class="btn alt phone-full-width" id="phoneChange" type="button">নম্বর পরিবর্তন</button>
        </form>
        <p class="verify-feedback" id="phoneFeedback" role="status" aria-live="polite"></p>
        <button class="linkbtn phone-full-width" id="phoneEmail" type="button">Email দিয়ে ${mode === "register" ? "Registration" : "Login"}</button>
    `)) return;
    const st = { mode, verifier: null, confirmation: null, sending: false, confirming: false, number: null, timer: null };
    phoneFlow = st;
    const active = () => phoneFlow === st && $("phoneSendForm")?.isConnected;
    const feedback = (message, kind = "idle") => {
        if (!active()) return;
        $("phoneFeedback").textContent = message;
        $("phoneFeedback").dataset.state = kind;
    };
    const currentNumber = () => normalizeBDPhone($("phoneNumber")?.value);
    const seconds = () => Math.max(0, Math.ceil((Math.max(
        phoneDeadlines.get(st.number || currentNumber()) || 0,
        phoneDeadlines.get("*") || 0
    ) - Date.now()) / 1000));
    const sync = () => {
        if (!active()) return;
        const remaining = seconds();
        $("phoneSend").disabled = st.sending || st.confirming || remaining > 0;
        $("phoneSend").textContent = st.sending ? "OTP অনুরোধ চলছে..." : remaining > 0 ? `পুনরায় OTP: ${remaining} সেকেন্ড` : st.confirmation ? "OTP পুনরায় পাঠান" : "OTP পাঠান";
        $("phoneNumber").disabled = st.sending || st.confirming || !!st.confirmation;
        $("phoneConsent").disabled = st.sending || st.confirming || !!st.confirmation;
        $("phoneVerify").disabled = st.sending || st.confirming || !st.confirmation;
        $("phoneVerify").textContent = st.confirming ? "যাচাই চলছে..." : "OTP যাচাই করুন";
        $("phoneChange").disabled = st.confirming || st.sending;
        $("phoneEmail").disabled = st.confirming || st.sending;
        syncAuthTabs();
    };
    st.timer = setInterval(sync, 250);
    $("phoneNumber").oninput = sync;
    $("phoneEmail").onclick = () => { if (!st.confirming && !st.sending) openAuthForm(mode); };
    $("phoneChange").onclick = () => {
        if (st.confirming || st.sending) return;
        st.confirmation = null; st.number = null;
        $("phoneOtp").value = "";
        $("phoneVerifyForm").hidden = true;
        feedback("নতুন নম্বর দিন।");
        sync();
        $("phoneNumber").focus();
    };
    $("phoneSendForm").onsubmit = async event => {
        event.preventDefault();
        if (!phoneAuthEnabled || !active() || st.sending || st.confirming || seconds() > 0 || auth.currentUser) return;
        const number = st.number || currentNumber();
        if (!number) { feedback("১১ সংখ্যার বাংলাদেশি নম্বর বা +880 ফরম্যাট দিন।", "error"); return; }
        if (!$("phoneConsent").checked) { feedback("সম্মতি ছাড়া OTP পাঠানো যাবে না।", "error"); return; }
        st.sending = true;
        st.number = number;
        st.confirmation = null;
        $("phoneVerifyForm").hidden = true;
        const deadline = Date.now() + PHONE_COOLDOWN;
        phoneDeadlines.set(number, deadline);
        phoneDeadlines.set("*", deadline);
        sync();
        feedback("reCAPTCHA যাচাই সম্পন্ন করুন।");
        try {
            if (st.verifier) { st.verifier.clear(); st.verifier = null; }
            st.verifier = new firebase.auth.RecaptchaVerifier("phoneCaptcha", {size: "normal"});
            const result = await auth.signInWithPhoneNumber(number, st.verifier);
            if (!active()) return;
            st.confirmation = result;
            const nextDeadline = Date.now() + PHONE_COOLDOWN;
            phoneDeadlines.set(number, nextDeadline);
            phoneDeadlines.set("*", nextDeadline);
            $("phoneOtp").value = "";
            $("phoneVerifyForm").hidden = false;
            feedback("OTP অনুরোধ সফল। প্রাপ্ত ৬ সংখ্যার কোড দিন।", "sent");
            $("phoneOtp").focus();
        } catch (error) {
            if (!active()) return;
            st.number = null;
            feedback(phoneError(error), "error");
        } finally {
            try { st.verifier?.clear(); } catch (_) {}
            st.verifier = null;
            st.sending = false;
            sync();
        }
    };
    $("phoneVerifyForm").onsubmit = async event => {
        event.preventDefault();
        if (!active() || st.confirming || st.sending || !st.confirmation || auth.currentUser) return;
        const code = $("phoneOtp").value.replace(/[০-৯]/g, c => String("০১২৩৪৫৬৭৮৯".indexOf(c)));
        if (!/^[0-9]{6}$/.test(code)) { feedback("৬ সংখ্যার OTP দিন।", "error"); return; }
        const name = $("phoneName")?.value.trim();
        st.confirming = true;
        sync();
        try {
            const result = await st.confirmation.confirm(code);
            if (result.user.uid === ADMIN_UID) {
                await auth.signOut();
                toast("Admin-এর জন্য Email Login ব্যবহার করুন।");
                return;
            }
            if (result.additionalUserInfo?.isNewUser && name && auth.currentUser?.uid === result.user.uid) {
                try { await result.user.updateProfile({displayName: name}); }
                catch (e) { console.warn("Phone profile update failed", e?.code); }
            }
            if (auth.currentUser?.uid === result.user.uid) {
                closeModal();
                toast("মোবাইল নম্বর যাচাই সফল। স্বাগতম!");
                render();
            }
        } catch (error) {
            if (!active()) return;
            if (["auth/code-expired", "auth/session-expired"].includes(error?.code)) {
                st.confirmation = null; $("phoneVerifyForm").hidden = true;
            }
            feedback(phoneError(error), "error");
        } finally {
            st.confirming = false;
            sync();
        }
    };
    sync();
}

/* =========================================
   System Settings
========================================= */

function settings() {

    modal("Appearance & settings", `

        <div class="setting">

            <div>
                <p>Dark mode</p>
                <small>Switch color theme</small>
            </div>

            <input
                id="darkSetting"
                type="checkbox"
                ${pref.dark ? "checked" : ""}>

        </div>

        <div class="setting">

            <div>

                <p>Reduced motion</p>
                <small>Disable non-essential animation</small>

            </div>

            <input
                id="motionSetting"
                type="checkbox"
                ${pref.reduced ? "checked" : ""}>

        </div>

        <div class="setting">

            <div>

                <p>Reset demo data</p>

                <small>
                    Remove local reports, evidence and logs
                </small>

            </div>

            <button
                class="btn alt small"
                id="reset">

                Reset

            </button>

        </div>
    `);

    $("darkSetting").onchange = event => {

        pref.dark = event.target.checked;

        applyTheme();
        persist();

    };

    $("motionSetting").onchange = event => {

        pref.reduced = event.target.checked;

        applyTheme();
        persist();

    };

    $("reset").closest('.setting').remove();

}

/* =========================================
   Admin Monitoring Modules
========================================= */

function rolesInfo() {

    modal("User & Role Management", `

        <p class="notice">

            Role switching is for prototype
            demonstration only.

            Real authentication, authorization and
            account registration are not implemented.

        </p>

        ${allowedRoles().map(r => `

            <div class="setting">

                <p>${safe(r[2])}</p>

                <button
                    class="btn alt small"
                    onclick="closeModal();switchRole('${r[0]}')">

                    Open

                </button>

            </div>

        `).join("")}
    `);
}

function aiInfo() {

    modal("AI Model Monitoring", `

        <p class="notice">

            AI service: Not connected.

            Citizen reporting uses basic
            keyword matching.

            Production image classification,
            model confidence and drift monitoring
            require a real model and backend.

        </p>
    `);

}

function pqcInfo() {

    modal("PQC Security Monitoring", `

        <p class="notice">

            PQC service: Not connected.

            This prototype does not implement
            post-quantum key exchange, encryption,
            authenticated API access, or
            cryptographic monitoring.

        </p>
    `);

}

function slaInfo() {

    const today =
        new Date().toISOString().slice(0, 10);

    const overdue = reports.filter(

        r => r.due &&
             r.due < today &&
             r.status !== "Resolved"

    );

    modal("SLA & Escalation", `

        <p class="notice">

            Local due-date evaluation only.
            Automated escalation is not connected.

        </p>

        ${overdue.map(r => `

            <div class="setting">

                <p>${safe(r.id)}</p>

                <span class="badge high">
                    Overdue
                </span>

            </div>

        `).join("")}

        ${overdue.length ? "" : `
            <p class="empty">
                No overdue demo cases.
            </p>
        `}
    `);

}

/* =========================================
   Initialize GovFix AI
========================================= */

applyTheme();
render();
auth.onAuthStateChanged(async user => {
    adminSessionAllowed = false;
    if (user?.uid === ADMIN_UID) {
        try {
            const token = await user.getIdTokenResult();
            if (auth.currentUser?.uid !== user.uid) return;
            if (token.signInProvider === "phone") {
                await auth.signOut();
                toast("Admin-এর জন্য Email Login ব্যবহার করুন।");
                return;
            }
            adminSessionAllowed = true;
        } catch (_) {
            if (auth.currentUser?.uid === user.uid) await auth.signOut();
            return;
        }
    }
    if ((auth.currentUser?.uid || null) === (user?.uid || null)) {
        authReady = true;
        listen();
    }
});