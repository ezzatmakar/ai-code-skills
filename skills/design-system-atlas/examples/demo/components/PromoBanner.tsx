// A one-off banner built for a single campaign. It hard-codes its colors and
// uses physical margins and paddings, so it does not follow the theme or RTL.
export default function PromoBanner() {
  return (
    <div className="flex items-center rounded-[10px] bg-[#fff4e5] py-3 pl-6 pr-4">
      <span className="text-[15px] font-bold text-[#b45309]">Free shipping this week</span>
      <a href="/sale" className="ml-4 text-[#2e67e0] underline">
        Shop the sale
      </a>
      <button
        type="button"
        className="ml-auto pl-3 text-left text-sm"
        style={{ color: "#6b7280", backgroundColor: "#fff4e5", padding: 6 }}
      >
        Dismiss
      </button>
    </div>
  );
}
