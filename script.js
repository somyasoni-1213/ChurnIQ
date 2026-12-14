// Dashboard Overview logic (reads summary & customers from Flask /api/*)

(async function () {
    const set = (id, value) => {
        const el = document.getElementById(id);
        if (el) el.textContent = value;
    };

    async function loadTrendChart(months) {
        const summary = await API(`/api/summary?months=${months}`);
        const trend = summary.monthly_trend || [];
        makeChart(
            "churnChart",
            "line",
            trend.map((t) => t.month),
            [
                {
                    label: "Active Customers",
                    data: trend.map((t) => t.active),
                    borderColor: "#4f46e5",
                    backgroundColor: "rgba(79, 70, 229, 0.1)",
                    tension: 0.3,
                },
                {
                    label: "Monthly Churned",
                    data: trend.map((t) => t.churned),
                    borderColor: "#e11d48",
                    backgroundColor: "rgba(225, 29, 72, 0.1)",
                    tension: 0.3,
                },
            ]
        );
        return summary;
    }

    try {
        const [summary, customers] = await Promise.all([
            loadTrendChart(6),
            API("/api/customers"),
        ]);

        // Populate KPI cards & Insight cards dynamically
        set("totalCustomers", summary.total.toLocaleString("en-IN"));
        set("churnRate", summary.churn_rate + "%");
        set("retentionPct", summary.retention_rate + "%");
        set("activeCustomers", summary.active.toLocaleString("en-IN"));
        set("revenueAtRisk", money(summary.revenue_at_risk));
        set("highRiskCustomers", summary.high_risk.toLocaleString("en-IN"));
        set("topReason", summary.top_reason || "—");
        set("retentionOpportunity", money(summary.retention_opportunity));
        set("legendActivePct", summary.retention_rate + "%");
        set("legendChurnPct", summary.churn_rate + "%");

        // Doughnut distribution: Active vs Churned
        makeChart("customerChart", "doughnut", ["Active", "Churned"], [
            {
                label: "Customers",
                data: [summary.active, summary.churned],
                backgroundColor: ["#10b981", "#e11d48"],
            },
        ]);

        // Wire chart period dropdown (6 months vs 12 months)
        const periodSelect = document.getElementById("chartPeriod");
        if (periodSelect) {
            periodSelect.addEventListener("change", () => loadTrendChart(periodSelect.value));
        }

        // Render customer table with search & risk filter
        const tbody = document.getElementById("customerTable");
        const search = document.getElementById("searchInput");
        const filter = document.getElementById("riskFilter");

        const renderTable = () => {
            const q = (search?.value || "").trim().toLowerCase();
            const risk = (filter?.value || "").trim().toLowerCase();

            const filtered = customers.filter((c) => {
                const matchText = !q || `${c.name} ${c.customerid}`.toLowerCase().includes(q);
                const matchRisk = !risk || c.risk.toLowerCase() === risk;
                return matchText && matchRisk;
            });

            if (tbody) {
                tbody.innerHTML = filtered
                    .slice(0, 8)
                    .map(
                        (c) => `
                        <tr>
                            <td><strong>${esc(c.name)}</strong><br><small style="color:#94a3b8">${esc(c.customerid)}</small></td>
                            <td>${esc(c.plan)}</td>
                            <td>${money(c.charges)}</td>
                            <td>${c.tenure_months} mo</td>
                            <td>${riskBadge(c.risk)} <small>(${c.churn_score}%)</small></td>
                            <td>${statusBadge(c.status)}</td>
                        </tr>`
                    )
                    .join("") || `<tr><td colspan="6" style="text-align:center;color:#94a3b8;">No matching customers found.</td></tr>`;
            }
            set("customerCount", `Showing ${Math.min(8, filtered.length)} of ${filtered.length} customers`);
        };

        renderTable();
        if (search) search.addEventListener("input", renderTable);
        if (filter) filter.addEventListener("change", renderTable);

        const exportBtn = document.getElementById("exportBtn");
        if (exportBtn) exportBtn.onclick = () => (location.href = "/api/export");
    } catch (err) {
        console.error(err);
        alert(err.message);
    }
})();