// Reports page logic (period-filtered monthly metrics from /api/reports)

(async function () {
    const set = (id, v) => {
        const el = document.getElementById(id);
        if (el) el.textContent = v;
    };

    async function loadReport(period) {
        const data = await API(`/api/reports?period=${encodeURIComponent(period)}`);
        const s = data.summary;
        const months = data.months || [];

        set("totalCustomers", s.total);
        set("retainedCustomers", s.active);
        set("churnedCustomers", s.churned);
        set("averageChurn", s.churn_rate + "%");
        set("reportDate", "Updated: " + new Date().toLocaleDateString("en-IN"));

        makeChart(
            "performanceChart",
            "bar",
            months.map((m) => m.month),
            [
                { label: "Active", data: months.map((m) => m.active), backgroundColor: "#10b981" },
                { label: "Churned", data: months.map((m) => m.churned), backgroundColor: "#e11d48" },
            ]
        );

        const tbody = document.getElementById("reportTableBody");
        if (tbody) {
            tbody.innerHTML = months
                .map(
                    (m) => `
                <tr>
                    <td><strong>${esc(m.month)}</strong></td>
                    <td>${m.total}</td>
                    <td>${m.active}</td>
                    <td>${m.churned}</td>
                    <td>${m.churn_rate}%</td>
                    <td>${m.retention_rate}%</td>
                </tr>`
                )
                .join("");
        }
    }

    try {
        const periodFilter = document.getElementById("periodFilter");
        await loadReport(periodFilter ? periodFilter.value : "all");

        periodFilter?.addEventListener("change", () => loadReport(periodFilter.value));
        document.getElementById("exportBtn")?.addEventListener("click", () => (location.href = "/api/export"));
    } catch (err) {
        console.error(err);
        alert(err.message);
    }
})();