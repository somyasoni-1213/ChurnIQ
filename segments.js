// Customer Segmentation page logic

(async function () {
    const $ = (id) => document.getElementById(id);
    const set = (id, v) => {
        if ($(id)) $(id).textContent = v;
    };

    try {
        const rows = await API("/api/segments");
        const counts = {};
        rows.forEach((r) => {
            counts[r.segment] = (counts[r.segment] || 0) + 1;
        });

        set("totalCustomers", rows.length);
        set("highValueCount", counts["High Value"] || 0);
        set("loyalCount", counts["Loyal"] || 0);
        set("atRiskCount", counts["At Risk"] || 0);

        set("cardHighValue", counts["High Value"] || 0);
        set("cardLoyal", counts["Loyal"] || 0);
        set("cardNew", counts["New"] || 0);
        set("cardAtRisk", counts["At Risk"] || 0);
        set("cardLowEngagement", counts["Low Engagement"] || 0);

        const labels = Object.keys(counts);
        const values = Object.values(counts);
        const palette = ["#4f46e5", "#10b981", "#f59e0b", "#e11d48", "#0ea5e9"];

        makeChart("segmentChart", "doughnut", labels, [
            { label: "Customers", data: values, backgroundColor: palette },
        ]);
        makeChart("comparisonChart", "bar", labels, [
            { label: "Customers", data: values, backgroundColor: palette },
        ]);

        if ($("chartLegend")) {
            $("chartLegend").innerHTML = labels
                .map((lbl, i) => {
                    const pct = rows.length ? ((counts[lbl] / rows.length) * 100).toFixed(1) : 0;
                    return `<div style="display:flex;justify-content:space-between;font-size:12px;margin:4px 0;">
                        <span><span style="color:${palette[i % palette.length]}">●</span> ${esc(lbl)}</span>
                        <strong>${counts[lbl]} (${pct}%)</strong>
                    </div>`;
                })
                .join("");
        }

        function renderTable() {
            const q = ($("searchSegment")?.value || "").trim().toLowerCase();
            const seg = ($("segmentFilter")?.value || "").trim().toLowerCase();

            document.querySelectorAll(".segment-card").forEach((card) => {
                card.classList.toggle("selected", seg && card.dataset.segment.toLowerCase() === seg);
            });

            const filtered = rows.filter((r) => {
                const matchText = !q || `${r.name} ${r.customerid}`.toLowerCase().includes(q);
                const matchSeg = !seg || r.segment.toLowerCase() === seg;
                return matchText && matchSeg;
            });

            $("segmentTableBody").innerHTML =
                filtered
                    .map(
                        (r) => `
                    <tr>
                        <td><strong>${esc(r.name)}</strong><br><small style="color:#94a3b8">${esc(r.customerid)}</small></td>
                        <td>${esc(r.plan)}</td>
                        <td>${money(r.charges)}</td>
                        <td>${r.tenure_months} mo</td>
                        <td>${riskBadge(r.risk)}</td>
                        <td><strong>${esc(r.segment)}</strong></td>
                    </tr>`
                    )
                    .join("") || `<tr><td colspan="6" style="text-align:center;color:#94a3b8;">No customers in this segment.</td></tr>`;

            set("segmentResultCount", `Showing ${filtered.length} of ${rows.length} customers`);
        }

        // Clickable segment cards
        document.querySelectorAll(".segment-card").forEach((card) => {
            card.addEventListener("click", () => {
                const current = $("segmentFilter").value;
                $("segmentFilter").value = current === card.dataset.segment ? "" : card.dataset.segment;
                renderTable();
            });
        });

        $("searchSegment")?.addEventListener("input", renderTable);
        $("segmentFilter")?.addEventListener("change", renderTable);
        $("clearFilter")?.addEventListener("click", () => {
            $("searchSegment").value = "";
            $("segmentFilter").value = "";
            renderTable();
        });
        $("exportBtn")?.addEventListener("click", () => (location.href = "/api/export"));

        renderTable();
    } catch (err) {
        console.error(err);
        alert(err.message);
    }
})();