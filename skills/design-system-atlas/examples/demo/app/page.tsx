import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import PromoBanner from "@/components/PromoBanner";

export default function HomePage() {
  return (
    <main className="mx-auto max-w-5xl px-6 py-10">
      <PromoBanner />
      <h1 className="mt-8 text-3xl font-bold tracking-tight text-ink">Acme Shop</h1>
      <p className="mt-2 text-muted">Everything you need, nothing you do not.</p>

      <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        <Card title="Starter kit">
          <Badge tone="success">In stock</Badge>
          <Button className="mt-4">Add to cart</Button>
        </Card>
        <Card title="Pro kit">
          <Badge tone="warning">Low stock</Badge>
          <Button variant="secondary" className="mt-4">
            Details
          </Button>
        </Card>
        <Card title="Gift card">
          <Badge>Digital</Badge>
          <Button variant="ghost" size="sm" className="mt-4">
            Learn more
          </Button>
        </Card>
      </div>

      <form className="mt-10 flex gap-3">
        <input type="email" placeholder="you@example.com" className="rounded-md border border-line px-3 py-2 text-sm" />
        <button type="submit" className="rounded-md bg-gray-900 px-4 py-2 text-sm font-medium text-white">
          Subscribe
        </button>
      </form>
    </main>
  );
}
