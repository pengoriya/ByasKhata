import { jsPDF } from "jspdf";
import { calculateBalance, calculateInterestEarned, roundCurrency, todayDateString } from "./interest.mjs";
import { makeLoanCsvTemplate, parseLoanCsv } from "./loans-csv.mjs";
import { groupLoansByConsumer, paginateConsumers } from "./consumers.mjs";
import { getDailyLending } from "./lending-activity.mjs";
import { closeLoanIfSettled } from "./loan-status.mjs";

const accountDialog = document.querySelector("#account-dialog");
const accountForm = document.querySelector("#account-form");
const detailsDialog = document.querySelector("#details-dialog");
const detailsContent = document.querySelector("#details-content");
const accountList = document.querySelector("#account-list");
const accountTableWrap = document.querySelector("#account-table-wrap");
const consumerDetailPage = document.querySelector("#consumer-detail-page");
const consumerSelect = document.querySelector("#consumer-select");
const dailyDate = document.querySelector("#daily-date");
const dailyList = document.querySelector("#daily-list");
const slipPhotoFiles = document.querySelector("#slip-photo-files");
const slipPhotoCamera = document.querySelector("#slip-photo-camera");
const slipPhotoQueue = document.querySelector("#slip-photo-queue");
const notice = document.querySelector("#notice");
const appContent = document.querySelector("#app-content");
const importFile = document.querySelector("#import-file");
const storageKey = "byaj-khata-loans-v1";
let loans = readStoredLoans();
let currentLoanId = null;
let currentConsumerPage = 1;
let noticeTimer;
let selectedSlipFiles = [];
let slipPhotoPreviewUrls = [];
const consumersPerPage = 25;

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
const dateTimeFormatter = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
});

function formatCurrency(value) {
  return currency.format(Number(value));
}

function formatDate(value) {
  return dateFormatter.format(new Date(`${value}T00:00:00.000Z`));
}

function formatDateTime(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Time unavailable" : dateTimeFormatter.format(date);
}

function readStoredLoans() {
  try {
    const saved = window.localStorage.getItem(storageKey);
    const parsed = saved ? JSON.parse(saved) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.error("Could not read the saved local ledger.", error);
    return [];
  }
}

function persistLoans() {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(loans));
    return true;
  } catch (error) {
    console.error("Could not save the local ledger.", error);
    showNotice("Could not save this record in browser storage. Check available storage space.");
    return false;
  }
}

async function readSlipPhoto(file) {
  if (!file || file.size === 0) {
    return null;
  }
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    throw new Error("Choose a JPEG, PNG, or WebP photo.");
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error("The slip photo must be smaller than 10 MB.");
  }

  const image = await createImageBitmap(file);
  try {
    if (image.width * image.height > 40_000_000) {
      throw new Error("The slip photo dimensions are too large.");
    }

    const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) {
      throw new Error("Could not process the slip photo in this browser.");
    }
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const photo = canvas.toDataURL("image/jpeg", 0.82);
    if (photo.length > 1_400_000) {
      throw new Error("The processed slip photo is too large. Choose a smaller image.");
    }
    return photo;
  } finally {
    image.close();
  }
}

async function readSlipPhotos(files) {
  const selectedFiles = Array.from(files ?? []).filter((file) => file.size > 0);
  if (selectedFiles.length === 0) {
    return [];
  }
  if (selectedFiles.length > 5) {
    throw new Error("Choose no more than 5 slip photos.");
  }

  const photos = [];
  let totalSize = 0;
  for (const file of selectedFiles) {
    const photo = await readSlipPhoto(file);
    if (!photo) {
      throw new Error("One of the selected slip photos is empty.");
    }
    totalSize += photo.length;
    if (totalSize > 3 * 1024 * 1024) {
      throw new Error("The resized slip photos together must be smaller than 3 MB.");
    }
    photos.push(photo);
  }
  return photos;
}

function appendSlipPhotos(container, photos) {
  const validPhotos = (Array.isArray(photos) ? photos : [photos])
    .filter((photo) => photo?.startsWith("data:image/jpeg;base64,"));
  if (validPhotos.length === 0) {
    container.append(makeElement("p", "record-empty", "No slip photo uploaded."));
    return;
  }
  const gallery = makeElement("div", "slip-photo-gallery");
  validPhotos.forEach((photo, index) => {
    const image = makeElement("img", "slip-photo");
    image.src = photo;
    image.alt = `Consumer loan slip photo ${index + 1}`;
    const link = makeElement("a", "slip-photo-link", `Open photo ${index + 1}`);
    link.href = photo;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    const item = makeElement("div", "slip-photo-item");
    item.append(image, link);
    gallery.append(item);
  });
  container.append(gallery);
}

function renderSlipPhotoQueue() {
  for (const url of slipPhotoPreviewUrls) {
    URL.revokeObjectURL(url);
  }
  slipPhotoPreviewUrls = [];
  slipPhotoQueue.replaceChildren();

  selectedSlipFiles.forEach((file, index) => {
    const url = URL.createObjectURL(file);
    slipPhotoPreviewUrls.push(url);
    const item = makeElement("div", "slip-photo-queue-item");
    const preview = makeElement("img", "slip-photo-queue-preview");
    preview.src = url;
    preview.alt = `Selected slip photo ${index + 1}`;
    const name = makeElement("span", "slip-photo-queue-name", file.name || `Photo ${index + 1}`);
    const remove = makeElement("button", "button button-quiet slip-photo-remove", "Remove");
    remove.type = "button";
    remove.setAttribute("aria-label", `Remove slip photo ${index + 1}`);
    remove.addEventListener("click", () => {
      selectedSlipFiles.splice(index, 1);
      renderSlipPhotoQueue();
    });
    item.append(preview, name, remove);
    slipPhotoQueue.append(item);
  });
  if (selectedSlipFiles.length > 0) {
    slipPhotoQueue.prepend(makeElement("p", "slip-photo-count", `${selectedSlipFiles.length} of 5 photos selected`));
  }
}

function addSlipPhotoFiles(files) {
  const additions = Array.from(files ?? []).filter((file) => file.size > 0);
  if (selectedSlipFiles.length + additions.length > 5) {
    showNotice("You can add up to 5 slip photos. Remove a photo before adding more.");
    return;
  }
  selectedSlipFiles.push(...additions);
  renderSlipPhotoQueue();
}

function showNotice(message) {
  window.clearTimeout(noticeTimer);
  notice.textContent = message;
  notice.hidden = false;
  noticeTimer = window.setTimeout(() => {
    notice.hidden = true;
  }, 7000);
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
  const requestedDate = typeof asOf === "string" ? asOf : asOf.toISOString().slice(0, 10);
  const effectiveAsOf = loan.closed_date && loan.closed_date < requestedDate ? loan.closed_date : asOf;
  return calculateBalance(interestAccount(loan), effectiveAsOf);
}

function loanInterestEarned(loan, asOf = new Date()) {
  const requestedDate = typeof asOf === "string" ? asOf : asOf.toISOString().slice(0, 10);
  const effectiveAsOf = loan.closed_date && loan.closed_date < requestedDate ? loan.closed_date : asOf;
  return calculateInterestEarned(interestAccount(loan), effectiveAsOf);
}

async function loadLoans() {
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
  const visibleConsumers = groupLoansByConsumer(loans)
    .filter((consumer) => `${consumer.borrower_name} ${consumer.phone}`.toLocaleLowerCase().includes(query))
    .sort((a, b) => a.borrower_name.localeCompare(b.borrower_name));
  const totalPrincipal = loans.reduce((total, loan) => total + Number(loan.principal), 0);
  const totalCollateral = loans.reduce((total, loan) => total
    + (loan.collateral_items ?? []).reduce((value, item) => value + Number(item.assessed_value), 0), 0);
  const totalOutstanding = loans.reduce((total, loan) => total + loanBalance(loan), 0);
  const totalInterestEarned = loans.reduce((total, loan) => total + loanInterestEarned(loan), 0);

  document.querySelector("#summary-count").textContent = String(loans.length);
  document.querySelector("#summary-principal").textContent = formatCurrency(totalPrincipal);
  document.querySelector("#summary-collateral").textContent = formatCurrency(totalCollateral);
  document.querySelector("#summary-outstanding").textContent = formatCurrency(totalOutstanding);
  document.querySelector("#summary-interest").textContent = formatCurrency(totalInterestEarned);
  const page = paginateConsumers(visibleConsumers, currentConsumerPage, consumersPerPage);
  currentConsumerPage = page.page;
  accountList.replaceChildren(...page.items.map(renderConsumerRow));
  accountTableWrap.hidden = visibleConsumers.length === 0;
  const pagination = document.querySelector("#consumer-pagination");
  pagination.hidden = visibleConsumers.length <= consumersPerPage;
  document.querySelector("#pagination-summary").textContent = visibleConsumers.length
    ? `Showing ${page.startIndex + 1}–${Math.min(page.startIndex + consumersPerPage, visibleConsumers.length)} of ${visibleConsumers.length} consumers`
    : "No consumers";
  document.querySelector("#page-indicator").textContent = `Page ${currentConsumerPage} of ${Math.max(page.pageCount, 1)}`;
  document.querySelector("#page-previous").disabled = currentConsumerPage === 1;
  document.querySelector("#page-next").disabled = currentConsumerPage >= page.pageCount;
  renderDailyActivity();
  document.querySelector("#empty-state").hidden = loans.length > 0;
  document.querySelector("#no-results").hidden = loans.length === 0 || visibleConsumers.length > 0;
  renderConsumerDetailPage();
}

function renderConsumerRow(consumer) {
  const row = document.createElement("tr");
  const identity = makeElement("td", "consumer-table-identity");
  identity.append(
    makeElement("strong", "", consumer.borrower_name),
    makeElement("span", "", consumer.phone || "No phone number"),
  );
  const principal = consumer.loans.reduce((total, loan) => total + Number(loan.principal), 0);
  const outstanding = consumer.loans.reduce((total, loan) => total + loanBalance(loan), 0);
  const amount = makeElement("td", "consumer-table-amount");
  amount.append(
    makeElement("span", "", `Principal ${formatCurrency(principal)}`),
    makeElement("strong", "", `Outstanding ${formatCurrency(outstanding)}`),
  );
  const count = makeElement("td", "", `${consumer.loans.length} ${consumer.loans.length === 1 ? "loan" : "loans"}`);
  const action = document.createElement("td");
  const viewLink = makeElement("a", "button button-quiet table-view-button", "View");
  viewLink.href = `./?consumer=${encodeURIComponent(consumer.key)}`;
  viewLink.setAttribute("aria-label", `View all loans for ${consumer.borrower_name}`);
  action.append(viewLink);
  row.append(identity, amount, count, action);
  return row;
}

function renderConsumerDetailPage() {
  const requestedKey = new URLSearchParams(window.location.search).get("consumer");
  const consumer = requestedKey
    ? groupLoansByConsumer(loans).find((item) => item.key === requestedKey)
    : null;
  appContent.hidden = Boolean(consumer);
  consumerDetailPage.hidden = !consumer;
  if (!consumer) {
    consumerDetailPage.replaceChildren();
    return;
  }

  const heading = makeElement("div", "consumer-page-heading");
  const title = document.createElement("div");
  const backLink = makeElement("a", "back-link", "← Back to consumers");
  backLink.href = "./";
  title.append(
    backLink,
    makeElement("p", "eyebrow", "CONSUMER RECORD"),
    makeElement("h1", "", consumer.borrower_name),
    makeElement("p", "consumer-page-phone", consumer.phone || "No phone number recorded"),
  );
  const actions = makeElement("div", "consumer-page-actions");
  const pdfButton = makeElement("button", "button button-primary", "Download PDF");
  pdfButton.type = "button";
  pdfButton.addEventListener("click", () => downloadConsumerPdf(consumer));
  actions.append(pdfButton);
  heading.append(title, actions);

  const principalTotal = consumer.loans.reduce((total, loan) => total + Number(loan.principal), 0);
  const outstandingTotal = consumer.loans.reduce((total, loan) => total + loanBalance(loan), 0);
  const summary = makeElement("div", "consumer-page-summary");
  for (const [label, value] of [
    ["Loans", String(consumer.loans.length)],
    ["Total principal", formatCurrency(principalTotal)],
    ["Total outstanding", formatCurrency(outstandingTotal)],
  ]) {
    const metric = makeElement("article", "consumer-summary-card");
    metric.append(makeElement("span", "", label), makeElement("strong", "", value));
    summary.append(metric);
  }

  const loansHeading = makeElement("div", "consumer-loans-heading");
  loansHeading.append(
    makeElement("div", "eyebrow", "FULL HISTORY"),
    makeElement("h2", "", "Loan records"),
  );
  const loanRecords = makeElement("div", "consumer-record-list");
  const sortedLoans = consumer.loans.slice().sort((a, b) => b.start_date.localeCompare(a.start_date));
  sortedLoans.forEach((loan, index) => {
    const record = makeElement("article", "consumer-record");
    const recordHeading = makeElement("div", "consumer-record-heading");
    recordHeading.append(
      makeElement("h3", "", `Loan ${sortedLoans.length - index}`),
      makeElement("span", loan.closed_date ? "loan-status" : "loan-status loan-status-active",
        loan.closed_date ? `Closed ${formatDate(loan.closed_date)}` : "Active"),
    );
    const facts = makeElement("dl", "consumer-record-facts");
    const values = [
      ["Loan date", formatDate(loan.start_date)],
      ["Closed date", loan.closed_date ? formatDate(loan.closed_date) : "Not closed"],
      ["Recorded", formatDateTime(loan.created_at)],
      ["Principal", formatCurrency(loan.principal)],
      ["Current outstanding", formatCurrency(loanBalance(loan))],
      ["Interest earned", formatCurrency(loanInterestEarned(loan))],
      ["Annual rate", `${loan.annual_rate}%`],
      ["Compounding", loan.compounding],
    ];
    for (const [label, value] of values) {
      const fact = makeElement("div", "consumer-record-fact");
      fact.append(makeElement("dt", "", label), makeElement("dd", "", value));
      facts.append(fact);
    }

    const slipSection = makeElement("section", "consumer-record-section");
    slipSection.append(makeElement("h4", "", "Consumer slip"));
    appendSlipPhotos(slipSection, loan.slip_photos ?? loan.slip_photo);

    const collateralSection = makeElement("section", "consumer-record-section");
    collateralSection.append(makeElement("h4", "", "Collateral"));
    const collateralItems = loan.collateral_items ?? [];
    if (collateralItems.length === 0) {
      collateralSection.append(makeElement("p", "record-empty", "No collateral recorded."));
    } else {
      const collateralList = makeElement("ul", "record-list");
      for (const item of collateralItems) {
        collateralList.append(makeElement(
          "li",
          "",
          `${item.item_type} · ${item.gross_weight} g gross / ${item.net_weight} g net · ${item.purity} · ${formatCurrency(item.assessed_value)} · valued ${formatDate(item.valuation_date)}`,
        ));
      }
      collateralSection.append(collateralList);
    }

    const paymentSection = makeElement("section", "consumer-record-section");
    paymentSection.append(makeElement("h4", "", "Payments"));
    const payments = (loan.payments ?? []).slice().sort((a, b) => b.payment_date.localeCompare(a.payment_date));
    if (payments.length === 0) {
      paymentSection.append(makeElement("p", "record-empty", "No payments recorded."));
    } else {
      const paymentList = makeElement("ul", "record-list");
      for (const payment of payments) {
        paymentList.append(makeElement("li", "", `${formatDate(payment.payment_date)} · ${formatCurrency(payment.amount)}`));
      }
      paymentSection.append(paymentList);
    }

    const manageButton = makeElement("button", "button button-quiet", "View loan details");
    manageButton.type = "button";
    manageButton.addEventListener("click", () => openDetails(loan.id));
    record.append(recordHeading, facts, slipSection, collateralSection, paymentSection, manageButton);
    loanRecords.append(record);
  });

  consumerDetailPage.replaceChildren(heading, summary, loansHeading, loanRecords);
}

function renderDailyActivity() {
  const date = dailyDate.value;
  const daily = getDailyLending(loans, date);
  document.querySelector("#daily-principal").textContent = formatCurrency(daily.totalPrincipal);
  document.querySelector("#daily-count").textContent = `${daily.loans.length} ${daily.loans.length === 1 ? "loan" : "loans"}`;

  const entries = daily.loans
    .slice()
    .sort((a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? ""))
    .map((loan) => {
      const entry = makeElement("button", "daily-entry");
      entry.type = "button";
      entry.setAttribute("aria-label", `Open ${loan.borrower_name} loan for ${formatCurrency(loan.principal)}`);
      const person = makeElement("span", "daily-entry-person");
      person.append(
        makeElement("strong", "", loan.borrower_name),
        makeElement("small", "", `Recorded ${formatDateTime(loan.created_at)}`),
      );
      const principal = makeElement("span", "daily-entry-value");
      principal.append(
        makeElement("small", "", "PRINCIPAL ISSUED"),
        makeElement("strong", "", formatCurrency(loan.principal)),
      );
      const interest = makeElement("span", "daily-entry-value");
      interest.append(
        makeElement("small", "", "INTEREST EARNED TO DATE"),
        makeElement("strong", "", formatCurrency(loanInterestEarned(loan))),
      );
      entry.append(person, principal, interest);
      entry.addEventListener("click", () => openDetails(loan.id));
      return entry;
    });

  dailyList.replaceChildren(...entries);
  document.querySelector("#daily-empty").hidden = daily.loans.length > 0;
}

function pdfText(pdf, value, y, { size = 10, bold = false } = {}) {
  const lines = pdf.splitTextToSize(String(value), 180);
  const lineHeight = size * 0.45 + 1.5;
  const height = lines.length * lineHeight;
  if (y + height > 280) {
    pdf.addPage();
    y = 18;
  }
  pdf.setFont("helvetica", bold ? "bold" : "normal");
  pdf.setFontSize(size);
  pdf.text(lines, 15, y);
  return y + height;
}

function pdfMoney(value) {
  return `INR ${Number(value).toFixed(2)}`;
}

function downloadConsumerPdf(consumer) {
  const pdf = new jsPDF();
  const generatedAt = new Date();
  const sortedLoans = consumer.loans.slice().sort((a, b) => a.start_date.localeCompare(b.start_date));
  const principalTotal = sortedLoans.reduce((sum, loan) => sum + Number(loan.principal), 0);
  const outstandingTotal = sortedLoans.reduce((sum, loan) => sum + loanBalance(loan), 0);
  const interestTotal = sortedLoans.reduce((sum, loan) => sum + loanInterestEarned(loan), 0);
  let y = pdfText(pdf, "BYAJ KHATA - CONSUMER STATEMENT", 18, { size: 16, bold: true });
  y = pdfText(pdf, `Generated: ${generatedAt.toLocaleString("en-IN")}`, y + 3);
  y = pdfText(pdf, `Consumer: ${consumer.borrower_name}`, y + 2, { size: 12, bold: true });
  if (consumer.phone) {
    y = pdfText(pdf, `Phone: ${consumer.phone}`, y);
  }
  y = pdfText(pdf, `Loans: ${sortedLoans.length}`, y);
  y = pdfText(pdf, `Total principal: ${pdfMoney(principalTotal)}`, y);
  y = pdfText(pdf, `Interest earned to date: ${pdfMoney(interestTotal)}`, y);
  y = pdfText(pdf, `Total outstanding: ${pdfMoney(outstandingTotal)}`, y + 1);

  sortedLoans.forEach((loan, index) => {
    y = pdfText(pdf, `LOAN ${index + 1}`, y + 5, { size: 12, bold: true });
    y = pdfText(pdf, `Loan date: ${formatDate(loan.start_date)} | Recorded: ${formatDateTime(loan.created_at)}`, y);
    y = pdfText(pdf, `Principal: ${pdfMoney(loan.principal)} | Annual rate: ${loan.annual_rate}% | Compounding: ${loan.compounding}`, y);
    y = pdfText(pdf, `Interest earned: ${pdfMoney(loanInterestEarned(loan))} | Outstanding: ${pdfMoney(loanBalance(loan))}`, y);
    if (loan.closed_date) {
      y = pdfText(pdf, `Status: Paid in full on ${formatDate(loan.closed_date)}`, y);
    }
    y = pdfText(pdf, "Security:", y + 2, { bold: true });
    if ((loan.collateral_items ?? []).length === 0) {
      y = pdfText(pdf, "No security recorded.", y);
    } else {
      for (const item of loan.collateral_items) {
        y = pdfText(pdf, `${item.item_type} | ${item.gross_weight} g gross, ${item.net_weight} g net | ${item.purity} | Assessed ${pdfMoney(item.assessed_value)} | Valued ${formatDate(item.valuation_date)}`, y);
      }
    }
    y = pdfText(pdf, "Payments:", y + 2, { bold: true });
    if ((loan.payments ?? []).length === 0) {
      y = pdfText(pdf, "No payments recorded.", y);
    } else {
      for (const payment of loan.payments.slice().sort((a, b) => a.payment_date.localeCompare(b.payment_date))) {
        const recorded = payment.created_at ? ` | Recorded ${formatDateTime(payment.created_at)}` : "";
        y = pdfText(pdf, `${formatDate(payment.payment_date)}${recorded} | ${pdfMoney(payment.amount)}`, y);
      }
    }
  });

  const safeName = consumer.borrower_name.toLocaleLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  pdf.save(`${safeName || "consumer"}-statement.pdf`);
}

function openLoanDialog() {
  accountForm.reset();
  selectedSlipFiles = [];
  renderSlipPhotoQueue();
  const newConsumerOption = makeElement("option", "", "New consumer");
  newConsumerOption.value = "";
  consumerSelect.replaceChildren(newConsumerOption);
  for (const consumer of groupLoansByConsumer(loans).sort((a, b) => a.borrower_name.localeCompare(b.borrower_name))) {
    const option = makeElement("option", "", consumer.phone
      ? `${consumer.borrower_name} · ${consumer.phone}`
      : consumer.borrower_name);
    option.value = consumer.key;
    consumerSelect.append(option);
  }
  accountForm.elements.name.readOnly = false;
  accountForm.elements.phone.readOnly = false;
  consumerSelect.value = "";
  accountForm.elements.startDate.value = todayDateString();
  accountForm.elements.startDate.max = todayDateString();
  accountForm.elements.valuationDate.value = todayDateString();
  accountForm.elements.valuationDate.max = todayDateString();
  accountDialog.showModal();
  accountForm.elements.name.focus();
}

consumerSelect.addEventListener("change", () => {
  const consumer = groupLoansByConsumer(loans).find((item) => item.key === consumerSelect.value);
  const nameInput = accountForm.elements.name;
  const phoneInput = accountForm.elements.phone;
  nameInput.value = consumer?.borrower_name ?? "";
  phoneInput.value = consumer?.phone ?? "";
  nameInput.readOnly = Boolean(consumer);
  phoneInput.readOnly = Boolean(consumer);
});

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
  const accruedInterest = loanInterestEarned(loan);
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
  if (loan.closed_date) {
    meta.append(makeElement("span", "loan-status", `Paid in full ${formatDate(loan.closed_date)}`));
  }

  const slipSection = makeElement("section", "payment-section");
  slipSection.append(makeElement("h3", "", "Consumer slip"));
  appendSlipPhotos(slipSection, loan.slip_photos ?? loan.slip_photo);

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
  addCollateralForm.hidden = Boolean(loan.closed_date);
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
  paymentSection.append(makeElement("h3", "", loan.closed_date ? "Loan settled" : "Record a payment"));
  if (loan.closed_date) {
    paymentSection.append(makeElement("p", "settled-message", `Paid in full on ${formatDate(loan.closed_date)}. This consumer record and loan history are retained.`));
  }
  const paymentForm = makeElement("form", "payment-form");
  paymentForm.hidden = Boolean(loan.closed_date);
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
  deleteButton.hidden = Boolean(loan.closed_date);
  deleteButton.addEventListener("click", () => void deleteLoan(loan.id));
  const doneButton = makeElement("button", "button button-quiet", "Done");
  doneButton.type = "button";
  doneButton.addEventListener("click", () => detailsDialog.close());
  footer.append(deleteButton, doneButton);

  detailsContent.append(heading, metrics, meta, slipSection, collateralSection, paymentSection, historyTitle, history, footer);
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
  const loan = loans.find((entry) => entry.id === loanId);
  if (!loan || loan.closed_date) {
    showNotice("This loan is closed and cannot accept new security.");
    return;
  }
  loan.collateral_items.push({ ...item, id: crypto.randomUUID(), loan_id: loanId });
  loan.collateral_items.at(-1).created_at = new Date().toISOString();
  persistLoans();
  render();
  renderDetails(loan);
  showNotice("Pledged item added.");
}

async function addPayment(loanId, amount, date) {
  const loan = loans.find((item) => item.id === loanId);
  if (loan?.closed_date) {
    showNotice("This loan is already paid in full.");
    return;
  }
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

  loan.payments.push({
    id: crypto.randomUUID(),
    loan_id: loanId,
    amount: roundCurrency(amount),
    payment_date: date,
    created_at: new Date().toISOString(),
  });
  const closedAt = new Date().toISOString();
  const closed = closeLoanIfSettled(loan, loanBalance(loan, date), date, closedAt);
  persistLoans();
  render();
  renderDetails(loan);
  showNotice(closed ? "Payment recorded. Loan paid in full and closed; consumer history retained." : "Payment recorded.");
}

async function deleteLoan(loanId) {
  const loan = loans.find((item) => item.id === loanId);
  if (!loan || !window.confirm(`Delete the loan for ${loan.borrower_name}, its collateral, and payment history? This cannot be undone.`)) {
    return;
  }
  loans = loans.filter((entry) => entry.id !== loanId);
  persistLoans();
  currentLoanId = null;
  detailsDialog.close();
  render();
}

async function createLoanWithCollateral(loanData, collateralItems) {
  const recordedAt = new Date().toISOString();
  const loan = {
    ...loanData,
    id: crypto.randomUUID(),
    created_at: recordedAt,
    collateral_items: collateralItems.map((item) => ({
      ...item,
      id: crypto.randomUUID(),
      created_at: recordedAt,
    })),
    payments: [],
  };
  loans.push(loan);
  if (!persistLoans()) {
    loans.pop();
    throw new Error("The loan could not be saved in browser storage.");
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

  let slipPhotos;
  try {
    slipPhotos = await readSlipPhotos(selectedSlipFiles);
  } catch (error) {
    showNotice(describeError(error));
    return;
  }

  try {
    await createLoanWithCollateral({ ...loan, slip_photos: slipPhotos }, [collateral]);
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

document.querySelector("#choose-slip-photos").addEventListener("click", () => slipPhotoFiles.click());
document.querySelector("#capture-slip-photo").addEventListener("click", () => slipPhotoCamera.click());
for (const input of [slipPhotoFiles, slipPhotoCamera]) {
  input.addEventListener("change", () => {
    addSlipPhotoFiles(input.files);
    input.value = "";
  });
}

document.querySelector("#add-account-button").addEventListener("click", openLoanDialog);
document.querySelector("#empty-add-button").addEventListener("click", openLoanDialog);
document.querySelector("#search-input").addEventListener("input", () => {
  currentConsumerPage = 1;
  render();
});
document.querySelector("#page-previous").addEventListener("click", () => {
  currentConsumerPage -= 1;
  render();
});
document.querySelector("#page-next").addEventListener("click", () => {
  currentConsumerPage += 1;
  render();
});
dailyDate.addEventListener("change", renderDailyActivity);
document.querySelector("#template-button").addEventListener("click", () => {
  downloadCsv("byaj-khata-loans-template.csv", makeLoanCsvTemplate());
});
document.querySelector("#import-button").addEventListener("click", () => importFile.click());
importFile.addEventListener("change", async (event) => {
  await importCsv(event.target.files[0]);
  event.target.value = "";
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

// Supabase is disabled; the ledger is stored in this browser.
dailyDate.value = todayDateString();
dailyDate.max = todayDateString();
document.querySelector("#template-button").hidden = false;
document.querySelector("#import-button").hidden = false;
render();
const requestedConsumerKey = new URLSearchParams(window.location.search).get("consumer");
if (requestedConsumerKey && consumerDetailPage.hidden) {
  showNotice("That consumer record could not be found.");
}
