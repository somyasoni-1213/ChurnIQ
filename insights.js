// Business Insights page logic

(async function () {
    const set = (id, v) => {
        const el = document.getElementById(id);
        if (el) el.textContent = v;
    };

    try {
        const [analytics, summary] = await Promise.all([
            API("/api/analytics"),
            API("/api/summary"),
        ]);

        // Live KPI cards
        set("insightChurnRate", summary.churn_rate + "%");
        set("insightRevenueLost", money(summary.revenue_at_risk));
        set("insightTopReason", summary.top_reason || "—");
        set("insightRetentionRate", summary.retention_rate + "%");

        // Monthly Churn Trend Line Chart
        const trend = analytics.monthly_trend || [];
        makeChart("trendChart", "line", trend.map((t) => t.month), [
            { label: "Active", data: trend.map((t) => t.active), borderColor: "#4f46e5", tension: 0.3 },
            { label: "Churned", data: trend.map((t) => t.churned), borderColor: "#e11d48", tension: 0.3 },
        ]);

        // Churn Reasons Doughnut
        const reasonColors = ["#4f46e5", "#e11d48", "#f59e0b", "#10b981", "#0ea5e9"];
        makeChart("reasonChart", "doughnut", analytics.reasons.map((r) => r.label), [
            { label: "Churn reasons", data: analytics.reasons.map((r) => r.count), backgroundColor: reasonColors },
        ]);

        const legend = document.getElementById("reasonLegend");
        if (legend) {
            legend.innerHTML = analytics.reasons
                .map((r) => `<p>${esc(r.label)}: <strong>${r.count}</strong></p>`)
                .join("") || `<p>No cancellations recorded.</p>`;
        }

        // Plan & Contract Bar Charts
        makeChart("planChart", "bar", analytics.plans.map((x) => x.label), [
            { label: "Total Customers", data: analytics.plans.map((x) => x.total), backgroundColor: "#818cf8" },
            { label: "Churned", data: analytics.plans.map((x) => x.churned), backgroundColor: "#e11d48" },
        ]);

        makeChart("contractChart", "bar", analytics.contracts.map((x) => x.label), [
            { label: "Total Customers", data: analytics.contracts.map((x) => x.total), backgroundColor: "#38bdf8" },
            { label: "Churned", data: analytics.contracts.map((x) => x.churned), backgroundColor: "#e11d48" },
        ]);

        // Key Business Insights bullets
        const list = document.getElementById("businessInsightList");
        if (list) {
            list.innerHTML = `
                <li>Overall churn rate is <strong>${summary.churn_rate}%</strong> (${summary.churned} of ${summary.total} customers).</li>
                <li><strong>${summary.high_risk}</strong> customers have a high churn score (70 or above).</li>
                <li>Monthly revenue lost to churn is <strong>${money(summary.revenue_at_risk)}</strong>; retention opportunity among at-risk active accounts is <strong>${money(summary.retention_opportunity)}/mo</strong>.</li>
                <li>Leading cancellation driver: <strong>${esc(summary.top_reason)}</strong>.</li>`;
        }

        const exportBtn = document.getElementById("exportInsights");
        if (exportBtn) exportBtn.onclick = () => (location.href = "/api/export");
    } catch (err) {
        console.error(err);
        alert(err.message);
    }
})();