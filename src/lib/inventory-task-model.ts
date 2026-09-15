import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import type { SimulationSettings } from "@/lib/sim-model";

/**
 * The frozen P0 inventory-control model for the UTC2704 pilot (task pack
 * `inventory-v1`). Sensitivity analysis varies `Inventory adjustment time`;
 * delay analysis varies `Delivery delay`. Equations, initial values and the
 * approved test values below are the study instrument: change them only with
 * a new task version.
 *
 * Structure (one balancing loop with a third-order delivery delay):
 *   Inventory  = INTEG(Deliveries − Sales, 100)
 *   Sales      = MIN(Customer demand, Inventory / TIME STEP)
 *   Order rate = MAX(0, Customer demand + (Target inventory − Inventory) / Inventory adjustment time)
 *   Deliveries = DELAY3(Order rate, Delivery delay)
 *   Customer demand = Base demand + STEP(Demand increase, 10)
 */

export const INVENTORY_TASK_VERSION = "inventory-v1";

export const INVENTORY_TASK_SETTINGS: SimulationSettings = { initialTime: 0, finalTime: 60, timeStep: 0.25, savePer: 1, timeUnit: "week" };

/** Approved values for the study's sensitivity and delay runs. */
export const INVENTORY_TASK_VALUES = {
  parameterId: "adjustment-time",
  parameterValues: [2, 4, 8],
  delayId: "delivery-delay",
  delayValues: [1, 3, 6],
} as const;

export const inventoryTaskNodes: GraphNode[] = [
  { id: "inventory", label: "Inventory", kind: "stock", x: 420, y: 220, detail: "Units of product on hand.", units: "units", initialValue: 100 },
  { id: "supplier", label: "Supplier", kind: "cloud", x: 120, y: 220, detail: "Where deliveries come from." },
  { id: "customers", label: "Customers", kind: "cloud", x: 720, y: 220, detail: "Where sold units go." },
  { id: "customer-demand", label: "Customer demand", kind: "variable", x: 720, y: 60, detail: "Units customers want per week; it steps up at week 10.", units: "units/week", equation: "Base_demand + STEP(Demand_increase, 10)" },
  { id: "base-demand", label: "Base demand", kind: "variable", x: 900, y: 20, detail: "Demand before the step.", units: "units/week", equation: "10" },
  { id: "demand-increase", label: "Demand increase", kind: "variable", x: 900, y: 110, detail: "Extra demand from week 10 onward.", units: "units/week", equation: "5" },
  { id: "target-inventory", label: "Target inventory", kind: "variable", x: 240, y: 40, detail: "The inventory level the team aims for.", units: "units", equation: "100" },
  { id: "adjustment-time", label: "Inventory adjustment time", kind: "variable", x: 420, y: 40, detail: "How quickly the gap between target and actual inventory is closed by ordering.", units: "week", equation: "4" },
  { id: "order-rate", label: "Order rate", kind: "variable", x: 240, y: 380, detail: "Orders placed to replace sales and close the inventory gap.", units: "units/week", equation: "MAX(0, Customer_demand + (Target_inventory - Inventory) / Inventory_adjustment_time)" },
  { id: "delivery-delay", label: "Delivery delay", kind: "variable", x: 60, y: 380, detail: "Weeks between placing an order and receiving it.", units: "week", equation: "3" },
];

/** Causal arrows can only join nodes, so the arrows into the two flows are drawn to the stock they change; the equations carry the real dependency. */
export const inventoryTaskEdges: GraphEdge[] = [
  { id: "deliveries", from: "supplier", to: "inventory", kind: "flow", label: "Deliveries", units: "units/week", equation: "DELAY3(Order_rate, Delivery_delay)" },
  { id: "sales", from: "inventory", to: "customers", kind: "flow", label: "Sales", units: "units/week", equation: "MIN(Customer_demand, Inventory / TIME_STEP)" },
  { id: "base-demand-demand", from: "base-demand", to: "customer-demand", polarity: "+" },
  { id: "increase-demand", from: "demand-increase", to: "customer-demand", polarity: "+" },
  { id: "demand-orders", from: "customer-demand", to: "order-rate", polarity: "+" },
  { id: "target-orders", from: "target-inventory", to: "order-rate", polarity: "+" },
  { id: "inventory-orders", from: "inventory", to: "order-rate", polarity: "-" },
  { id: "adjustment-orders", from: "adjustment-time", to: "order-rate", polarity: "-" },
  { id: "orders-inventory", from: "order-rate", to: "inventory", polarity: "+", label: "via deliveries" },
  { id: "delay-inventory", from: "delivery-delay", to: "inventory", polarity: "-", label: "slows deliveries" },
];
