import type { BusinessType, ModuleKey } from "./business-types";

export type FieldKind =
  | "text" | "number" | "money" | "date" | "datetime" | "boolean"
  | "email" | "phone" | "select" | "reference" | "file";

export interface BusinessField {
  key: string;
  label: string;
  kind: FieldKind;
  required?: boolean;
  private?: boolean;
  options?: string[];
}

export interface WorkflowDefinition {
  key: string;
  label: string;
  collection: string;
  description: string;
  statuses: readonly string[];
  initialStatus: string;
  terminalStatuses: readonly string[];
  requiredFields: readonly string[];
  transitions: Readonly<Record<string, readonly string[]>>;
}

export interface BusinessDataModel {
  id: BusinessType;
  collections: readonly string[];
  workflows: readonly WorkflowDefinition[];
  fields: Readonly<Record<string, readonly BusinessField[]>>;
  roles: Readonly<Record<string, readonly string[]>>;
  modules: readonly ModuleKey[];
  privacy: "standard" | "sensitive" | "regulated";
}

const standardRoles = {
  owner: ["*"],
  manager: ["customers.read", "customers.write", "operations.read", "operations.write", "inventory.read", "inventory.write", "billing.read", "crm.write", "reports.read", "staff.read"],
  accountant: ["customers.read", "billing.read", "billing.write", "reports.read", "inventory.read"],
  staff: ["customers.read", "operations.read", "operations.write"],
  viewer: ["customers.read", "operations.read", "reports.read"]
} as const;

const transitions = (steps: readonly string[], terminal: readonly string[] = ["cancelled"]): Record<string, readonly string[]> => {
  const result: Record<string, readonly string[]> = {};
  steps.forEach((step, index) => {
    result[step] = index === steps.length - 1 ? terminal : [steps[index + 1], ...terminal];
  });
  return result;
};

const wf = (
  key: string,
  label: string,
  collection: string,
  description: string,
  statuses: readonly string[],
  requiredFields: readonly string[],
  terminalStatuses: readonly string[] = ["cancelled"]
): WorkflowDefinition => ({
  key, label, collection, description, statuses,
  initialStatus: statuses[0],
  terminalStatuses,
  requiredFields,
  transitions: transitions(statuses, terminalStatuses)
});

const commonFields = {
  customers: [
    { key: "displayName", label: "Customer name", kind: "text", required: true },
    { key: "phone", label: "Phone", kind: "phone" },
    { key: "email", label: "Email", kind: "email" },
    { key: "address", label: "Address", kind: "text" },
    { key: "taxNumber", label: "PAN / VAT number", kind: "text" }
  ] satisfies BusinessField[],
  products: [
    { key: "name", label: "Name", kind: "text", required: true },
    { key: "sku", label: "SKU / code", kind: "text", required: true },
    { key: "unit", label: "Unit", kind: "select", options: ["pcs", "kg", "ltr", "box", "service"] },
    { key: "salePrice", label: "Sale price", kind: "money", required: true },
    { key: "taxRate", label: "Tax rate (%)", kind: "number", required: true },
    { key: "active", label: "Active", kind: "boolean" }
  ] satisfies BusinessField[]
};

const defs: BusinessDataModel[] = [
  {
    id: "school", collections: ["students", "guardians", "admissions", "classes", "sections", "studentAttendance", "feeInvoices", "feePayments", "exams", "examResults", "staff"],
    workflows: [
      wf("admissions", "Student admission", "admissions", "Application review through enrolment.", ["submitted", "reviewing", "accepted", "enrolled"], ["studentName", "guardianId", "academicYear"]),
      wf("fee-collection", "Fee collection", "feeInvoices", "Issue and settle student fee invoices.", ["draft", "issued", "partially_paid", "paid"], ["studentId", "amount", "dueDate"], ["void"]),
      wf("exam-results", "Exam results", "examResults", "Record marks, moderation and publication.", ["draft", "moderation", "published"], ["studentId", "examId", "marks"], ["withdrawn"])
    ],
    fields: { students: [{ key: "fullName", label: "Student name", kind: "text", required: true }, { key: "dateOfBirth", label: "Date of birth", kind: "date", private: true }, { key: "guardianId", label: "Guardian", kind: "reference", required: true }, { key: "classId", label: "Class", kind: "reference" }] },
    roles: standardRoles, modules: ["staff", "billing", "reports"], privacy: "sensitive"
  },
  {
    id: "restaurant", collections: ["customers", "menuItems", "menuCategories", "tables", "orders", "kitchenTickets", "reservations", "inventoryItems", "recipes", "suppliers", "purchaseOrders"],
    workflows: [
      wf("dine-in-order", "Dine-in order", "orders", "Table order from placement to settlement.", ["placed", "accepted", "preparing", "ready", "served", "settled"], ["tableId", "items", "orderType"]),
      wf("kitchen-ticket", "Kitchen ticket", "kitchenTickets", "Kitchen preparation and hand-off.", ["queued", "preparing", "ready", "collected"], ["orderId", "items"]),
      wf("reservation", "Table reservation", "reservations", "Reservation confirmation and arrival.", ["requested", "confirmed", "seated", "completed"], ["customerId", "startAt", "partySize"])
    ],
    fields: { menuItems: [{ key: "name", label: "Menu item", kind: "text", required: true }, { key: "price", label: "Price", kind: "money", required: true }, { key: "prepStation", label: "Prep station", kind: "select", options: ["hot", "cold", "bar", "dessert"] }] },
    roles: standardRoles, modules: ["customers", "catalogue", "orders", "inventory", "billing", "staff", "crm", "reports", "automation"], privacy: "standard"
  },
  {
    id: "hotel", collections: ["guests", "rooms", "roomTypes", "reservations", "stays", "folios", "housekeepingTasks", "maintenanceTickets", "ratePlans"],
    workflows: [
      wf("room-reservation", "Room reservation", "reservations", "Availability, confirmation, check-in and checkout.", ["requested", "confirmed", "checked_in", "checked_out"], ["guestId", "roomTypeId", "arrivalDate", "departureDate"]),
      wf("housekeeping", "Housekeeping", "housekeepingTasks", "Room cleaning and inspection.", ["pending", "in_progress", "inspection", "done"], ["roomId", "taskType"]),
      wf("maintenance", "Room maintenance", "maintenanceTickets", "Log, assign and resolve maintenance.", ["open", "assigned", "in_progress", "resolved"], ["roomId", "issue"])
    ],
    fields: { rooms: [{ key: "roomNumber", label: "Room number", kind: "text", required: true }, { key: "roomTypeId", label: "Room type", kind: "reference", required: true }, { key: "status", label: "Status", kind: "select", options: ["available", "occupied", "dirty", "maintenance"] }] },
    roles: standardRoles, modules: ["customers", "catalogue", "bookings", "inventory", "billing", "staff", "crm", "reports", "automation"], privacy: "standard"
  },
  {
    id: "hardware", collections: ["customers", "products", "categories", "stockLots", "stockMovements", "warehouses", "suppliers", "purchaseOrders", "quotations", "salesOrders", "deliveryNotes", "warrantyClaims"],
    workflows: [
      wf("quotation", "Quotation", "quotations", "Prepare, send, approve and convert quotations.", ["draft", "sent", "accepted", "converted"], ["customerId", "items", "validUntil"]),
      wf("purchase", "Supplier purchase", "purchaseOrders", "Purchase request through receipt and supplier bill.", ["draft", "approved", "ordered", "part_received", "received"], ["supplierId", "items"]),
      wf("delivery", "Customer delivery", "deliveryNotes", "Pick, dispatch and confirm delivery.", ["pending", "picking", "dispatched", "delivered"], ["salesOrderId", "deliveryAddress"])
    ],
    fields: { products: commonFields.products, quotations: [{ key: "customerId", label: "Customer", kind: "reference", required: true }, { key: "validUntil", label: "Valid until", kind: "date", required: true }] },
    roles: standardRoles, modules: ["customers", "catalogue", "orders", "inventory", "billing", "staff", "crm", "reports", "automation"], privacy: "standard"
  },
  {
    id: "clinic", collections: ["patients", "appointments", "visits", "providers", "departments", "consents", "clinicalDocuments", "invoices", "auditEvents"],
    workflows: [
      wf("appointment", "Patient appointment", "appointments", "Appointment booking and attendance.", ["requested", "confirmed", "arrived", "in_consultation", "completed"], ["patientId", "providerId", "startAt"]),
      wf("visit-admin", "Visit administration", "visits", "Administrative visit lifecycle; clinical notes require separate clinical access.", ["open", "in_progress", "closed"], ["patientId", "providerId"])
    ],
    fields: { patients: [{ key: "patientNumber", label: "Patient number", kind: "text", required: true }, { key: "displayName", label: "Patient name", kind: "text", required: true, private: true }, { key: "dateOfBirth", label: "Date of birth", kind: "date", private: true }, { key: "emergencyContact", label: "Emergency contact", kind: "phone", private: true }] },
    roles: { owner: ["*"], manager: ["appointments.read", "appointments.write", "staff.read", "reports.read"], clinician: ["appointments.read", "visits.read", "visits.write"], receptionist: ["appointments.read", "appointments.write", "patients.demographics"], accountant: ["billing.read", "billing.write"] },
    modules: ["staff", "bookings", "billing", "reports"], privacy: "regulated"
  },
  {
    id: "pharmacy", collections: ["products", "drugItems", "batches", "stockMovements", "suppliers", "purchaseOrders", "prescriptions", "dispensations", "sales", "expiryAlerts"],
    workflows: [
      wf("goods-receipt", "Medicine goods receipt", "purchaseOrders", "Receive supplier goods and record batch and expiry.", ["ordered", "part_received", "received", "verified"], ["supplierId", "items"]),
      wf("dispensing", "Prescription dispensing", "dispensations", "Validate prescription and dispense items.", ["pending", "validated", "dispensed", "closed"], ["prescriptionId", "items"]),
      wf("expiry", "Expiry handling", "expiryAlerts", "Quarantine and resolve near-expiry stock.", ["detected", "quarantined", "returned_or_disposed", "closed"], ["batchId", "expiryDate"])
    ],
    fields: { batches: [{ key: "productId", label: "Medicine", kind: "reference", required: true }, { key: "batchNumber", label: "Batch number", kind: "text", required: true }, { key: "expiryDate", label: "Expiry date", kind: "date", required: true }, { key: "quantity", label: "Quantity", kind: "number", required: true }] },
    roles: { owner: ["*"], pharmacist: ["products.read", "inventory.write", "dispensing.read", "dispensing.write"], assistant: ["inventory.read", "dispensing.prepare"], accountant: ["billing.read", "billing.write"] },
    modules: ["staff", "inventory", "billing", "reports"], privacy: "regulated"
  },
  {
    id: "gym", collections: ["members", "membershipPlans", "memberships", "classSchedules", "classBookings", "checkIns", "trainers", "invoices"],
    workflows: [
      wf("membership", "Membership lifecycle", "memberships", "Enroll, activate, freeze and expire memberships.", ["lead", "trial", "active", "frozen", "expired"], ["memberId", "planId", "startDate"]),
      wf("class-booking", "Class booking", "classBookings", "Reserve and attend fitness classes.", ["requested", "confirmed", "attended"], ["memberId", "classScheduleId"]),
      wf("renewal", "Membership renewal", "memberships", "Renewal reminder and payment confirmation.", ["due", "reminded", "paid", "renewed"], ["memberId", "renewalDate"])
    ],
    fields: { members: [{ key: "displayName", label: "Member name", kind: "text", required: true }, { key: "phone", label: "Phone", kind: "phone" }, { key: "emergencyContact", label: "Emergency contact", kind: "phone", private: true }] },
    roles: standardRoles, modules: ["customers", "catalogue", "bookings", "billing", "staff", "crm", "reports", "automation"], privacy: "sensitive"
  },
  {
    id: "travel", collections: ["leads", "customers", "tourPackages", "departures", "bookings", "travellers", "itineraries", "supplierBookings", "documents", "payments"],
    workflows: [
      wf("trip-enquiry", "Trip enquiry", "leads", "Qualify enquiry and prepare an itinerary proposal.", ["new", "qualified", "proposal_sent", "won"], ["contactName", "destination", "travelDate"]),
      wf("trip-booking", "Tour booking", "bookings", "Reserve seats, collect traveller details and confirm.", ["inquiry", "quoted", "reserved", "confirmed", "completed"], ["packageId", "customerId", "travellers"]),
      wf("supplier-booking", "Supplier confirmation", "supplierBookings", "Confirm hotels, transport and activities.", ["pending", "requested", "confirmed", "vouchered"], ["bookingId", "supplierId"])
    ],
    fields: { travellers: [{ key: "fullName", label: "Traveller name", kind: "text", required: true }, { key: "documentNumber", label: "Travel document number", kind: "text", private: true }, { key: "documentExpiry", label: "Document expiry", kind: "date", private: true }] },
    roles: standardRoles, modules: ["customers", "catalogue", "bookings", "orders", "billing", "staff", "crm", "reports", "automation"], privacy: "sensitive"
  },
  {
    id: "consultancy", collections: ["leads", "clients", "services", "consultations", "proposals", "projects", "tasks", "timesheets", "invoices"],
    workflows: [
      wf("lead-pipeline", "Lead pipeline", "leads", "Capture, qualify, propose and convert leads.", ["new", "contacted", "qualified", "proposal", "won"], ["name", "source", "serviceId"]),
      wf("consultation", "Consultation", "consultations", "Schedule and complete client consultations.", ["requested", "scheduled", "in_progress", "completed"], ["clientId", "consultantId", "startAt"]),
      wf("project", "Client project", "projects", "Deliver project milestones and obtain acceptance.", ["draft", "active", "on_hold", "delivered", "accepted"], ["clientId", "name", "startDate"])
    ],
    fields: { projects: [{ key: "name", label: "Project name", kind: "text", required: true }, { key: "clientId", label: "Client", kind: "reference", required: true }, { key: "budget", label: "Budget", kind: "money" }, { key: "dueDate", label: "Due date", kind: "date" }] },
    roles: standardRoles, modules: ["customers", "catalogue", "bookings", "billing", "staff", "crm", "reports", "automation"], privacy: "standard"
  },
  {
    id: "vehicle-rental", collections: ["vehicles", "vehicleClasses", "availabilityBlocks", "customers", "reservations", "rentalAgreements", "handoverChecks", "returnChecks", "maintenanceJobs", "fines"],
    workflows: [
      wf("vehicle-booking", "Vehicle reservation", "reservations", "Check availability and confirm rental.", ["requested", "quoted", "confirmed", "active", "returned", "closed"], ["vehicleId", "customerId", "startAt", "endAt"]),
      wf("handover", "Vehicle handover", "handoverChecks", "Record condition and handover evidence.", ["pending", "inspection", "signed", "released"], ["reservationId", "odometerOut"]),
      wf("return", "Vehicle return", "returnChecks", "Inspect returned vehicle and settle charges.", ["pending", "inspection", "charges_review", "completed"], ["reservationId", "odometerIn"])
    ],
    fields: { vehicles: [{ key: "registrationNumber", label: "Registration number", kind: "text", required: true }, { key: "classId", label: "Vehicle class", kind: "reference" }, { key: "dailyRate", label: "Daily rate", kind: "money", required: true }, { key: "status", label: "Status", kind: "select", options: ["available", "rented", "maintenance"] }] },
    roles: standardRoles, modules: ["customers", "catalogue", "bookings", "inventory", "billing", "staff", "crm", "reports", "automation"], privacy: "sensitive"
  },
  {
    id: "laundry", collections: ["customers", "serviceCatalog", "serviceOrders", "orderItems", "pickupRuns", "deliveryRuns", "garmentTags", "qualityChecks", "invoices"],
    workflows: [
      wf("laundry-order", "Laundry order", "serviceOrders", "Intake, processing, quality check and delivery.", ["received", "tagged", "washing", "drying", "ironing", "quality_check", "ready", "delivered"], ["customerId", "items", "promisedAt"]),
      wf("pickup-delivery", "Pickup and delivery", "pickupRuns", "Assign and complete customer collection or delivery.", ["scheduled", "assigned", "in_transit", "completed"], ["customerId", "address", "scheduledAt"])
    ],
    fields: { serviceOrders: [{ key: "ticketNumber", label: "Ticket number", kind: "text", required: true }, { key: "customerId", label: "Customer", kind: "reference", required: true }, { key: "promisedAt", label: "Promised at", kind: "datetime" }, { key: "specialInstructions", label: "Instructions", kind: "text" }] },
    roles: standardRoles, modules: ["customers", "catalogue", "orders", "bookings", "billing", "staff", "crm", "reports", "automation"], privacy: "standard"
  },
  {
    id: "repair-workshop", collections: ["customers", "vehicles", "jobCards", "diagnostics", "estimates", "parts", "stockMovements", "labourLines", "serviceHistory", "warranties", "invoices"],
    workflows: [
      wf("job-card", "Workshop job card", "jobCards", "Vehicle intake, diagnosis, repair and release.", ["received", "diagnosis", "estimate_pending", "approved", "repairing", "quality_check", "ready", "released"], ["customerId", "vehicleId", "complaint"]),
      wf("repair-estimate", "Repair estimate", "estimates", "Prepare estimate and obtain customer approval.", ["draft", "sent", "approved", "rejected"], ["jobCardId", "labourLines"]),
      wf("warranty-claim", "Warranty claim", "warranties", "Assess warranty eligibility and resolve claim.", ["opened", "reviewing", "approved", "repaired", "closed"], ["jobCardId", "claimReason"])
    ],
    fields: { vehicles: [{ key: "registrationNumber", label: "Registration number", kind: "text", required: true }, { key: "makeModel", label: "Make / model", kind: "text" }, { key: "odometer", label: "Odometer", kind: "number" }] },
    roles: standardRoles, modules: ["customers", "catalogue", "orders", "inventory", "bookings", "billing", "staff", "crm", "reports", "automation"], privacy: "standard"
  },
  {
    id: "electronics-repair", collections: ["customers", "devices", "deviceIntakes", "repairTickets", "diagnostics", "estimates", "parts", "stockMovements", "warrantyClaims", "invoices"],
    workflows: [
      wf("device-intake", "Device intake", "deviceIntakes", "Register device condition, accessories and customer consent.", ["received", "inspected", "quoted", "approved"], ["customerId", "deviceType", "serialNumber", "reportedFault"]),
      wf("repair-ticket", "Repair ticket", "repairTickets", "Diagnose, repair, test and hand over device.", ["open", "diagnosing", "waiting_parts", "repairing", "testing", "ready", "collected"], ["deviceId", "faultDescription"]),
      wf("warranty", "Repair warranty", "warrantyClaims", "Register and resolve post-repair warranty claims.", ["submitted", "reviewing", "accepted", "resolved"], ["repairTicketId", "claimDescription"])
    ],
    fields: { devices: [{ key: "deviceType", label: "Device type", kind: "text", required: true }, { key: "brandModel", label: "Brand / model", kind: "text" }, { key: "serialNumber", label: "Serial / IMEI", kind: "text" }, { key: "conditionNotes", label: "Condition notes", kind: "text" }] },
    roles: standardRoles, modules: ["customers", "catalogue", "orders", "inventory", "billing", "staff", "crm", "reports", "automation"], privacy: "standard"
  },
  {
    id: "real-estate", collections: ["properties", "propertyUnits", "owners", "leads", "viewings", "offers", "deals", "documents", "commissions"],
    workflows: [
      wf("property-listing", "Property listing", "properties", "Verify property details and publish listing.", ["draft", "verification", "active", "reserved", "closed"], ["ownerId", "propertyType", "location", "askingPrice"]),
      wf("site-visit", "Site visit", "viewings", "Schedule and record property viewing feedback.", ["requested", "confirmed", "completed", "follow_up"], ["leadId", "propertyId", "startAt"]),
      wf("property-deal", "Property deal", "deals", "Offer negotiation through agreement and close.", ["offer", "negotiation", "agreement", "closed"], ["propertyId", "buyerId", "agreedPrice"])
    ],
    fields: { properties: [{ key: "propertyType", label: "Property type", kind: "select", options: ["land", "house", "apartment", "commercial"] }, { key: "location", label: "Location", kind: "text", required: true }, { key: "area", label: "Area", kind: "number" }, { key: "askingPrice", label: "Asking price", kind: "money", required: true }] },
    roles: standardRoles, modules: ["customers", "catalogue", "bookings", "billing", "staff", "crm", "reports", "automation"], privacy: "standard"
  },
  {
    id: "custom", collections: ["customers", "customRecords", "customPipelines", "customFields", "customReports"],
    workflows: [wf("custom-workflow", "Custom workflow", "customRecords", "Tenant-configured workflow with administrator-defined stages.", ["new", "in_progress", "review", "completed"], ["title"])],
    fields: { customRecords: [{ key: "title", label: "Record title", kind: "text", required: true }, { key: "description", label: "Description", kind: "text" }] },
    roles: standardRoles, modules: ["customers", "catalogue", "bookings", "orders", "inventory", "billing", "staff", "crm", "reports", "automation"], privacy: "standard"
  }
];

export const BUSINESS_DATA_MODELS: Readonly<Record<BusinessType, BusinessDataModel>> =
  Object.fromEntries(defs.map(definition => [definition.id, definition])) as Record<BusinessType, BusinessDataModel>;

export function getBusinessDataModel(type: BusinessType): BusinessDataModel {
  return BUSINESS_DATA_MODELS[type];
}

export function canTransitionWorkflow(workflow: WorkflowDefinition, from: string, to: string): boolean {
  return workflow.transitions[from]?.includes(to) ?? false;
}

/** Tenant data paths are always rooted below the tenant document. */
export function tenantCollectionPath(tenantId: string, collection: string): string {
  if (!/^[A-Za-z0-9_-]{10,128}$/.test(tenantId)) throw new Error("Invalid tenant ID");
  if (!/^[A-Za-z][A-Za-z0-9]*$/.test(collection)) throw new Error("Invalid collection name");
  return `tenants/${tenantId}/${collection}`;
}
