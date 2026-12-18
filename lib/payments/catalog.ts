import { z } from "zod";
import { serverSupabase } from "@/lib/supabase/server";
import { PLANS, type PlanCatalog } from "./monthly-plans";

const positive = z.number().int().positive();
const catalog = z.object({
  cost: positive,
  conceptCost: positive,
  plans: z.array(z.object({
    id: z.string(), name: z.string().min(1), price: positive, credits: positive, version: z.string().min(1).max(256),
  })),
});

/** Shared public DTO for the pricing page and the account panel. Never include the viewer's balance. */
export async function readPlanCatalog(): Promise<PlanCatalog | null> {
  const { data, error } = await serverSupabase().rpc("payapp_catalog");
  const result = catalog.safeParse(data);
  if (error || !result.success) return null;
  const { cost, conceptCost, plans } = result.data;
  const available = PLANS.flatMap(({ id, summary }) => {
    const offer = plans.find((item) => item.id === id);
    return offer ? [{ ...offer, summary }] : [];
  });
  return available.length ? { cost, conceptCost, plans: available } : null;
}
