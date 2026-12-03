import { NextRequest, NextResponse } from "next/server";
import { placeOrder, type CartLine } from "@/lib/api";

// POST /api/cart: totals the cart from the prices the browser sent, then
// places the order on the Laravel API with that total.
export async function POST(req: NextRequest) {
  const token = req.cookies.get("session")?.value ?? "";
  const { lines } = (await req.json()) as { lines: CartLine[] };

  const total = lines.reduce((sum, line) => sum + line.price * line.qty, 0);

  const order = await placeOrder(lines, total, token);
  return NextResponse.json({ orderId: order.id, clientSecret: order.client_secret, total });
}
