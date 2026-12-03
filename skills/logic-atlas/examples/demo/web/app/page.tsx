import Link from "next/link";
import { listProducts } from "@/lib/api";

// Home page: the product grid, rendered on the server.
export default async function HomePage() {
  const products = await listProducts();
  return (
    <main>
      <h1>Demo Shop</h1>
      <ul>
        {products.map((p) => (
          <li key={p.id}>
            {p.name} · {p.category_name} · ${p.price.toFixed(2)}
          </li>
        ))}
      </ul>
      <Link href="/cart">Go to cart</Link>
    </main>
  );
}
