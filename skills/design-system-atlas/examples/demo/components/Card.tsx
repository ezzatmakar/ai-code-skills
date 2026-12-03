type CardProps = {
  title: string;
  children: React.ReactNode;
};

export function Card({ title, children }: CardProps) {
  return (
    <div className="rounded-card border border-line bg-card p-6 shadow-sm hover:shadow-md">
      <h3 className="text-lg font-semibold text-ink">{title}</h3>
      <div className="mt-2 text-sm text-muted">{children}</div>
    </div>
  );
}
