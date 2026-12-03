import { todayDateString } from "./interest.mjs";

export const LOAN_CSV_HEADERS = [
  "loan_ref",
  "borrower_name",
  "phone",
  "principal",
  "annual_rate",
  "compounding",
  "start_date",
  "item_type",
  "gross_weight_g",
  "net_weight_g",
  "purity",
  "assessed_value",
  "valuation_date",
];

function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let value = "";
  let quoted = false;
  let closedQuote = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        value += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
        closedQuote = true;
      } else {
        value += character;
      }
      continue;
    }

    if (character === '"' && value === "" && !closedQuote) {
      quoted = true;
    } else if (character === ",") {
      row.push(value);
      value = "";
      closedQuote = false;
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && text[index + 1] === "\n") {
        index += 1;
      }
      row.push(value);
      if (row.some((cell) => cell.trim() !== "")) {
        rows.push(row);
      }
      row = [];
      value = "";
      closedQuote = false;
    } else if (closedQuote) {
      throw new Error("CSV contains unexpected text after a quoted field.");
    } else {
      value += character;
    }
  }

  if (quoted) {
    throw new Error("CSV contains an unclosed quoted field.");
  }
  row.push(value);
  if (row.some((cell) => cell.trim() !== "")) {
    rows.push(row);
  }
  return rows;
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function positiveNumber(value, label) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`${label} must be a positive number.`);
  }
  return parsed;
}

function csvRowToLoan(row, lineNumber) {
  const loanRef = row.loan_ref.trim();
  const borrowerName = row.borrower_name.trim();
  const phone = row.phone.trim();
  const compounding = row.compounding.trim().toLowerCase();
  const startDate = row.start_date.trim();
  const annualRate = Number(row.annual_rate);
  const principal = positiveNumber(row.principal, `Line ${lineNumber}: principal`);
  const grossWeight = positiveNumber(row.gross_weight_g, `Line ${lineNumber}: gross weight`);
  const netWeight = positiveNumber(row.net_weight_g, `Line ${lineNumber}: net weight`);
  const assessedValue = positiveNumber(row.assessed_value, `Line ${lineNumber}: assessed value`);
  const valuationDate = row.valuation_date.trim();

  if (!loanRef || loanRef.length > 80 || !borrowerName || borrowerName.length > 80 || phone.length > 30) {
    throw new Error(`Line ${lineNumber}: loan reference, borrower name, or phone is invalid.`);
  }
  if (!Number.isFinite(annualRate) || annualRate < 0 || annualRate > 1000) {
    throw new Error(`Line ${lineNumber}: annual rate must be between 0 and 1000.`);
  }
  if (compounding !== "monthly" && compounding !== "yearly") {
    throw new Error(`Line ${lineNumber}: compounding must be monthly or yearly.`);
  }
  if (!validDate(startDate) || !validDate(valuationDate)) {
    throw new Error(`Line ${lineNumber}: dates must use YYYY-MM-DD and be valid dates.`);
  }
  const today = todayDateString();
  if (startDate > today || valuationDate > today) {
    throw new Error(`Line ${lineNumber}: loan and valuation dates cannot be in the future.`);
  }
  if (netWeight > grossWeight) {
    throw new Error(`Line ${lineNumber}: net gold weight cannot exceed gross weight.`);
  }
  if (!row.item_type.trim() || row.item_type.trim().length > 80 || !row.purity.trim() || row.purity.trim().length > 40) {
    throw new Error(`Line ${lineNumber}: item description and purity are required.`);
  }

  return {
    loanRef,
    loan: {
      borrower_name: borrowerName,
      phone,
      principal: Math.round((principal + Number.EPSILON) * 100) / 100,
      annual_rate: annualRate,
      compounding,
      start_date: startDate,
    },
    collateralItem: {
      item_type: row.item_type.trim(),
      gross_weight: grossWeight,
      net_weight: netWeight,
      purity: row.purity.trim(),
      assessed_value: Math.round((assessedValue + Number.EPSILON) * 100) / 100,
      valuation_date: valuationDate,
    },
  };
}

export function parseLoanCsv(text) {
  if (typeof text !== "string" || text.trim() === "") {
    throw new Error("CSV file is empty.");
  }
  const rows = parseCsvRows(text.replace(/^\uFEFF/, ""));
  if (rows.length < 2) {
    throw new Error("CSV must include its header and at least one pledged gold item.");
  }

  const headers = rows[0].map((header) => header.trim().toLowerCase());
  if (headers.length !== LOAN_CSV_HEADERS.length || new Set(headers).size !== headers.length
      || LOAN_CSV_HEADERS.some((header) => !headers.includes(header))) {
    throw new Error(`CSV headers must include exactly: ${LOAN_CSV_HEADERS.join(", ")}.`);
  }

  const grouped = new Map();
  rows.slice(1).forEach((cells, index) => {
    const lineNumber = index + 2;
    if (cells.length !== headers.length) {
      throw new Error(`Line ${lineNumber}: expected ${headers.length} columns but found ${cells.length}.`);
    }
    const row = Object.fromEntries(headers.map((header, column) => [header, cells[column]]));
    const parsed = csvRowToLoan(row, lineNumber);
    const existing = grouped.get(parsed.loanRef);
    if (existing) {
      if (JSON.stringify(existing.loan) !== JSON.stringify(parsed.loan)) {
        throw new Error(`Line ${lineNumber}: loan details do not match other rows for ${parsed.loanRef}.`);
      }
      existing.collateralItems.push(parsed.collateralItem);
    } else {
      grouped.set(parsed.loanRef, {
        loanRef: parsed.loanRef,
        loan: parsed.loan,
        collateralItems: [parsed.collateralItem],
      });
    }
  });
  return [...grouped.values()];
}

export function makeLoanCsvTemplate() {
  return `${LOAN_CSV_HEADERS.join(",")}\r\n`;
}
