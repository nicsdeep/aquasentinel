import { Activity, Bell, Droplet, FileText, Gauge, MessageCircle, TrendingUp, Sun, House, Cylinder, Waypoints, Wrench, type LucideIcon } from "lucide-react";

/**
 * "One connected platform" (homepage, 14 Dec 2026): the water journey from source to customer, what AquaSentinel
 * does at each stage, and the honest status of each capability. One source for the section; nothing else repeats it.
 *
 * live      = working in the AquaSentinel app today
 * simulated = working today with simulated readings (virtual monitoring unit, interactive simulation)
 * planned   = proposed; not built yet (needs hardware, a provider or an owner decision)
 */
export type CapabilityStatus = "live" | "simulated" | "planned";

export const STATUS_LABEL: Record<CapabilityStatus, string> = { live: "Live", simulated: "Simulated", planned: "Planned" };

export interface Capability {
  label: string;
  status: CapabilityStatus;
}

export interface Stage {
  id: string;
  title: string;
  icon: LucideIcon;
  photo?: { src: string; alt: string; caption: string; credit?: string };
  /** One sentence: what AquaSentinel does at this stage. */
  role: string;
  capabilities: Capability[];
}

export const PROBLEM_LINE =
  "In Ngomano, unreliable pumping, solar downtime, aging pipelines and limited storage leave families without water, and faults are often found late.";
export const SOLUTION_LINE =
  "AquaSentinel watches each part of the system, from the River Athi to the customer, and helps local people respond and repair.";

export const STAGES: Stage[] = [
  {
    id: "source",
    title: "River Athi",
    icon: Droplet,
    photo: { src: "/sim/river.jpg", alt: "The River Athi near the intake", caption: "River Athi" },
    role: "Warns when the river is too low to pump, before the pump runs dry.",
    capabilities: [{ label: "Low-river warning", status: "simulated" }],
  },
  {
    id: "pumping",
    title: "Solar pumping",
    icon: Sun,
    photo: { src: "/sim/solar.jpg", alt: "Solar panels powering a water pump", caption: "Solar-powered pumping" },
    role: "Watches pump state and solar power; a pump running with no flow raises an alert.",
    capabilities: [
      { label: "Pump and solar readings", status: "simulated" },
      { label: "Fault alerts and incidents", status: "live" },
    ],
  },
  {
    id: "storage",
    title: "Water storage",
    icon: Cylinder,
    photo: { src: "/sim/tanks.jpg", alt: "Elevated water storage tanks", caption: "Elevated storage tanks" },
    role: "Tracks the tank level and warns early when it falls.",
    capabilities: [
      { label: "Tank level readings", status: "simulated" },
      { label: "Low-level alerts", status: "live" },
    ],
  },
  {
    id: "distribution",
    title: "Distribution",
    icon: Waypoints,
    photo: { src: "/sim/pipeline.jpg", alt: "A water pipeline crossing open land", caption: "Pipeline (Masalani–Gababa)" },
    role: "Compares flow with pumping to spot leaks and bursts.",
    capabilities: [
      { label: "Leak warning (pump on, low flow)", status: "simulated" },
      { label: "Water balance: pumped vs delivered", status: "planned" },
    ],
  },
  {
    id: "metering",
    title: "Smart metering",
    icon: Gauge,
    photo: { src: "/sim/parts/watermeter.jpg", alt: "A water meter", caption: "Water meter", credit: "Photo: Boutboul, CC0" },
    role: "Meters report water use automatically, so nobody has to read them by hand.",
    capabilities: [
      { label: "Meter in the simulation", status: "simulated" },
      { label: "Customer meter readings", status: "planned" },
    ],
  },
  {
    id: "customers",
    title: "Households and farms",
    icon: House,
    role: "Customers receive their usage, bills and payment confirmations by SMS.",
    capabilities: [
      { label: "Usage and bills by SMS", status: "planned" },
      { label: "Mobile-money payments", status: "planned" },
    ],
  },
];

/** What the platform does across every stage (the hub). */
export const PLATFORM: { label: string; icon: LucideIcon; status: CapabilityStatus }[] = [
  { label: "Monitoring", icon: Activity, status: "simulated" },
  { label: "Early alerts", icon: Bell, status: "live" },
  { label: "Maintenance records", icon: Wrench, status: "live" },
  { label: "SMS notifications", icon: MessageCircle, status: "simulated" },
  { label: "Automated billing", icon: FileText, status: "planned" },
  { label: "Analytics and AI insights", icon: TrendingUp, status: "planned" },
];

/** Who benefits, in a few words each. */
export const AUDIENCES: { title: string; text: string; status: CapabilityStatus }[] = [
  { title: "Technicians", text: "the alert, the job and the repair record", status: "live" },
  { title: "Owners", text: "a clear view of system performance", status: "live" },
  { title: "Customers", text: "usage and bills by SMS", status: "planned" },
];
