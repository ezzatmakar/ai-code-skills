"use client";

import { useState } from "react";
import type { CartLine } from "@/lib/api";

// Checkout page: posts the cart to the route handler, which places the order.
export default function CheckoutPage() {
  const [status, setStatus] = useState("idle");

  async function pay() {
    setStatus("placing");
    const lines: CartLine[] = JSON.parse(localStorage.getItem("cart") ?? "[]");
    const res = await fetch("/api/cart", { method: "POST", body: JSON.stringify({ lines }) });
    if (!res.ok) {
      setStatus("failed");
      return;
    }
    const { clientSecret } = await res.json();
    // The Stripe Elements form confirms the payment with clientSecret here.
    setStatus(clientSecret ? "confirming" : "failed");
  }

  return (
    <main>
      <h1>Checkout</h1>
      <button onClick={pay} disabled={status === "placing"}>
        Pay now
      </button>
      <p>Status: {status}</p>
    </main>
  );
}
