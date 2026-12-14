// Churn Prediction page logic (calls Flask POST /api/predict trained on customers.csv)

(async function () {
    const form = document.getElementById("predictionForm");
    const emptyResult = document.getElementById("emptyResult");
    const predictionOutput = document.getElementById("predictionOutput");
    const riskFactors = document.getElementById("riskFactors");
    const recommendations = document.getElementById("recommendations");
    const loaderSelect = document.getElementById("loadCustomerSelect");

    let csvCustomers = [];

    // Populate dropdown with customers from customers.csv
    try {
        csvCustomers = await API("/api/customers");
        csvCustomers.forEach((c) => {
            const opt = document.createElement("option");
            opt.value = c.customerid;
            opt.textContent = `${c.name} (${c.customerid}) — ${c.plan} · ${c.risk} Risk`;
            loaderSelect.appendChild(opt);
        });
    } catch (err) {
        console.warn("Could not load customer list:", err);
    }

    loaderSelect?.addEventListener("change", () => {
        const c = csvCustomers.find((item) => item.customerid === loaderSelect.value);
        if (!c) return;
        document.getElementById("customerName").value = c.name;
        document.getElementById("tenure").value = c.tenure_months || 12;
        document.getElementById("charges").value = c.charges || 0;
        document.getElementById("plan").value = ["Basic", "Standard", "Premium"].includes(c.plan) ? c.plan : "Standard";
        document.getElementById("contract").value = c.contract_type === "Annual" ? "Yearly" : "Monthly";
        document.getElementById("support").value = Number(c.complaint_count || 0);
        document.getElementById("security").value = c.escalations === "Y" ? "No" : "Yes";
    });

    function displayPrediction(customer, result) {
        emptyResult.style.display = "none";
        predictionOutput.classList.add("show");

        document.getElementById("probability").textContent = result.score + "%";
        document.getElementById("resultName").textContent = customer.name;
        document.getElementById("riskLevel").textContent = result.risk;
        document.getElementById("resultTenure").textContent = customer.tenure + " Months";

        if (result.model_accuracy) {
            document.getElementById("modelMetaText").textContent =
                `Logistic Regression trained on customers.csv (${result.model_accuracy}% fit)`;
        }

        const colors = { High: "#e11d48", Medium: "#f59e0b", Low: "#059669" };
        const color = colors[result.risk] || "#059669";

        const riskCircle = document.getElementById("riskCircle");
        riskCircle.style.background = `conic-gradient(${color} ${result.score * 3.6}deg, #f1f5f9 0deg)`;

        const riskLabel = document.getElementById("riskLabel");
        riskLabel.textContent = result.risk.toUpperCase() + " RISK";
        riskLabel.style.background =
            result.risk === "High" ? "#fff1f2" : result.risk === "Medium" ? "#fff7ed" : "#ecfdf5";
        riskLabel.style.color = color;

        document.getElementById("resultDescription").textContent =
            result.risk === "High"
                ? "This customer shows strong churn signals and needs proactive retention outreach."
                : result.risk === "Medium"
                ? "This customer has moderate risk indicators. Monitor activity and offer support."
                : "This customer shows healthy retention signals.";

        // Risk Factors
        if (!result.factors.length) {
            riskFactors.innerHTML = `
                <div class="factor-item neutral">
                    <span>No major churn risk factors detected</span>
                    <strong>Low</strong>
                </div>`;
        } else {
            riskFactors.innerHTML = result.factors
                .map((f) => `<div class="factor-item"><span>${esc(f)}</span><strong>Risk Factor</strong></div>`)
                .join("");
        }

        // Retention Recommendations
        recommendations.innerHTML = `<ul>${result.recommendations.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>`;
    }

    form?.addEventListener("submit", async (event) => {
        event.preventDefault();

        const customer = {
            name: document.getElementById("customerName").value.trim(),
            tenure: Number(document.getElementById("tenure").value),
            charges: Number(document.getElementById("charges").value),
            plan: document.getElementById("plan").value,
            contract: document.getElementById("contract").value,
            payment: document.getElementById("payment").value,
            internet: document.getElementById("internet").value,
            support: Number(document.getElementById("support").value),
            security: document.getElementById("security").value,
        };

        if (!customer.name || customer.tenure < 0 || customer.charges < 0 || customer.support < 0) {
            alert("Please enter valid customer information.");
            return;
        }

        try {
            const result = await API("/api/predict", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(customer),
            });
            displayPrediction(customer, result);
        } catch (err) {
            alert(err.message);
        }
    });

    document.getElementById("resetBtn")?.addEventListener("click", () => {
        setTimeout(() => {
            predictionOutput.classList.remove("show");
            emptyResult.style.display = "block";
            riskFactors.innerHTML = `<div class="factor-placeholder">Run a prediction to view risk factors.</div>`;
            recommendations.innerHTML = `<p>Personalized suggestions will appear after customer analysis.</p>`;
        }, 0);
    });
})();