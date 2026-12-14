// Customer Management page logic (reads & updates customers.csv via Flask API)

(async function () {
    let allCustomers = [];
    const $ = (id) => document.getElementById(id);

    async function refreshData() {
        const [summary, list] = await Promise.all([
            API("/api/summary"),
            API("/api/customers"),
        ]);
        allCustomers = list;

        // Populate top KPI cards
        $("statTotal").textContent = summary.total.toLocaleString("en-IN");
        $("statActive").textContent = summary.active.toLocaleString("en-IN");
        $("statActivePct").textContent = `${summary.retention_rate}% of total customers`;
        $("statAtRisk").textContent = summary.at_risk_active.toLocaleString("en-IN");
        $("statChurned").textContent = summary.churned.toLocaleString("en-IN");
        $("statChurnedPct").textContent = `${summary.churn_rate}% of total customers`;

        renderTable();
    }

    function renderTable() {
        const q = ($("searchCustomer")?.value || "").trim().toLowerCase();
        const plan = ($("planFilter")?.value || "").toLowerCase();
        const status = ($("statusFilter")?.value || "").toLowerCase();
        const risk = ($("riskFilter")?.value || "").toLowerCase();

        const filtered = allCustomers.filter((c) => {
            const matchText = !q || `${c.name} ${c.customerid} ${c.state}`.toLowerCase().includes(q);
            const matchPlan = !plan || c.plan.toLowerCase() === plan;
            const matchStatus = !status || c.status.toLowerCase() === status;
            const matchRisk = !risk || c.risk.toLowerCase() === risk;
            return matchText && matchPlan && matchStatus && matchRisk;
        });

        $("customersTableBody").innerHTML =
            filtered
                .map(
                    (c) => `
                <tr>
                    <td><strong>${esc(c.name)}</strong><br><small style="color:#94a3b8">${esc(c.customerid)}</small></td>
                    <td>${esc(c.plan)} <small style="color:#94a3b8">(${esc(c.contract_type || "—")})</small></td>
                    <td>${money(c.charges)}</td>
                    <td>${c.tenure_months} mo</td>
                    <td>${riskBadge(c.risk)} <small>(${c.churn_score}%)</small></td>
                    <td>${statusBadge(c.status)}</td>
                    <td><button class="view-btn" data-id="${esc(c.customerid)}">View</button></td>
                </tr>`
                )
                .join("") || `<tr><td colspan="7" style="text-align:center;color:#94a3b8;">No matching customers found.</td></tr>`;

        $("resultCount").textContent = `Showing ${filtered.length} of ${allCustomers.length} customers`;
        document.querySelectorAll("[data-id]").forEach((btn) => {
            btn.onclick = () => showCustomer(btn.dataset.id);
        });
    }

    async function showCustomer(id) {
        const c = await API("/api/customer/" + encodeURIComponent(id));
        const hiddenKeys = new Set(["name", "id", "risk", "status", "plan", "charges", "tenure_months"]);

        $("customerDetails").innerHTML = `
            <h3>${esc(c.name)}</h3>
            <p style="margin:6px 0 12px;">${esc(c.customerid)} · ${riskBadge(c.risk)} · ${statusBadge(c.status)}</p>
            <div class="details-grid">
                ${Object.entries(c)
                    .filter(([k]) => !hiddenKeys.has(k))
                    .map(([k, v]) => `
                        <div class="detail-item">
                            <small>${esc(k.replaceAll("_", " "))}</small>
                            <strong>${esc(v !== "" ? v : "Not available")}</strong>
                        </div>`)
                    .join("")}
            </div>
            <div class="modal-actions">
                <button class="btn-outline" id="markActiveBtn">Mark Retained (Active)</button>
                <button class="btn-outline" id="markChurnedBtn">Mark Churned</button>
                <button class="btn-danger" id="deleteCustomerBtn">Delete Customer</button>
            </div>`;

        $("markActiveBtn").onclick = async () => {
            await API(`/api/customer/${encodeURIComponent(id)}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ churn_flag: 0, churn_score: 20 }),
            });
            $("customerModal").classList.remove("show");
            await refreshData();
        };

        $("markChurnedBtn").onclick = async () => {
            await API(`/api/customer/${encodeURIComponent(id)}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ churn_flag: 1, churn_score: 85, cancellation_reason: "Marked churned" }),
            });
            $("customerModal").classList.remove("show");
            await refreshData();
        };

        $("deleteCustomerBtn").onclick = async () => {
            if (!confirm(`Delete customer ${c.name} (${id}) from customers.csv?`)) return;
            await API(`/api/customer/${encodeURIComponent(id)}`, { method: "DELETE" });
            $("customerModal").classList.remove("show");
            await refreshData();
        };

        $("customerModal")?.classList.add("show");
    }

    try {
        await refreshData();

        ["searchCustomer", "planFilter", "statusFilter", "riskFilter"].forEach((id) => {
            $(id)?.addEventListener(id === "searchCustomer" ? "input" : "change", renderTable);
        });

        $("closeModal")?.addEventListener("click", () => $("customerModal").classList.remove("show"));
        $("addCustomerBtn")?.addEventListener("click", () => $("addModal").classList.add("show"));
        $("closeAddModal")?.addEventListener("click", () => $("addModal").classList.remove("show"));

        $("addCustomerForm")?.addEventListener("submit", async (e) => {
            e.preventDefault();
            const start = new Date();
            start.setMonth(start.getMonth() - Number($("newTenure").value || 0));

            const payload = {
                customerid: "CUST-" + String(Date.now()).slice(-5),
                customer_name: $("newName").value.trim(),
                plan_type: $("newPlan").value,
                contract_type: $("newContract").value,
                monthly_charges: Number($("newCharges").value),
                subscription_start_date: start.toISOString().slice(0, 10),
                churn_score: Number($("newScore").value || 25),
            };
            try {
                await API("/api/customers", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(payload),
                });
                $("addModal").classList.remove("show");
                e.target.reset();
                await refreshData();
            } catch (err) {
                alert(err.message);
            }
        });

        $("exportBtn")?.addEventListener("click", () => (location.href = "/api/export"));

        $("csvImportForm")?.addEventListener("submit", async (e) => {
            e.preventDefault();
            const file = $("csvImportFile").files[0];
            if (!file) return;
            const fd = new FormData();
            fd.append("file", file);
            try {
                const result = await API("/api/import", { method: "POST", body: fd });
                $("csvImportMessage").textContent = result.message;
                await refreshData();
            } catch (err) {
                $("csvImportMessage").textContent = err.message;
            }
        });
    } catch (err) {
        console.error(err);
        alert(err.message);
    }
})();