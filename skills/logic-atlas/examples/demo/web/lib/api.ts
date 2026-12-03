// Thin client for the Laravel API. Every call goes to API_URL with the
// shopper's bearer token when there is one.

const API_URL = process.env.API_URL ?? "http://localhost:8000/api";

export type CartLine = { productId: number; qty: number; price: number };

async function call<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  if (!res.ok) throw new Error(`API ${path} failed with ${res.status}`);
  return res.json() as Promise<T>;
}

export function login(email: string, password: string) {
  return call<{ token: string }>("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
}

export function listProducts() {
  return call<{ id: number; name: string; price: number; category_name: string }[]>("/products");
}

export function placeOrder(lines: CartLine[], total: number, token: string) {
  return call<{ id: number; client_secret: string }>(
    "/orders",
    { method: "POST", body: JSON.stringify({ items: lines, total }) },
    token,
  );
}
