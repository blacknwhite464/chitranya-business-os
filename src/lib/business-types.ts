export type BusinessType = "school"|"restaurant"|"hotel"|"hardware"|"clinic"|"pharmacy"|"gym"|"travel"|"consultancy"|"vehicle-rental"|"laundry"|"repair-workshop"|"electronics-repair"|"real-estate"|"custom";
export type ModuleKey = "customers"|"catalogue"|"bookings"|"orders"|"inventory"|"billing"|"staff"|"crm"|"reports"|"automation";
export interface BusinessTypeDefinition { id: BusinessType; name: string; description: string; modules: ModuleKey[]; workflows: string[]; }
const common: ModuleKey[] = ["customers","catalogue","billing","staff","crm","reports","automation"];
export const BUSINESS_TYPES: BusinessTypeDefinition[] = [
{id:"school",name:"School & Education",description:"Admissions, classes, attendance, fees and results.",modules:[...common,"bookings"],workflows:["admissions","student-attendance","fee-collection","exam-results"]},
{id:"restaurant",name:"Restaurant & Cafe",description:"Menu, table orders, kitchen flow and customer loyalty.",modules:[...common,"orders","inventory"],workflows:["table-orders","kitchen-tickets","menu-management","reservations"]},
{id:"hotel",name:"Hotel & Lodge",description:"Room availability, reservations, check-in and housekeeping.",modules:[...common,"bookings","inventory"],workflows:["room-booking","check-in-out","housekeeping"]},
{id:"hardware",name:"Hardware & Construction",description:"Products, stock, quotations, suppliers and sales.",modules:[...common,"orders","inventory"],workflows:["product-sales","supplier-purchase","quotations","stock-alerts"]},
{id:"clinic",name:"Clinic & Hospital",description:"Appointment and administrative workflows with strict privacy controls.",modules:[...common,"bookings"],workflows:["appointments","visit-administration","consent-and-audit"]},
{id:"pharmacy",name:"Pharmacy",description:"Product stock, batch and expiry tracking, and billing.",modules:[...common,"orders","inventory"],workflows:["batch-tracking","expiry-alerts","point-of-sale"]},
{id:"gym",name:"Gym & Fitness",description:"Memberships, renewals, classes and attendance.",modules:[...common,"bookings"],workflows:["memberships","renewals","class-bookings","attendance"]},
{id:"travel",name:"Travel & Tours",description:"Packages, enquiries, bookings and itinerary management.",modules:[...common,"bookings","orders"],workflows:["trip-enquiries","package-bookings","itineraries"]},
{id:"consultancy",name:"Consultancy",description:"Leads, appointments, projects and client follow-up.",modules:[...common,"bookings"],workflows:["lead-pipeline","consultations","project-tracking"]},
{id:"vehicle-rental",name:"Vehicle Rental",description:"Fleet availability, reservations, handover and returns.",modules:[...common,"bookings","inventory"],workflows:["fleet-management","vehicle-bookings","handover-return"]},
{id:"laundry",name:"Laundry & Cleaning",description:"Service tickets, pickup, delivery and payment tracking.",modules:[...common,"orders","bookings"],workflows:["service-tickets","pickup-delivery","order-status"]},
{id:"repair-workshop",name:"Bike, Auto & Machinery Repair",description:"Job cards, parts, estimates and service history.",modules:[...common,"orders","inventory","bookings"],workflows:["job-cards","repair-estimates","parts-usage","service-history"]},
{id:"electronics-repair",name:"Electronics Repair",description:"Device intake, repair tickets, parts and warranty tracking.",modules:[...common,"orders","inventory"],workflows:["device-intake","repair-tickets","warranty-tracking"]},
{id:"real-estate",name:"Real Estate",description:"Listings, enquiries, site visits and deal pipeline.",modules:[...common,"bookings"],workflows:["property-listings","lead-management","site-visits"]},
{id:"custom",name:"Other / Custom Business",description:"Configure modules, fields and workflows for a new business type.",modules:common,workflows:["custom-workflow-builder"]}
];
export function getBusinessType(id: string) { return BUSINESS_TYPES.find(item => item.id === id); }
