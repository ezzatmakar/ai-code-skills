import Link from "next/link";

const links = [
  { href: "/", label: "Shop" },
  { href: "/deals", label: "Deals" },
  { href: "/account", label: "Account" },
];

export function Navbar() {
  return (
    <nav className="flex items-center border-b border-line bg-paper px-6 py-4">
      <Link href="/" className="text-lg font-bold text-brand-600">
        Acme
      </Link>
      <ul className="ms-8 flex gap-6">
        {links.map((link) => (
          <li key={link.href}>
            <Link href={link.href} className="ps-1 text-sm text-muted hover:text-ink focus-visible:underline">
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
