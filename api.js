// Shared API helper, formatting utilities, and Chart.js wrapper

const API = async (url, options = {}) => {
    if (window.location.protocol === "file:") {
        throw new Error('Open http://127.0.0.1:5000 after running "python app.py" (do not open HTML via file://).');
    }
    const response = await fetch(url, options);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
        throw new Error(
            data.error || `Request failed (${response.status}) on ${url}. Ensure "python app.py" is running at http://127.0.0.1:5000.`
        );
    }
    return data;
};

const todayLabel = () => {
    const el = document.getElementById("currentDate");
    if (el) {
        el.textContent = new Date().toLocaleDateString("en-IN", {
            day: "numeric",
            month: "short",
            year: "numeric",
        });
    }
};

const esc = (v) =>
    String(v ?? "").replace(/[&<>"']/g, (c) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
    }[c]));

const money = (v) =>
    "₹" + Number(v || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });

const riskBadge = (risk) => {
    const cls = String(risk || "Low").toLowerCase();
    return `<span class="badge badge-${esc(cls)}">${esc(risk || "Low")}</span>`;
};

const statusBadge = (status) => {
    const cls = String(status || "Active").toLowerCase();
    return `<span class="badge badge-${esc(cls)}">${esc(status || "Active")}</span>`;
};

const makeChart = (id, type, labels, datasets) => {
    const el = document.getElementById(id);
    if (!el || typeof Chart === "undefined") return;
    if (el._chart) el._chart.destroy();
    el._chart = new Chart(el, {
        type,
        data: { labels, datasets },
        options: {
            responsive: true,
            maintainAspectRatio: true,
            plugins: { legend: { position: "bottom" } },
        },
    });
};

// Route any Settings link cleanly to the CSV Dataset Manager section
document.querySelectorAll('a[href="settings.html"]').forEach((link) => {
    link.href = "customers.html#csvImportSection";
});

todayLabel();