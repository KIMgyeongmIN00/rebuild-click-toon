import { redirect } from "next/navigation";

/** Checkout now lives on the plan cards of /pricing; old links land there. */
export default function ChargePage() {
  redirect("/pricing");
}
