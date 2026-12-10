/**
 * Pure accounting primitives for tenant-scoped double-entry bookkeeping.
 * Amounts are integer paisa to avoid floating-point currency errors.
 * Tax rates are explicit inputs; tenants must configure rates applicable to their registration.
 */
export type AccountType = "asset" | "liability" | "equity" | "income" | "expense";
export type NormalBalance = "debit" | "credit";

export interface LedgerAccount {
  code: string;
  name: string;
  type: AccountType;
  normalBalance: NormalBalance;
  parentCode?: string;
  system: boolean;
  active: boolean;
}

export interface JournalLine {
  accountCode: string;
  debitPaisa: number;
  creditPaisa: number;
  description?: string;
  partyId?: string;
  taxCode?: string;
}

export interface JournalEntry {
  id: string;
  tenantId: string;
  entryDate: string;
  memo: string;
  sourceType: string;
  sourceId: string;
  status: "draft" | "posted" | "reversed";
  lines: JournalLine[];
  createdBy: string;
  postedBy?: string;
  postedAt?: string;
  reversalOf?: string;
}

export interface TaxRate {
  code: string;
  label: string;
  rateBps: number;
  recoverable: boolean;
  effectiveFrom: string;
  effectiveTo?: string;
}

export interface InvoiceLineInput {
  description: string;
  quantityMilli: number;
  unitPricePaisa: number;
  discountPaisa?: number;
  taxRateBps: number;
}

export interface CalculatedInvoiceLine {
  description: string;
  quantityMilli: number;
  unitPricePaisa: number;
  grossPaisa: number;
  discountPaisa: number;
  taxablePaisa: number;
  taxPaisa: number;
  totalPaisa: number;
  taxRateBps: number;
}

export interface InvoiceTotals {
  lines: CalculatedInvoiceLine[];
  subtotalPaisa: number;
  discountPaisa: number;
  taxablePaisa: number;
  taxPaisa: number;
  grandTotalPaisa: number;
}

export const NEPAL_STARTER_CHART: readonly LedgerAccount[] = [
  { code: "1000", name: "Assets", type: "asset", normalBalance: "debit", system: true, active: true },
  { code: "1100", name: "Cash on Hand", type: "asset", normalBalance: "debit", parentCode: "1000", system: true, active: true },
  { code: "1110", name: "Bank Accounts", type: "asset", normalBalance: "debit", parentCode: "1000", system: true, active: true },
  { code: "1120", name: "Accounts Receivable", type: "asset", normalBalance: "debit", parentCode: "1000", system: true, active: true },
  { code: "1130", name: "Input VAT Receivable", type: "asset", normalBalance: "debit", parentCode: "1000", system: true, active: true },
  { code: "1200", name: "Inventory", type: "asset", normalBalance: "debit", parentCode: "1000", system: true, active: true },
  { code: "2000", name: "Liabilities", type: "liability", normalBalance: "credit", system: true, active: true },
  { code: "2100", name: "Accounts Payable", type: "liability", normalBalance: "credit", parentCode: "2000", system: true, active: true },
  { code: "2110", name: "Output VAT Payable", type: "liability", normalBalance: "credit", parentCode: "2000", system: true, active: true },
  { code: "3000", name: "Equity", type: "equity", normalBalance: "credit", system: true, active: true },
  { code: "3100", name: "Owner Capital", type: "equity", normalBalance: "credit", parentCode: "3000", system: true, active: true },
  { code: "3200", name: "Retained Earnings", type: "equity", normalBalance: "credit", parentCode: "3000", system: true, active: true },
  { code: "4000", name: "Income", type: "income", normalBalance: "credit", system: true, active: true },
  { code: "4100", name: "Sales Revenue", type: "income", normalBalance: "credit", parentCode: "4000", system: true, active: true },
  { code: "4200", name: "Service Revenue", type: "income", normalBalance: "credit", parentCode: "4000", system: true, active: true },
  { code: "5000", name: "Expenses", type: "expense", normalBalance: "debit", system: true, active: true },
  { code: "5100", name: "Cost of Goods Sold", type: "expense", normalBalance: "debit", parentCode: "5000", system: true, active: true },
  { code: "5200", name: "Operating Expenses", type: "expense", normalBalance: "debit", parentCode: "5000", system: true, active: true },
  { code: "5300", name: "Salary Expense", type: "expense", normalBalance: "debit", parentCode: "5000", system: true, active: true }
];

const integerAmount = (value: number, field: string): void => {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`${field} must be a non-negative integer in paisa.`);
};

export function validateJournalEntry(entry: JournalEntry, accounts: readonly LedgerAccount[]): void {
  if (!entry.tenantId || !/^[A-Za-z0-9_-]{10,128}$/.test(entry.tenantId)) throw new Error("A valid tenant ID is required.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.entryDate) || Number.isNaN(Date.parse(entry.entryDate))) throw new Error("Journal date must use YYYY-MM-DD.");
  if (!entry.lines || entry.lines.length < 2) throw new Error("A journal entry needs at least two lines.");
  const accountMap = new Map(accounts.filter(account => account.active).map(account => [account.code, account]));
  let debit = 0;
  let credit = 0;
  for (const line of entry.lines) {
    const account = accountMap.get(line.accountCode);
    if (!account) throw new Error(`Account ${line.accountCode} does not exist or is inactive.`);
    integerAmount(line.debitPaisa, "Debit");
    integerAmount(line.creditPaisa, "Credit");
    if ((line.debitPaisa > 0) === (line.creditPaisa > 0)) throw new Error("Each journal line must contain either a debit or a credit, not both or neither.");
    debit += line.debitPaisa;
    credit += line.creditPaisa;
    if (!Number.isSafeInteger(debit) || !Number.isSafeInteger(credit)) throw new Error("Journal total exceeds the safe currency range.");
  }
  if (debit !== credit) throw new Error("Journal entry is not balanced: total debits must equal total credits.");
}

export function calculateInvoice(lines: readonly InvoiceLineInput[]): InvoiceTotals {
  if (lines.length === 0) throw new Error("An invoice must contain at least one line.");
  const calculated = lines.map((line): CalculatedInvoiceLine => {
    integerAmount(line.quantityMilli, "Quantity");
    integerAmount(line.unitPricePaisa, "Unit price");
    integerAmount(line.discountPaisa ?? 0, "Discount");
    if (!Number.isInteger(line.taxRateBps) || line.taxRateBps < 0 || line.taxRateBps > 10000) throw new Error("Tax rate must be between 0 and 10000 basis points.");
    const grossPaisa = Math.round(line.quantityMilli * line.unitPricePaisa / 1000);
    const discountPaisa = line.discountPaisa ?? 0;
    if (discountPaisa > grossPaisa) throw new Error("Line discount cannot exceed gross amount.");
    const taxablePaisa = grossPaisa - discountPaisa;
    const taxPaisa = Math.round(taxablePaisa * line.taxRateBps / 10000);
    return { description: line.description, quantityMilli: line.quantityMilli, unitPricePaisa: line.unitPricePaisa, grossPaisa, discountPaisa, taxablePaisa, taxPaisa, totalPaisa: taxablePaisa + taxPaisa, taxRateBps: line.taxRateBps };
  });
  const sum = (key: keyof Pick<CalculatedInvoiceLine, "grossPaisa" | "discountPaisa" | "taxablePaisa" | "taxPaisa" | "totalPaisa">) => calculated.reduce((total, line) => total + line[key], 0);
  return {
    lines: calculated,
    subtotalPaisa: sum("grossPaisa"),
    discountPaisa: sum("discountPaisa"),
    taxablePaisa: sum("taxablePaisa"),
    taxPaisa: sum("taxPaisa"),
    grandTotalPaisa: sum("totalPaisa")
  };
}

export interface TrialBalanceRow {
  accountCode: string;
  accountName: string;
  debitPaisa: number;
  creditPaisa: number;
}

export function buildTrialBalance(accounts: readonly LedgerAccount[], entries: readonly JournalEntry[]): { rows: TrialBalanceRow[]; totalDebitPaisa: number; totalCreditPaisa: number; balanced: boolean } {
  const balances = new Map<string, { debit: number; credit: number }>();
  for (const entry of entries) {
    if (entry.status !== "posted") continue;
    for (const line of entry.lines) {
      const balance = balances.get(line.accountCode) ?? { debit: 0, credit: 0 };
      balance.debit += line.debitPaisa;
      balance.credit += line.creditPaisa;
      balances.set(line.accountCode, balance);
    }
  }
  const rows = accounts.filter(account => account.active && balances.has(account.code)).map(account => {
    const balance = balances.get(account.code)!;
    const net = balance.debit - balance.credit;
    return {
      accountCode: account.code,
      accountName: account.name,
      debitPaisa: net > 0 ? net : 0,
      creditPaisa: net < 0 ? -net : 0
    };
  });
  const totalDebitPaisa = rows.reduce((sum, row) => sum + row.debitPaisa, 0);
  const totalCreditPaisa = rows.reduce((sum, row) => sum + row.creditPaisa, 0);
  return { rows, totalDebitPaisa, totalCreditPaisa, balanced: totalDebitPaisa === totalCreditPaisa };
}

export function makeSalesJournal(input: {
  id: string; tenantId: string; entryDate: string; invoiceNumber: string;
  receivablePaisa: number; revenuePaisa: number; outputVatPaisa: number; createdBy: string;
}): JournalEntry {
  const entry: JournalEntry = {
    id: input.id, tenantId: input.tenantId, entryDate: input.entryDate,
    memo: `Sales invoice ${input.invoiceNumber}`, sourceType: "sales-invoice",
    sourceId: input.invoiceNumber, status: "draft", createdBy: input.createdBy,
    lines: [
      { accountCode: "1120", debitPaisa: input.receivablePaisa, creditPaisa: 0 },
      { accountCode: "4100", debitPaisa: 0, creditPaisa: input.revenuePaisa },
      ...(input.outputVatPaisa > 0 ? [{ accountCode: "2110", debitPaisa: 0, creditPaisa: input.outputVatPaisa }] : [])
    ]
  };
  validateJournalEntry(entry, NEPAL_STARTER_CHART);
  return entry;
}

export function formatNpr(paisa: number): string {
  integerAmount(paisa, "Amount");
  return new Intl.NumberFormat("en-NP", { style: "currency", currency: "NPR" }).format(paisa / 100);
}
