"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { CartLine } from "@/lib/api";

// Cart page: the cart lives in localStorage, prices included.
export default function CartPage() {
  const [lines, setLines] = useState<CartLine[]>([]);

  useEffect(() => {
    setLines(JSON.parse(localStorage.getItem("cart") ?? "[]"));
  }, []);

  const subtotal = lines.reduce((sum, line) => sum + line.price * line.qty, 0);

  return (
    <main>
      <h1>Your cart</h1>
      <p>Subtotal: ${subtotal.toFixed(2)}</p>
      <Link href="/checkout">Checkout</Link>
    </main>
  );
}
