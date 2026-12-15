"use server";

import { getClientOptions, type ClientOption } from "@/lib/data";

/** The signed-in member's client list for pickers, fetched only when a picker opens. */
export async function fetchClientOptions(): Promise<ClientOption[]> {
  return getClientOptions();
}
