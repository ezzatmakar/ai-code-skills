import { Card } from "@/components/Card";

export default function CheckoutPage() {
  return (
    <main className="section">
      <header className="legacy-header">
        <h2>Checkout</h2>
      </header>
      <p className="legacy-note">Prices include VAT. Shipping is calculated at the next step.</p>
      <Card title="Order summary">
        <span className="price-tag">$48.00</span>
      </Card>
      <div className="mt-6 flex gap-3">
        <a href="/cart" className="btn-legacy">
          Back to cart
        </a>
        <button type="submit" className="rounded-md bg-gray-900 px-4 py-2 text-sm font-medium text-white">
          Place order
        </button>
      </div>
    </main>
  );
}
