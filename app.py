"""ChurnIQ Flask backend using customers.csv as the single database."""

from datetime import datetime
from pathlib import Path
from flask import Flask, jsonify, request, send_from_directory
import pandas as pd

try:
    from sklearn.compose import ColumnTransformer
    from sklearn.impute import SimpleImputer
    from sklearn.linear_model import LogisticRegression
    from sklearn.metrics import accuracy_score
    from sklearn.pipeline import Pipeline
    from sklearn.preprocessing import OneHotEncoder, StandardScaler
    HAS_SKLEARN = True
except ImportError:
    HAS_SKLEARN = False


app = Flask(__name__)
BASE = Path(__file__).resolve().parent
CSV_PATH = BASE / "customers.csv" if (BASE / "customers.csv").exists() else BASE / "customer.csv"

REQUIRED = {"customerid", "customer_name", "plan_type", "monthly_charges", "churn_score", "churn_flag"}


def get_csv_path():
    """Return customers.csv if present, otherwise customer.csv."""
    if (BASE / "customers.csv").exists():
        return BASE / "customers.csv"
    if (BASE / "customer.csv").exists():
        return BASE / "customer.csv"
    return CSV_PATH


def load_data():
    """Load customers.csv (or customer.csv) and clean numeric/text columns."""
    path = get_csv_path()
    if not path.exists():
        raise FileNotFoundError("customers.csv (or customer.csv) is missing. Place it beside app.py.")
    df = pd.read_csv(path, dtype={"customerid": str})
    df.columns = [str(c).strip().lower() for c in df.columns]
    missing = REQUIRED - set(df.columns)
    if missing:
        raise ValueError("CSV is missing required columns: " + ", ".join(sorted(missing)))

    for col in ["monthly_charges", "cltv", "churn_score", "churn_flag", "csat_score", "complaint_count"]:
        if col in df:
            df[col] = pd.to_numeric(df[col], errors="coerce")

    df["churn_flag"] = df["churn_flag"].fillna(0).astype(int)
    df["churn_score"] = df["churn_score"].fillna(0)
    df["monthly_charges"] = df["monthly_charges"].fillna(0)
    df["cltv"] = df["cltv"].fillna(0) if "cltv" in df else 0
    return df.fillna("")


def calc_tenure_months(start_str, cancel_str=""):
    """Calculate customer tenure in months from start date to cancel date (or today)."""
    try:
        start = pd.to_datetime(start_str)
        if pd.isna(start):
            return 0
        end = pd.to_datetime(cancel_str) if str(cancel_str).strip() else pd.Timestamp.now()
        if pd.isna(end):
            end = pd.Timestamp.now()
        return max(0, int((end - start).days // 30))
    except Exception:
        return 0


def risk_level(score):
    score = float(score or 0)
    if score >= 70:
        return "High"
    if score >= 50:
        return "Medium"
    return "Low"


def enrich(df):
    """Add friendly computed fields (risk, status, tenure_months, etc.) for the UI."""
    rows = df.to_dict(orient="records")
    for r in rows:
        r["risk"] = risk_level(r.get("churn_score"))
        r["status"] = "Churned" if int(r.get("churn_flag", 0) or 0) == 1 else "Active"
        r["name"] = r.get("customer_name") or "Unknown"
        r["plan"] = r.get("plan_type") or "Unknown"
        r["charges"] = float(r.get("monthly_charges") or 0)
        r["id"] = r.get("customerid")
        r["tenure_months"] = calc_tenure_months(r.get("subscription_start_date"), r.get("cancellation_date"))
    return rows


def build_monthly_trend(df, months=12):
    """Build monthly active vs churned counts from subscription_start_date & cancellation_date."""
    if "subscription_start_date" not in df.columns:
        return []
    starts = pd.to_datetime(df["subscription_start_date"], errors="coerce")
    cancels = pd.to_datetime(df["cancellation_date"], errors="coerce") if "cancellation_date" in df.columns else pd.Series(pd.NaT, index=df.index)

    # Anchor timeline around latest date in CSV (or current month)
    valid_dates = pd.concat([starts.dropna(), cancels.dropna()])
    anchor = valid_dates.max() if not valid_dates.empty else pd.Timestamp.now()
    periods = pd.period_range(end=anchor.to_period("M"), periods=months, freq="M")

    trend = []
    for p in periods:
        month_end = p.to_timestamp(how="end")
        joined = int(((starts <= month_end) & starts.notna()).sum())
        churned = int(((cancels.dt.to_period("M") == p) & (df["churn_flag"] == 1)).sum())
        cum_churned = int(((cancels <= month_end) & (df["churn_flag"] == 1)).sum())
        active = max(0, joined - cum_churned)
        total = active + churned
        churn_rate = round((churned / total * 100), 1) if total else 0.0
        retention_rate = round(100.0 - churn_rate, 1) if total else 100.0
        trend.append({
            "month": p.strftime("%b %Y"),
            "active": active,
            "churned": churned,
            "total": total,
            "churn_rate": churn_rate,
            "retention_rate": retention_rate,
        })
    return trend


def train_csv_model(df):
    """Train a scikit-learn LogisticRegression model directly on customers.csv (if installed)."""
    if not HAS_SKLEARN:
        return None, None
    work = df.copy()
    work["tenure_months"] = [
        calc_tenure_months(r.get("subscription_start_date"), r.get("cancellation_date"))
        for _, r in work.iterrows()
    ]
    work["csat_score"] = pd.to_numeric(work.get("csat_score", 70), errors="coerce").fillna(70)
    work["complaint_count"] = pd.to_numeric(work.get("complaint_count", 0), errors="coerce").fillna(0)
    work["contract_type"] = work.get("contract_type", "Monthly").replace("", "Monthly")
    work["plan_type"] = work.get("plan_type", "Standard").replace("", "Standard")

    num_cols = ["monthly_charges", "tenure_months", "csat_score", "complaint_count"]
    cat_cols = ["plan_type", "contract_type"]
    y = work["churn_flag"].astype(int)
    if y.nunique() < 2:
        return None, None

    preprocessor = ColumnTransformer([
        ("num", Pipeline([("imp", SimpleImputer(strategy="median")), ("sc", StandardScaler())]), num_cols),
        ("cat", Pipeline([("imp", SimpleImputer(strategy="most_frequent")), ("ohe", OneHotEncoder(handle_unknown="ignore"))]), cat_cols),
    ])
    pipe = Pipeline([
        ("prep", preprocessor),
        ("clf", LogisticRegression(max_iter=500, class_weight="balanced", random_state=42)),
    ])
    pipe.fit(work[num_cols + cat_cols], y)
    acc = round(float(accuracy_score(y, pipe.predict(work[num_cols + cat_cols])) * 100), 1)
    return pipe, acc


# ---------------- PAGE ROUTES ----------------

@app.get("/")
def home():
    return send_from_directory(BASE, "index.html")


@app.get("/<path:filename>")
def static_files(filename):
    if filename.endswith((".html", ".css", ".js")):
        if (BASE / filename).is_file():
            return send_from_directory(BASE, filename)
        # Support singular/plural customer(s).html and customer(s).js
        alt = filename.replace("customers.", "customer.") if filename.startswith("customers.") else filename.replace("customer.", "customers.")
        if (BASE / alt).is_file():
            return send_from_directory(BASE, alt)
    return jsonify({"error": "Not found"}), 404


# ---------------- API ROUTES ----------------

@app.get("/api/customers")
def customers():
    rows = enrich(load_data())
    q = request.args.get("q", "").strip().lower()
    plan = request.args.get("plan", "").lower()
    status = request.args.get("status", "").lower()
    risk_filter = request.args.get("risk", "").lower()

    if q:
        rows = [
            r for r in rows
            if q in str(r.get("customerid", "")).lower()
            or q in str(r.get("name", "")).lower()
            or q in str(r.get("state", "")).lower()
        ]
    if plan and plan != "all":
        rows = [r for r in rows if str(r.get("plan", "")).lower() == plan]
    if status and status != "all":
        rows = [r for r in rows if str(r.get("status", "")).lower() == status]
    if risk_filter and risk_filter != "all":
        rows = [r for r in rows if str(r.get("risk", "")).lower() == risk_filter]
    return jsonify(rows)


@app.get("/api/customer/<customer_id>")
def customer_detail(customer_id):
    rows = enrich(load_data())
    for row in rows:
        if str(row.get("customerid")) == customer_id:
            return jsonify(row)
    return jsonify({"error": "Customer not found"}), 404


@app.patch("/api/customer/<customer_id>")
def update_customer(customer_id):
    """Update a customer's churn status or score directly in customers.csv."""
    data = request.get_json(silent=True) or {}
    df = load_data()
    mask = df["customerid"].astype(str) == str(customer_id)
    if not mask.any():
        return jsonify({"error": "Customer not found"}), 404

    if "churn_flag" in data:
        flag = int(data["churn_flag"])
        df.loc[mask, "churn_flag"] = flag
        if flag == 0:
            df.loc[mask, "cancellation_date"] = ""
            df.loc[mask, "cancellation_reason"] = ""
        elif not str(df.loc[mask, "cancellation_date"].iloc[0]).strip():
            df.loc[mask, "cancellation_date"] = datetime.now().strftime("%Y-%m-%d")

    if "churn_score" in data:
        df.loc[mask, "churn_score"] = max(0, min(100, float(data["churn_score"])))
    if "cancellation_reason" in data:
        df.loc[mask, "cancellation_reason"] = str(data["cancellation_reason"])

    df.to_csv(get_csv_path(), index=False)
    return jsonify({"message": "Customer updated in CSV."})


@app.delete("/api/customer/<customer_id>")
def delete_customer(customer_id):
    """Remove a customer record from CSV."""
    df = load_data()
    mask = df["customerid"].astype(str) == str(customer_id)
    if not mask.any():
        return jsonify({"error": "Customer not found"}), 404
    df = df[~mask]
    df.to_csv(get_csv_path(), index=False)
    return jsonify({"message": "Customer deleted from CSV."})


@app.get("/api/summary")
def summary():
    df = load_data()
    total = len(df)
    churned = int(df["churn_flag"].sum())
    active = total - churned
    rate = (churned / total * 100) if total else 0
    months = max(3, min(24, int(request.args.get("months", 6))))

    if "cancellation_reason" in df.columns:
        reasons_series = df.loc[df["churn_flag"] == 1, "cancellation_reason"].astype(str).str.strip()
        reasons_series = reasons_series[reasons_series != ""]
        top_reason = reasons_series.value_counts().index[0] if not reasons_series.empty else "No cancellations"
    else:
        top_reason = "No cancellations"

    high_risk_active = df[(df["churn_flag"] == 0) & (df["churn_score"] >= 50)]
    retention_opportunity = round(float(high_risk_active["monthly_charges"].sum()), 2)

    return jsonify({
        "total": total,
        "churned": churned,
        "active": active,
        "churn_rate": round(rate, 2),
        "retention_rate": round(100 - rate, 2),
        "high_risk": int((df["churn_score"] >= 70).sum()),
        "at_risk_active": int(len(high_risk_active)),
        "avg_charges": round(float(df["monthly_charges"].mean()), 2) if total else 0,
        "revenue_at_risk": round(float(df.loc[df["churn_flag"] == 1, "monthly_charges"].sum()), 2),
        "retention_opportunity": retention_opportunity,
        "top_reason": top_reason,
        "monthly_trend": build_monthly_trend(df, months=months),
    })


@app.get("/api/analytics")
def analytics():
    df = load_data()

    def grouped(col):
        if col not in df:
            return []
        grouped_df = df.groupby(col, dropna=False).agg(
            total=("customerid", "count"),
            churned=("churn_flag", "sum"),
        ).reset_index()
        return [
            {"label": str(r[col]) or "Unknown", "total": int(r.total), "churned": int(r.churned)}
            for _, r in grouped_df.iterrows()
        ]

    churned_df = df[df["churn_flag"] == 1]
    reasons = {}
    if "cancellation_reason" in churned_df:
        clean_reasons = churned_df["cancellation_reason"].astype(str).str.strip().replace("", "Unspecified")
        reasons = clean_reasons.value_counts().to_dict()

    return jsonify({
        "plans": grouped("plan_type"),
        "contracts": grouped("contract_type"),
        "reasons": [{"label": str(k), "count": int(v)} for k, v in reasons.items()],
        "monthly_trend": build_monthly_trend(df, months=12),
    })


@app.get("/api/segments")
def segments():
    rows = enrich(load_data())
    for r in rows:
        score = float(r.get("churn_score") or 0)
        cltv = float(r.get("cltv") or 0)
        csat = pd.to_numeric(r.get("csat_score"), errors="coerce")
        complaints = pd.to_numeric(r.get("complaint_count"), errors="coerce")
        tenure = int(r.get("tenure_months") or 0)

        if score >= 70 or r["status"] == "Churned":
            seg = "At Risk"
        elif cltv >= 1000:
            seg = "High Value"
        elif (not pd.isna(csat) and csat <= 40) or (not pd.isna(complaints) and complaints >= 2):
            seg = "Low Engagement"
        elif tenure <= 24:
            seg = "New"
        else:
            seg = "Loyal"

        r["segment"] = seg
        r["engagement"] = "Low" if score >= 70 else ("High" if score < 30 else "Medium")
    return jsonify(rows)


@app.post("/api/predict")
def predict():
    """Predict churn probability using scikit-learn trained on customers.csv + input factors."""
    data = request.get_json(silent=True) or {}
    name = str(data.get("name") or "Customer").strip() or "Customer"
    tenure = float(data["tenure"]) if data.get("tenure") not in (None, "") else 12.0
    charges = float(data["charges"]) if data.get("charges") not in (None, "") else 15.0
    plan = str(data.get("plan") or "Standard")
    contract = str(data.get("contract") or "Monthly")
    payment = str(data.get("payment") or "Credit Card")
    internet = str(data.get("internet") or "Fiber")
    support = int(float(data["support"])) if data.get("support") not in (None, "") else 0
    security = str(data.get("security") or "Yes")

    df = load_data()
    model, acc = train_csv_model(df)

    # 1. Base probability from scikit-learn model trained on customers.csv
    contract_mapped = "Annual" if contract in ("Yearly", "Two Year", "Annual") else "Monthly"
    csat_est = max(10, 85 - support * 12)
    ml_prob = 30.0
    if model is not None:
        sample = pd.DataFrame([{
            "monthly_charges": charges,
            "tenure_months": tenure,
            "csat_score": csat_est,
            "complaint_count": support,
            "plan_type": plan,
            "contract_type": contract_mapped,
        }])
        ml_prob = float(model.predict_proba(sample)[0, 1]) * 100

    # 2. Transparent rule adjustments for form-specific signals & edge cases
    adj = 0
    factors = []
    recommendations = []

    if tenure < 6:
        adj += 14
        factors.append("Short customer tenure (< 6 months)")
        recommendations.append("Offer a welcome benefit and guided onboarding check-in.")
    elif tenure < 12:
        adj += 7
        factors.append("Early-stage tenure (< 12 months)")

    if contract == "Monthly":
        adj += 14
        factors.append("Month-to-month contract")
        recommendations.append("Offer a 15% discount for switching to an Annual plan.")
    elif contract == "Two Year":
        adj -= 10

    if charges > 50:
        adj += 8
        factors.append("Higher monthly charges")
        recommendations.append("Highlight plan value or offer a tailored loyalty bundle.")

    if support >= 3:
        adj += 16
        factors.append(f"Frequent support calls ({support})")
        recommendations.append("Escalate open tickets to a senior support specialist.")
    elif support >= 1:
        adj += 5

    if payment == "Electronic Check":
        adj += 8
        factors.append("Electronic check payment friction")
        recommendations.append("Encourage switching to UPI or Autopay card billing.")

    if security == "No":
        adj += 7
        factors.append("Online security not enabled")
        recommendations.append("Share benefits of enabling account security features.")

    if internet == "Fiber" and support >= 2:
        adj += 4
        factors.append("High-tier Fiber user experiencing support issues")

    score = int(round(min(95, max(5, ml_prob * 0.65 + adj + 8))))
    risk = "High" if score >= 60 else ("Medium" if score >= 35 else "Low")

    if not recommendations:
        recommendations.append("Maintain service quality and run a periodic satisfaction check-in.")

    return jsonify({
        "name": name,
        "score": score,
        "risk": risk,
        "factors": factors,
        "recommendations": recommendations,
        "model_accuracy": acc,
    })


@app.get("/api/reports")
def reports():
    """Return period-filtered summary and monthly breakdown for reports.html."""
    df = load_data()
    period = request.args.get("period", "all")
    months_map = {"last3": 3, "last6": 6, "all": 12}
    trend = build_monthly_trend(df, months=months_map.get(period, 12))

    total = len(df)
    churned = int(df["churn_flag"].sum())
    active = total - churned
    rate = round((churned / total * 100), 2) if total else 0.0

    return jsonify({
        "summary": {
            "total": total,
            "active": active,
            "churned": churned,
            "churn_rate": rate,
            "retention_rate": round(100 - rate, 2),
        },
        "months": trend,
    })


@app.post("/api/customers")
def add_customer():
    data = request.get_json(silent=True) or {}
    df = load_data()
    required = ["customerid", "customer_name", "plan_type", "monthly_charges", "churn_score"]
    if any(data.get(k) in (None, "") for k in required):
        return jsonify({"error": "Customer ID, name, plan, monthly charges and churn score are required."}), 400
    if str(data["customerid"]) in set(df["customerid"].astype(str)):
        return jsonify({"error": "Customer ID already exists."}), 409

    if "email" in data and "email" not in df.columns:
        df["email"] = ""

    row = {c: data.get(c, "") for c in df.columns}
    row["churn_flag"] = int(float(data.get("churn_score", 0)) >= 70)
    pd.concat([df, pd.DataFrame([row])], ignore_index=True).to_csv(get_csv_path(), index=False)
    return jsonify({"message": "Customer added to CSV."}), 201


@app.post("/api/import")
def import_csv():
    file = request.files.get("file")
    if not file or not file.filename.lower().endswith(".csv"):
        return jsonify({"error": "Please select a CSV file."}), 400
    try:
        candidate = pd.read_csv(file, dtype={"customerid": str})
        candidate.columns = [str(c).strip().lower() for c in candidate.columns]
        missing = REQUIRED - set(candidate.columns)
        if missing:
            return jsonify({"error": "Missing columns: " + ", ".join(sorted(missing))}), 400
        candidate.to_csv(get_csv_path(), index=False)
        return jsonify({"message": f"Imported {len(candidate)} customer records successfully."})
    except Exception as exc:
        return jsonify({"error": f"Could not read CSV: {exc}"}), 400


@app.get("/api/export")
def export_csv():
    path = get_csv_path()
    return send_from_directory(path.parent, path.name, as_attachment=True, download_name="churniq_customers.csv")


@app.errorhandler(Exception)
def handle_api_error(exc):
    if request.path.startswith("/api/"):
        return jsonify({"error": str(exc)}), 500
    raise exc


if __name__ == "__main__":
    app.run(debug=True)