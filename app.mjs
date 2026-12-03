import { createClient } from "@supabase/supabase-js";
import { calculateBalance, roundCurrency, todayDateString } from "./interest.mjs";
import { makeLoanCsvTemplate, parseLoanCsv } from "./loans-csv.mjs";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
const accountDialog = document.querySelector("#account-dialog");
const accountForm = document.querySelector("#account-form");
const detailsDialog = document.querySelector("#details-dialog");
const detailsContent = document.querySelector("#details-content");
const accountList = document.querySelector("#account-list");
const notice = document.querySelector("#notice");
const loginPanel = document.querySelector("#login-panel");
const setupPanel = document.querySelector("#setup-panel");
const appContent = document.querySelector("#app-content");
const loginNotice = document.querySelector("#login-notice");
const loginForm = document.querySelector("#login-form");
const importFile = document.querySelector("#import-file");
let supabase;
let loans = [];
let currentLoanId = null;
let noticeTimer;
let loadSequence = 0;

const currency = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const dateFormatter = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

function formatCurrency(value) {
  return currency.format(Number(value));
}

function formatDate(value) {
  return dateFormatter.format(new Date(`${value}T00:00:00.000Z`));
}

function showNotice(message) {
  window.clearTimeout(noticeTimer);
  notice.textContent = message;
  notice.hidden = false;
  noticeTimer = window.setTimeout(() => {
    notice.hidden = true;
  }, 7000);
}

function showLoginNotice(message) {
  loginNotice.textContent = message;
  loginNotice.hidden = false;
}

function describeError(error) {
  return error instanceof Error ? error.message : "An unexpected error occurred.";
}

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) {
    element.className = className;
  }
  if (text !== undefined) {
    element.textContent = text;
  }
  return element;
}

function interestAccount(loan) {
  return {
    principal: Number(loan.principal),
    annualRate: Number(loan.annual_rate),
    compounding: loan.compounding,
    startDate: loan.start_date,
    payments: (loan.payments ?? []).map((payment) => ({
      amount: Number(payment.amount),
      date: payment.payment_date,
    })),
  };
}

function loanBalance(loan, asOf = new Date()) {
  return calculateBalance(interestAccount(loan), asOf);
}

function setAuthenticatedView(session) {
  const authenticated = Boolean(session);
  loginPanel.hidden = authenticated;
  appContent.hidden = !authenticated;
  document.querySelector("#sign-out-button").hidden = !authenticated;
  document.querySelector("#template-button").hidden = !authenticated;
  document.querySelector("#import-button").hidden = !authenticated;
  if (!authenticated) {
    loadSequence += 1;
    loans = [];
    currentLoanId = null;
    accountDialog.close();
    detailsDialog.close();
    render();
  }
}

async function loadLoans() {
  const sequence = ++loadSequence;
  const { data, error } = await supabase
    .from("loans")
    .select("*, collateral_items(*), payments(*)")
    .order("created_at", { ascending: false });

  if (error) {
    throw error;
  }
  if (sequence !== loadSequence) {
    return;
  }
  loans = data ?? [];
  render();
  if (currentLoanId) {
    const loan = loans.find((item) => item.id === currentLoanId);
    if (loan && detailsDialog.open) {
      renderDetails(loan);
    } else if (detailsDialog.open) {
      detailsDialog.close();
    }
  }
}

function render() {
  const query = document.querySelector("#search-input").value.trim().toLocaleLowerCase();
  const visibleLoans = loans
    .filter((loan) => `${loan.borrower_name} ${loan.phone ?? ""}`.toLocaleLowerCase().includes(query))
    .sort((a, b) => a.borrower_name.localeCompare(b.borrower_name));
  const totalPrincipal = loans.reduce((total, loan) => total + Number(loan.principal), 0);
  const totalCollateral = loans.reduce((total, loan) => total
    + (loan.collateral_items ?? []).reduce((value, item) => value + Number(item.assessed_value), 0), 0);
  const totalOutstanding = loans.reduce((total, loan) => total + loanBalance(loan), 0);

  document.querySelector("#summary-count").textContent = String(loans.length);
  document.querySelector("#summary-principal").textContent = formatCurrency(totalPrincipal);
  document.querySelector("#summary-collateral").textContent = formatCurrency(totalCollateral);
  document.querySelector("#summary-outstanding").textContent = formatCurrency(totalOutstanding);
  accountList.replaceChildren(...visibleLoans.map(renderLoanCard));
  document.querySelector("#empty-state").hidden = loans.length > 0;
  document.querySelector("#no-results").hidden = loans.length === 0 || visibleLoans.length > 0;
}

function renderLoanCard(loan) {
  const card = makeElement("article", "account-card");
  card.tabIndex = 0;
  card.setAttribute("role", "button");
  card.setAttribute("aria-label", `Open loan for ${loan.borrower_name}`);
  card.addEventListener("click", () => openDetails(loan.id));
  card.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openDetails(loan.id);
    }
  });

  const top = makeElement("div", "account-card-top");
  top.append(makeElement("div", "avatar", loan.borrower_name.trim().charAt(0)));
  const identity = makeElement("div", "account-identity");
  identity.append(
    makeElement("h3", "", loan.borrower_name),
    makeElement("p", "", loan.phone || `${loan.annual_rate}% annual · ${loan.compounding} compounding`),
  );
  top.append(identity);

  const balance = makeElement("div", "account-balance");
  const outstanding = makeElement("div");
  outstanding.append(
    makeElement("span", "account-balance-label", "OUTSTANDING"),
    makeElement("strong", "", formatCurrency(loanBalance(loan))),
  );
  const principal = makeElement("div", "account-principal");
  principal.append(
    makeElement("span", "account-principal-label", "PRINCIPAL"),
    makeElement("strong", "", formatCurrency(loan.principal)),
  );
  balance.append(outstanding, principal);
  card.append(top, balance);
  return card;
}

function openLoanDialog() {
  accountForm.reset();
  accountForm.elements.startDate.value = todayDateString();
  accountForm.elements.startDate.max = todayDateString();
  accountForm.elements.valuationDate.value = todayDateString();
  accountForm.elements.valuationDate.max = todayDateString();
  accountDialog.showModal();
  accountForm.elements.name.focus();
}

function openDetails(loanId) {
  const loan = loans.find((item) => item.id === loanId);
  if (!loan) {
    return;
  }

  currentLoanId = loanId;
  renderDetails(loan);
  detailsDialog.showModal();
}

function collateralFormFields(prefix = "") {
  const fields = document.createElement("div");
  fields.className = "collateral-fields";
  fields.innerHTML = `
    <label class="field">
      <span>Item description</span>
      <input name="${prefix}itemType" type="text" maxlength="80" placeholder="For example, necklace" required />
    </label>
    <div class="field-row">
      <label class="field">
        <span>Gross weight (g)</span>
        <input name="${prefix}grossWeight" type="number" min="0.001" step="0.001" inputmode="decimal" required />
      </label>
      <label class="field">
        <span>Net gold weight (g)</span>
        <input name="${prefix}netWeight" type="number" min="0.001" step="0.001" inputmode="decimal" required />
      </label>
    </div>
    <div class="field-row">
      <label class="field">
        <span>Purity / karat</span>
        <input name="${prefix}purity" type="text" maxlength="40" placeholder="For example, 22K" required />
      </label>
      <label class="field">
        <span>Assessed value (₹)</span>
        <input name="${prefix}assessedValue" type="number" min="0.01" step="0.01" inputmode="decimal" required />
      </label>
    </div>
    <label class="field">
      <span>Valuation date</span>
      <input name="${prefix}valuationDate" type="date" max="${todayDateString()}" value="${todayDateString()}" required />
    </label>`;
  return fields;
}

function renderDetails(loan) {
  const balance = loanBalance(loan);
  const totalPayments = (loan.payments ?? []).reduce((total, payment) => total + Number(payment.amount), 0);
  const accruedInterest = Math.max(0, balance + totalPayments - Number(loan.principal));
  const assessedCollateral = (loan.collateral_items ?? [])
    .reduce((total, item) => total + Number(item.assessed_value), 0);
  const loanToValue = assessedCollateral > 0
    ? `${(Number(loan.principal) / assessedCollateral * 100).toFixed(1)}%`
    : "—";

  detailsContent.replaceChildren();
  const heading = makeElement("div", "dialog-heading");
  const title = makeElement("div");
  title.append(
    makeElement("p", "eyebrow", "LOAN DETAILS"),
    makeElement("h2", "", loan.borrower_name),
  );
  const closeButton = makeElement("button", "icon-button", "×");
  closeButton.type = "button";
  closeButton.setAttribute("aria-label", "Close");
  closeButton.addEventListener("click", () => detailsDialog.close());
  heading.append(title, closeButton);

  const metrics = makeElement("div", "detail-metrics");
  const outstanding = makeElement("div", "detail-metric primary");
  outstanding.append(
    makeElement("span", "", "Current outstanding"),
    makeElement("strong", "", formatCurrency(balance)),
  );
  const principal = makeElement("div", "detail-metric");
  principal.append(
    makeElement("span", "", "Original principal"),
    makeElement("strong", "", formatCurrency(loan.principal)),
  );
  const interest = makeElement("div", "detail-metric");
  interest.append(
    makeElement("span", "", "Interest accrued*"),
    makeElement("strong", "", formatCurrency(accruedInterest)),
  );
  const collateralValue = makeElement("div", "detail-metric");
  collateralValue.append(
    makeElement("span", "", "Assessed gold value"),
    makeElement("strong", "", formatCurrency(assessedCollateral)),
  );
  const ltv = makeElement("div", "detail-metric");
  ltv.append(
    makeElement("span", "", "Loan-to-value at recorded assessment"),
    makeElement("strong", "", loanToValue),
  );
  metrics.append(outstanding, principal, interest, collateralValue, ltv);

  const meta = makeElement("div", "detail-meta");
  meta.append(
    makeElement("span", "", `${loan.annual_rate}% annual interest`),
    makeElement("span", "", `${loan.compounding[0].toUpperCase()}${loan.compounding.slice(1)} compounding`),
    makeElement("span", "", `Since ${formatDate(loan.start_date)}`),
  );
  if (loan.phone) {
    meta.append(makeElement("span", "", loan.phone));
  }

  const collateralSection = makeElement("section", "payment-section");
  collateralSection.append(makeElement("h3", "", "Pledged gold"));
  const collateralList = makeElement("ul", "history-list");
  const items = loan.collateral_items ?? [];
  if (items.length === 0) {
    collateralList.append(makeElement("li", "history-empty", "No collateral recorded."));
  } else {
    for (const item of items) {
      const row = makeElement("li", "history-item collateral-item");
      const description = makeElement("span");
      description.append(
        makeElement("strong", "", item.item_type),
        makeElement("small", "", `${item.net_weight} g net · ${item.purity} · assessed ${formatDate(item.valuation_date)}`),
      );
      row.append(description, makeElement("strong", "", formatCurrency(item.assessed_value)));
      collateralList.append(row);
    }
  }
  collateralSection.append(collateralList);

  const addCollateralForm = document.createElement("form");
  addCollateralForm.className = "collateral-form";
  addCollateralForm.append(collateralFormFields("new"));
  const addCollateralButton = makeElement("button", "button button-quiet", "Add pledged item");
  addCollateralButton.type = "submit";
  addCollateralForm.append(addCollateralButton);
  addCollateralForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void addCollateral(loan.id, new FormData(addCollateralForm));
  });
  collateralSection.append(addCollateralForm);

  const paymentSection = makeElement("section", "payment-section");
  paymentSection.append(makeElement("h3", "", "Record a payment"));
  const paymentForm = makeElement("form", "payment-form");
  const amountLabel = makeElement("label", "field");
  amountLabel.append(makeElement("span", "", "Amount (₹)"));
  const amountInput = document.createElement("input");
  amountInput.name = "amount";
  amountInput.type = "number";
  amountInput.min = "0.01";
  amountInput.step = "0.01";
  amountInput.max = String(balance);
  amountInput.inputMode = "decimal";
  amountInput.required = true;
  amountLabel.append(amountInput);
  const dateLabel = makeElement("label", "field");
  dateLabel.append(makeElement("span", "", "Payment date"));
  const dateInput = document.createElement("input");
  dateInput.name = "date";
  dateInput.type = "date";
  dateInput.min = loan.start_date;
  dateInput.max = todayDateString();
  dateInput.value = todayDateString();
  dateInput.required = true;
  dateLabel.append(dateInput);
  const paymentButton = makeElement("button", "button button-primary", "Save payment");
  paymentButton.type = "submit";
  paymentForm.append(amountLabel, dateLabel, paymentButton);
  paymentForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void addPayment(loan.id, Number(amountInput.value), dateInput.value);
  });
  paymentSection.append(paymentForm);

  const historyTitle = makeElement("h3", "history-heading");
  const payments = loan.payments ?? [];
  historyTitle.append(
    makeElement("span", "", "Payment history"),
    makeElement("span", "", `${payments.length} ${payments.length === 1 ? "payment" : "payments"}`),
  );
  const history = makeElement("ul", "history-list");
  const sortedPayments = [...payments].sort((a, b) => b.payment_date.localeCompare(a.payment_date));
  if (sortedPayments.length === 0) {
    history.append(makeElement("li", "history-empty", "No payments recorded yet."));
  } else {
    for (const payment of sortedPayments) {
      const item = makeElement("li", "history-item");
      item.append(
        makeElement("span", "", formatDate(payment.payment_date)),
        makeElement("strong", "", `− ${formatCurrency(payment.amount)}`),
      );
      history.append(item);
    }
  }

  const footer = makeElement("div", "detail-footer");
  const deleteButton = makeElement("button", "button button-danger", "Delete loan");
  deleteButton.type = "button";
  deleteButton.addEventListener("click", () => void deleteLoan(loan.id));
  const doneButton = makeElement("button", "button button-quiet", "Done");
  doneButton.type = "button";
  doneButton.addEventListener("click", () => detailsDialog.close());
  footer.append(deleteButton, doneButton);

  detailsContent.append(heading, metrics, meta, collateralSection, paymentSection, historyTitle, history, footer);
  detailsContent.append(makeElement("p", "form-hint", "*Estimated using the selected compound frequency and actual elapsed days."));
}

function readCollateral(formData, prefix = "") {
  const grossWeight = Number(formData.get(`${prefix}grossWeight`));
  const netWeight = Number(formData.get(`${prefix}netWeight`));
  const itemType = String(formData.get(`${prefix}itemType`)).trim();
  const purity = String(formData.get(`${prefix}purity`)).trim();
  const assessedValue = Number(formData.get(`${prefix}assessedValue`));
  const valuationDate = String(formData.get(`${prefix}valuationDate`));

  if (
    !itemType || !purity || !Number.isFinite(grossWeight) || grossWeight <= 0
    || !Number.isFinite(netWeight) || netWeight <= 0 || netWeight > grossWeight
    || !Number.isFinite(assessedValue) || assessedValue <= 0
    || !valuationDate || valuationDate > todayDateString()
  ) {
    throw new Error("Check the gold details. Weights and assessed value must be positive, and net weight cannot exceed gross weight.");
  }

  return {
    item_type: itemType,
    gross_weight: grossWeight,
    net_weight: netWeight,
    purity,
    assessed_value: roundCurrency(assessedValue),
    valuation_date: valuationDate,
  };
}

async function addCollateral(loanId, formData) {
  let item;
  try {
    item = readCollateral(formData, "new");
  } catch (error) {
    showNotice(describeError(error));
    return;
  }
  const { error } = await supabase.from("collateral_items").insert({ ...item, loan_id: loanId });
  if (error) {
    console.error("Could not add pledged gold.", error);
    showNotice(`Could not add pledged gold: ${describeError(error)}`);
    return;
  }
  try {
    await loadLoans();
  } catch (error) {
    console.error("Pledged gold was saved but the ledger could not be refreshed.", error);
    showNotice("Pledged gold was saved, but the ledger could not be refreshed. Reload the page to see the latest records.");
    return;
  }
  showNotice("Pledged item added.");
}

async function addPayment(loanId, amount, date) {
  const loan = loans.find((item) => item.id === loanId);
  if (!loan || !Number.isFinite(amount) || amount <= 0 || !date) {
    showNotice("Enter a valid payment amount and date.");
    return;
  }
  if (date < loan.start_date || date > todayDateString()) {
    showNotice("Payment date must be between the loan start date and today.");
    return;
  }
  if (amount > loanBalance(loan, date)) {
    showNotice(`Payment cannot exceed the outstanding balance on that date (${formatCurrency(loanBalance(loan, date))}).`);
    return;
  }

  const { error } = await supabase.from("payments").insert({
    loan_id: loanId,
    amount: roundCurrency(amount),
    payment_date: date,
  });
  if (error) {
    console.error("Could not save payment.", error);
    showNotice(`Could not save payment: ${describeError(error)}`);
    return;
  }
  try {
    await loadLoans();
  } catch (loadError) {
    console.error("Payment was saved but the ledger could not be refreshed.", loadError);
    showNotice("Payment was saved, but the ledger could not be refreshed. Reload the page to see the latest balance.");
  }
}

async function deleteLoan(loanId) {
  const loan = loans.find((item) => item.id === loanId);
  if (!loan || !window.confirm(`Delete the loan for ${loan.borrower_name}, its collateral, and payment history? This cannot be undone.`)) {
    return;
  }
  const { error } = await supabase.from("loans").delete().eq("id", loanId);
  if (error) {
    console.error("Could not delete loan.", error);
    showNotice(`Could not delete loan: ${describeError(error)}`);
    return;
  }
  currentLoanId = null;
  detailsDialog.close();
  try {
    await loadLoans();
  } catch (loadError) {
    console.error("Loan was deleted but the ledger could not be refreshed.", loadError);
    showNotice("Loan was deleted, but the ledger could not be refreshed. Reload the page to see the latest records.");
  }
}

async function createLoanWithCollateral(loanData, collateralItems) {
  const { data: loan, error: loanError } = await supabase.from("loans").insert(loanData).select().single();
  if (loanError) {
    throw loanError;
  }

  const { error: collateralError } = await supabase.from("collateral_items").insert(
    collateralItems.map((item) => ({ ...item, loan_id: loan.id })),
  );
  if (collateralError) {
    const { error: rollbackError } = await supabase.from("loans").delete().eq("id", loan.id);
    if (rollbackError) {
      console.error("Could not roll back a loan after collateral insert failed.", rollbackError);
      throw new Error(`Collateral could not be saved, and the empty loan could not be removed: ${collateralError.message}`);
    }
    throw collateralError;
  }
  return loan;
}

function downloadCsv(filename, contents) {
  const blob = new Blob([contents], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

async function importCsv(file) {
  if (!file) {
    return;
  }
  let imported = 0;
  try {
    const rows = parseLoanCsv(await file.text());
    for (const row of rows) {
      try {
        await createLoanWithCollateral(row.loan, row.collateralItems);
        imported += 1;
      } catch (error) {
        console.error(`Could not import loan ${row.loanRef}.`, error);
        showNotice(`Imported ${imported} of ${rows.length} loans. Import stopped at ${row.loanRef}: ${describeError(error)}.`);
        if (imported > 0) {
          try {
            await loadLoans();
          } catch (loadError) {
            console.error("Imported loans could not be refreshed.", loadError);
            showNotice(`Imported ${imported} loans, but the ledger could not be refreshed. Reload the page to see them.`);
          }
        }
        return;
      }
    }
  } catch (error) {
    console.error("Could not import loan CSV.", error);
    showNotice(`CSV import failed: ${describeError(error)}`);
    return;
  }
  try {
    await loadLoans();
    showNotice(`Imported ${imported} ${imported === 1 ? "loan" : "loans"} successfully.`);
  } catch (error) {
    console.error("Loans were imported but the ledger could not be refreshed.", error);
    showNotice(`Imported ${imported} loans, but the ledger could not be refreshed. Reload the page to see them.`);
  }
}

accountForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(accountForm);
  const loan = {
    borrower_name: String(formData.get("name")).trim(),
    phone: String(formData.get("phone")).trim(),
    principal: roundCurrency(Number(formData.get("principal"))),
    annual_rate: Number(formData.get("annualRate")),
    compounding: String(formData.get("compounding")),
    start_date: String(formData.get("startDate")),
  };

  if (
    !loan.borrower_name || !Number.isFinite(loan.principal) || loan.principal <= 0
    || !Number.isFinite(loan.annual_rate) || loan.annual_rate < 0 || loan.annual_rate > 1000
    || !["monthly", "yearly"].includes(loan.compounding)
    || !loan.start_date || loan.start_date > todayDateString()
  ) {
    showNotice("Check the loan details. Principal must be positive, the rate must be 0–1000%, and the start date cannot be in the future.");
    return;
  }

  let collateral;
  try {
    collateral = readCollateral(formData);
  } catch (error) {
    showNotice(describeError(error));
    return;
  }
  try {
    await createLoanWithCollateral(loan, [collateral]);
  } catch (error) {
    console.error("Could not save loan.", error);
    showNotice(`Could not save loan: ${describeError(error)}`);
    return;
  }
  accountDialog.close();
  try {
    await loadLoans();
    showNotice("Loan saved.");
  } catch (error) {
    console.error("Loan was saved but the ledger could not be refreshed.", error);
    showNotice("Loan was saved, but the ledger could not be refreshed. Reload the page to see it.");
  }
});

document.querySelector("#add-account-button").addEventListener("click", openLoanDialog);
document.querySelector("#empty-add-button").addEventListener("click", openLoanDialog);
document.querySelector("#search-input").addEventListener("input", render);
document.querySelector("#template-button").addEventListener("click", () => {
  downloadCsv("byaj-khata-loans-template.csv", makeLoanCsvTemplate());
});
document.querySelector("#import-button").addEventListener("click", () => importFile.click());
importFile.addEventListener("change", async (event) => {
  await importCsv(event.target.files[0]);
  event.target.value = "";
});
document.querySelector("#sign-out-button").addEventListener("click", async () => {
  const { error } = await supabase.auth.signOut();
  if (error) {
    console.error("Could not sign out.", error);
    showNotice(`Could not sign out: ${describeError(error)}`);
  }
});
document.querySelectorAll("[data-close]").forEach((button) => {
  button.addEventListener("click", () => document.querySelector(`#${button.dataset.close}`).close());
});
for (const dialog of [accountDialog, detailsDialog]) {
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) {
      dialog.close();
    }
  });
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  loginNotice.hidden = true;
  const data = new FormData(loginForm);
  const { error } = await supabase.auth.signInWithPassword({
    email: String(data.get("email")).trim(),
    password: String(data.get("password")),
  });
  if (error) {
    console.error("Could not sign in.", error);
    showLoginNotice(`Sign-in failed: ${describeError(error)}`);
  }
});

if (!supabaseUrl || !supabaseAnonKey) {
  setupPanel.hidden = false;
  loginPanel.hidden = true;
  appContent.hidden = true;
} else {
  supabase = createClient(supabaseUrl, supabaseAnonKey);
  supabase.auth.onAuthStateChange((_event, session) => {
    setAuthenticatedView(session);
    if (session) {
      window.setTimeout(() => {
        if (appContent.hidden) {
          return;
        }
        void loadLoans().catch((error) => {
          console.error("Could not load loans.", error);
          showNotice(`Could not load loans: ${describeError(error)}`);
        });
      }, 0);
    }
  });
}
